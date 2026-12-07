import { gunzipSync, strFromU8 } from 'fflate'
import { Decoder, Stream } from '@garmin/fitsdk'
import type { Mode, Route, Trip } from '../types'
import type { SourceFile } from './files'
import { isTrackFile } from './files'
import { stravaTypeToMode } from './strava'
import { flatten, haversineM, simplify } from '../lib/geo'
import { climbFromProfile } from '../lib/elevation'

/**
 * Routebestanden importeren: GPX, TCX en FIT (los of in een zip), bijv. een Komoot-export of tochten van
 * een Garmin/Wahoo. Elk bestand met tijden wordt één activiteit. Geplande routes (zonder tijden) slaan we over.
 */

export interface TrackPoint { lat: number; lng: number; ele?: number; t?: number }
export interface ParsedTrack { points: TrackPoint[]; name?: string; type?: string; creator?: string }

const num = (s?: string) => (s === undefined ? undefined : Number(s))
const valid = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)
const tag = (xml: string, name: string) => xml.match(new RegExp(`<(?:\\w+:)?${name}>\\s*([^<]*?)\\s*</(?:\\w+:)?${name}>`))?.[1]

export function parseGpxTrack(text: string): ParsedTrack {
  const points: TrackPoint[] = []
  const re = /<(trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const lat = Number(m[2].match(/\blat\s*=\s*["']([^"']+)["']/)?.[1])
    const lng = Number(m[2].match(/\blon\s*=\s*["']([^"']+)["']/)?.[1])
    if (!valid(lat, lng)) continue
    const inner = m[4] ?? ''
    const time = tag(inner, 'time')
    points.push({ lat, lng, ele: num(tag(inner, 'ele')), t: time ? Date.parse(time) : undefined })
  }
  const trk = text.match(/<trk>([\s\S]*?)<trkseg/)?.[1] ?? ''
  return {
    points,
    name: tag(trk, 'name') ?? tag(text.match(/<metadata>([\s\S]*?)<\/metadata>/)?.[1] ?? '', 'name'),
    type: tag(trk, 'type'),
    creator: text.match(/<gpx\b[^>]*\bcreator\s*=\s*["']([^"']+)["']/)?.[1],
  }
}

export function parseTcxTrack(text: string): ParsedTrack {
  const points: TrackPoint[] = []
  for (const m of text.matchAll(/<Trackpoint>([\s\S]*?)<\/Trackpoint>/g)) {
    const lat = Number(tag(m[1], 'LatitudeDegrees')), lng = Number(tag(m[1], 'LongitudeDegrees'))
    if (!valid(lat, lng)) continue
    const time = tag(m[1], 'Time')
    points.push({ lat, lng, ele: num(tag(m[1], 'AltitudeMeters')), t: time ? Date.parse(time) : undefined })
  }
  return { points, type: text.match(/<Activity\s+Sport\s*=\s*"([^"]+)"/)?.[1], creator: tag(text.match(/<Creator[\s\S]*?<\/Creator>/)?.[0] ?? '', 'Name') }
}

export function parseFitTrack(bytes: Uint8Array): ParsedTrack {
  const decoder = new Decoder(Stream.fromByteArray(bytes))
  if (!decoder.isFIT()) return { points: [] }
  const { messages } = decoder.read({ applyScaleAndOffset: true, convertDateTimesToDates: true })
  const toDeg = 180 / 2 ** 31
  const points: TrackPoint[] = []
  for (const r of (messages.recordMesgs ?? []) as { positionLat?: number; positionLong?: number; enhancedAltitude?: number; altitude?: number; timestamp?: Date }[]) {
    if (r.positionLat == null || r.positionLong == null) continue
    const lat = r.positionLat * toDeg, lng = r.positionLong * toDeg
    if (!valid(lat, lng)) continue
    points.push({ lat, lng, ele: r.enhancedAltitude ?? r.altitude, t: r.timestamp instanceof Date ? r.timestamp.getTime() : undefined })
  }
  const session = (messages.sessionMesgs ?? [])[0] as { sport?: string; subSport?: string } | undefined
  return { points, type: session?.sport }
}

/** Soort activiteit uit een bestand (Komoot, Garmin, …) naar vervoersmiddel; anders op basis van de snelheid. */
export function trackTypeToMode(type: string | undefined, kmh: number | undefined): Mode {
  const t = (type ?? '').toLowerCase().replace(/[\s_-]/g, '')
  if (t) {
    if (/(mtb|bike|bicycle|cycl|biking|racebike|gravel|velo|fiets)/.test(t)) return 'cycling'
    if (/(jog|run|hardlo)/.test(t)) return 'running'
    if (/(hik|walk|wander|mountaineer|snowshoe|trek)/.test(t)) return 'walking'
    const m = stravaTypeToMode(type!)
    if (m !== 'other') return m
  }
  if (kmh === undefined) return 'walking'
  return kmh < 7 ? 'walking' : kmh < 30 ? 'cycling' : 'car'
}

export function parseTrackFile(name: string, data: Uint8Array): ParsedTrack {
  let n = name.toLowerCase()
  if (n.endsWith('.gz')) { data = gunzipSync(data); n = n.slice(0, -3) }
  if (n.endsWith('.gpx')) return parseGpxTrack(strFromU8(data))
  if (n.endsWith('.tcx')) return parseTcxTrack(strFromU8(data).trimStart())
  if (n.endsWith('.fit')) return parseFitTrack(data)
  return { points: [] }
}

/** Eén routebestand naar een activiteit (of undefined als er geen tijden in staan: een geplande route). */
export function trackToTrip(fileName: string, track: ParsedTrack): { trip: Trip; route: Route } | 'planned' | undefined {
  const pts = track.points
  if (pts.length < 2) return undefined
  const timed = pts.filter((p) => p.t !== undefined && Number.isFinite(p.t))
  if (timed.length < 2) return 'planned'
  let dist = 0
  for (let i = 1; i < pts.length; i++) dist += haversineM(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng)
  const start = timed[0].t!, end = timed[timed.length - 1].t!
  const durationS = Math.max(0, Math.round((end - start) / 1000))
  const kmh = durationS > 0 ? (dist / durationS) * 3.6 : undefined
  const eles = pts.map((p) => p.ele).filter((e): e is number => e !== undefined && Number.isFinite(e))
  const komoot = /komoot/i.test(track.creator ?? '') || /komoot/i.test(fileName)
  const source: Trip['source'] = komoot ? 'komoot' : 'gpx'
  const id = `${source}:${start}`
  const mode = trackTypeToMode(track.type, kmh)
  const base = fileName.split('/').pop()!.replace(/\.(gpx|tcx|fit)(\.gz)?$/i, '')
  return {
    trip: {
      id, source, sourceId: String(start), mode, subtype: track.type || (mode === 'walking' ? 'Wandeling' : mode === 'cycling' ? 'Fietstocht' : mode === 'running' ? 'Hardlopen' : 'Tocht'),
      name: track.name || base, start, durationS, elapsedS: durationS, distanceM: Math.round(dist),
      elevationGainM: eles.length > 10 ? climbFromProfile(eles, 3) : undefined,
      maxSpeedMs: undefined,
      startLat: pts[0].lat, startLng: pts[0].lng, endLat: pts[pts.length - 1].lat, endLng: pts[pts.length - 1].lng,
    },
    route: { tripId: id, source, coords: flatten(simplify(pts.map((p) => [p.lng, p.lat] as [number, number]), 0.00005)) },
  }
}

export interface TracksImport { trips: Trip[]; routes: Route[]; planned: number; failed: number; komoot: number }

export async function importTrackFiles(files: SourceFile[], onProgress?: (done: number, total: number) => void): Promise<TracksImport> {
  const todo = files.filter((f) => isTrackFile(f.path))
  const out: TracksImport = { trips: [], routes: [], planned: 0, failed: 0, komoot: 0 }
  const seen = new Set<string>()
  let done = 0
  for (const f of todo) {
    try {
      const r = trackToTrip(f.path, parseTrackFile(f.path, await f.bytes()))
      if (r === 'planned') out.planned++
      else if (!r) out.failed++
      else if (!seen.has(r.trip.id)) {
        seen.add(r.trip.id)
        out.trips.push(r.trip)
        out.routes.push(r.route)
        if (r.trip.source === 'komoot') out.komoot++
      }
    } catch {
      out.failed++
    }
    if (++done % 10 === 0) onProgress?.(done, todo.length)
  }
  return out
}

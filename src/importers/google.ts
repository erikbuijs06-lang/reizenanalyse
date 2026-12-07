import type { Mode, Route, Trip, Visit } from '../types'
import { flatten, simplify } from '../lib/geo'
import { cleanPath } from '../lib/pathclean'

/**
 * Google Tijdlijn-export vanaf je telefoon (sinds 2024 staat de tijdlijn op je toestel).
 *
 * Android ("Timeline.json"):
 *   { semanticSegments: [ { startTime, endTime, activity: { start: { latLng: "52.1°, 4.2°" },
 *       distanceMeters: 1234, topCandidate: { type: "IN_PASSENGER_VEHICLE", probability } } }, … ] }
 *
 * iPhone ("location-history.json"): een lijst met
 *   { startTime, endTime, activity: { start: "geo:52.1,4.2", distanceMeters: "1234",
 *       topCandidate: { type: "in passenger vehicle", probability: "0.9" } } }
 *
 * In beide staan ook `visit` (verblijf op een plek) en `timelinePath` (tussenpunten).
 */

/** Vertaalt een Google-activiteitstype naar een vervoersmiddel. */
export function googleTypeToMode(type: string): Mode {
  const t = type.toUpperCase().replace(/[\s-]+/g, '_')
  if (/^(WALKING|ON_FOOT|HIKING)$/.test(t)) return 'walking'
  if (t === 'RUNNING') return 'running'
  if (/^(CYCLING|ON_BICYCLE|BIKING)$/.test(t)) return 'cycling'
  if (/^(IN_PASSENGER_VEHICLE|IN_VEHICLE|IN_ROAD_VEHICLE|IN_CAR|DRIVING|IN_TAXI|MOTORCYCLING)$/.test(t)) return 'car'
  if (/^(IN_TRAIN|IN_RAIL_VEHICLE)$/.test(t)) return 'train'
  if (/^(IN_BUS|IN_SUBWAY|IN_TRAM|IN_CABLECAR|IN_FUNICULAR|IN_GONDOLA_LIFT)$/.test(t)) return 'transit'
  if (/^(FLYING|IN_PLANE|IN_AIRPLANE)$/.test(t)) return 'flight'
  if (/^(IN_FERRY|IN_BOAT|SAILING|KAYAKING|ROWING|SURFING|SWIMMING)$/.test(t)) return 'water'
  return 'other'
}

/** Nette Nederlandse naam voor het oorspronkelijke type. */
const TYPE_LABELS: Record<string, string> = {
  WALKING: 'Lopen', RUNNING: 'Hardlopen', CYCLING: 'Fietsen', IN_PASSENGER_VEHICLE: 'Auto',
  IN_VEHICLE: 'Voertuig', MOTORCYCLING: 'Motor', IN_TRAIN: 'Trein', IN_BUS: 'Bus', IN_SUBWAY: 'Metro',
  IN_TRAM: 'Tram', FLYING: 'Vliegtuig', IN_FERRY: 'Veerboot', SAILING: 'Zeilen', SKIING: 'Skiën',
  UNKNOWN_ACTIVITY_TYPE: 'Onbekend', UNKNOWN: 'Onbekend',
}
export const googleTypeLabel = (type: string) => {
  const t = type.toUpperCase().replace(/[\s-]+/g, '_')
  return TYPE_LABELS[t] ?? t.charAt(0) + t.slice(1).toLowerCase().replace(/_/g, ' ')
}

/** Leest "52.3676°, 4.9041°", "geo:52.3676,4.9041" of { latLng: "…" }. */
export function parseLatLng(v: unknown): { lat: number; lng: number } | undefined {
  if (v && typeof v === 'object' && 'latLng' in v) return parseLatLng((v as { latLng: unknown }).latLng)
  if (typeof v !== 'string') return undefined
  const m = v.replace(/^geo:/, '').match(/(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)°?/)
  if (!m) return undefined
  const lat = +m[1], lng = +m[2]
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined
}

const toNum = (v: unknown) => (v === undefined || v === null || v === '' ? NaN : Number(v))

interface RawSegment {
  startTime?: string
  endTime?: string
  activity?: {
    start?: unknown
    end?: unknown
    distanceMeters?: number | string
    probability?: number | string
    topCandidate?: { type?: string; probability?: number | string }
  }
  timelinePath?: { point?: string; time?: string; durationMinutesOffsetFromStartTime?: string | number }[]
  visit?: {
    topCandidate?: { placeId?: string; placeID?: string; semanticType?: string; placeLocation?: unknown }
  }
}

export interface GoogleImport {
  trips: Trip[]
  visits: Visit[]
  routes: Route[]
  skipped: number
  format: 'android' | 'iphone'
}

/** Beschrijft de vorm van een JSON-bestand zonder inhoud te tonen (voor foutmeldingen). */
function describeShape(data: unknown): string {
  if (Array.isArray(data)) return `een lijst met ${data.length} items; eerste item heeft: ${Object.keys(data[0] ?? {}).join(', ')}`
  if (data && typeof data === 'object') return `een object met: ${Object.keys(data).join(', ')}`
  return typeof data
}

export function parseGoogleTimeline(data: unknown): GoogleImport {
  let segments: RawSegment[]
  let format: GoogleImport['format']
  if (data && typeof data === 'object' && !Array.isArray(data) && Array.isArray((data as { semanticSegments?: unknown }).semanticSegments)) {
    segments = (data as { semanticSegments: RawSegment[] }).semanticSegments
    format = 'android'
  } else if (Array.isArray(data) && data.some((d) => d && typeof d === 'object' && 'startTime' in d)) {
    segments = data as RawSegment[]
    format = 'iphone'
  } else {
    throw new Error(
      `Dit herken ik niet als Google Tijdlijn-export. Het bestand is ${describeShape(data)}. ` +
      'Stuur deze melding naar Claude, dan pas ik de import aan.',
    )
  }

  const trips: Trip[] = []
  const visits: Visit[] = []
  let skipped = 0

  // Alle tussenpunten met hun tijdstip, om straks aan verplaatsingen te koppelen.
  const pathPts: { t: number; lng: number; lat: number }[] = []
  for (const s of segments) {
    if (!s?.timelinePath) continue
    const base = Date.parse(s.startTime ?? '')
    for (const p of s.timelinePath) {
      const ll = parseLatLng(p.point)
      const t = p.time ? Date.parse(p.time) : base + toNum(p.durationMinutesOffsetFromStartTime) * 60000
      if (ll && !Number.isNaN(t)) pathPts.push({ t, lng: ll.lng, lat: ll.lat })
    }
  }
  pathPts.sort((a, b) => a.t - b.t)
  const firstAtOrAfter = (t: number) => {
    let lo = 0, hi = pathPts.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pathPts[mid].t < t) lo = mid + 1; else hi = mid }
    return lo
  }
  const routes: Route[] = []

  for (const s of segments) {
    if (!s || (!s.activity && !s.visit)) continue // timelinePath en timelineMemory slaan we nu over
    const start = Date.parse(s.startTime ?? '')
    const end = Date.parse(s.endTime ?? '')
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) { skipped++; continue }

    if (s.activity) {
      const a = s.activity
      const type = a.topCandidate?.type ?? 'UNKNOWN'
      const from = parseLatLng(a.start)
      const to = parseLatLng(a.end)
      const distanceM = toNum(a.distanceMeters)
      const conf = toNum(a.topCandidate?.probability)
      const sourceId = `${start}`
      trips.push({
        id: `google:${sourceId}`,
        source: 'google',
        sourceId,
        mode: googleTypeToMode(type),
        subtype: googleTypeLabel(type),
        start,
        durationS: Math.round((end - start) / 1000),
        elapsedS: Math.round((end - start) / 1000),
        distanceM: Number.isNaN(distanceM) ? 0 : distanceM,
        startLat: from?.lat, startLng: from?.lng, endLat: to?.lat, endLng: to?.lng,
        confidence: Number.isNaN(conf) ? undefined : conf,
      })
      const line: [number, number][] = []
      if (from) line.push([from.lng, from.lat])
      for (let i = firstAtOrAfter(start); i < pathPts.length && pathPts[i].t <= end; i++) line.push([pathPts[i].lng, pathPts[i].lat])
      if (to) line.push([to.lng, to.lat])
      if (line.length >= 2) routes.push({ tripId: `google:${sourceId}`, source: 'google', coords: flatten(simplify(cleanPath(line))) })
    } else if (s.visit?.topCandidate) {
      const c = s.visit.topCandidate
      const loc = parseLatLng(c.placeLocation)
      if (!loc) { skipped++; continue }
      visits.push({
        id: `google:${start}`,
        source: 'google',
        start,
        end,
        lat: loc.lat,
        lng: loc.lng,
        placeId: c.placeId ?? c.placeID,
        semanticType: c.semanticType?.toUpperCase(),
      })
    }
  }
  return { trips, visits, routes, skipped, format }
}

export async function importGoogleFile(file: File): Promise<GoogleImport> {
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error(`${file.name} is geen geldig JSON-bestand.`)
  }
  return parseGoogleTimeline(data)
}

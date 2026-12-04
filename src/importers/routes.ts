import { gunzipSync, strFromU8 } from 'fflate'
import { Decoder, Stream } from '@garmin/fitsdk'

type LngLat = [number, number]

const valid = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)

/** GPX: <trkpt lat=".." lon=".."> (of <rtept>). Met een regex, want dat is snel en werkt overal. */
export function parseGpx(text: string): LngLat[] {
  const out: LngLat[] = []
  const re = /<(?:trkpt|rtept)\b([^>]*)>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const lat = Number(m[1].match(/\blat\s*=\s*["']([^"']+)["']/)?.[1])
    const lng = Number(m[1].match(/\blon\s*=\s*["']([^"']+)["']/)?.[1])
    if (valid(lat, lng)) out.push([lng, lat])
  }
  return out
}

/** TCX: <Position><LatitudeDegrees>..</LatitudeDegrees><LongitudeDegrees>..</LongitudeDegrees></Position> */
export function parseTcx(text: string): LngLat[] {
  const out: LngLat[] = []
  const re = /<LatitudeDegrees>\s*([-\d.]+)\s*<\/LatitudeDegrees>\s*<LongitudeDegrees>\s*([-\d.]+)\s*<\/LongitudeDegrees>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const lat = Number(m[1]), lng = Number(m[2])
    if (valid(lat, lng)) out.push([lng, lat])
  }
  return out
}

/** FIT (Garmin, Wahoo, …): posities staan in "semicircles". */
export function parseFit(bytes: Uint8Array): LngLat[] {
  const decoder = new Decoder(Stream.fromByteArray(bytes))
  if (!decoder.isFIT()) return []
  const { messages } = decoder.read({ applyScaleAndOffset: true, convertDateTimesToDates: false })
  const toDeg = 180 / 2 ** 31
  const out: LngLat[] = []
  for (const r of (messages.recordMesgs ?? []) as { positionLat?: number; positionLong?: number }[]) {
    if (r.positionLat == null || r.positionLong == null) continue
    const lat = r.positionLat * toDeg, lng = r.positionLong * toDeg
    if (valid(lat, lng)) out.push([lng, lat])
  }
  return out
}

/** Kiest de juiste lezer op basis van de bestandsnaam (ook .gz). */
export function parseTrackFile(name: string, data: Uint8Array): LngLat[] {
  let n = name.toLowerCase()
  if (n.endsWith('.gz')) {
    data = gunzipSync(data)
    n = n.slice(0, -3)
  }
  if (n.endsWith('.gpx')) return parseGpx(strFromU8(data))
  if (n.endsWith('.tcx')) return parseTcx(strFromU8(data).trimStart())
  if (n.endsWith('.fit')) return parseFit(data)
  return []
}

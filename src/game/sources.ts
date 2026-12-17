import type { Photo } from '../types'
import { unflatten } from '../lib/geo'

type P = [number, number]

/** Kleine voorspelbare dobbelsteen (voor tests); standaard Math.random. */
export type Rng = () => number

/** Een paar foto's kiezen, verspreid: niet twee foto's van (bijna) dezelfde plek. */
export function pickPhotos(photos: Photo[], n: number, rng: Rng = Math.random): Photo[] {
  const pool = photos.filter((p) => !p.video && p.hasThumb && Number.isFinite(p.lat) && Number.isFinite(p.lng))
  const shuffled = [...pool].sort(() => rng() - 0.5)
  const out: Photo[] = []
  for (const p of shuffled) {
    if (out.length >= n) break
    if (out.some((o) => Math.abs(o.lat - p.lat) < 0.01 && Math.abs(o.lng - p.lng) < 0.01)) continue
    out.push(p)
  }
  // Te weinig verschillende plekken: dan toch aanvullen
  for (const p of shuffled) { if (out.length >= n) break; if (!out.includes(p)) out.push(p) }
  return out
}

/**
 * Willekeurige plekken langs je routes, gewogen naar lengte: een lange rit levert vaker een punt op dan
 * een kort ritje. Geeft punten met het tijdstip en id van de rit.
 */
export function pointsAlongRoutes(routes: { tripId: string; start: number; flat: number[] }[], n: number, rng: Rng = Math.random): { lng: number; lat: number; tripId: string; t: number }[] {
  const lines = routes.map((r) => ({ ...r, c: unflatten(r.flat) as P[] })).filter((r) => r.c.length >= 2)
  const seg: { r: (typeof lines)[number]; i: number; w: number }[] = []
  for (const r of lines) for (let i = 1; i < r.c.length; i++) {
    const [a, b] = [r.c[i - 1], r.c[i]]
    const w = Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1])
    if (w > 0) seg.push({ r, i, w })
  }
  const total = seg.reduce((s, x) => s + x.w, 0)
  if (!total) return []
  const out: { lng: number; lat: number; tripId: string; t: number }[] = []
  for (let k = 0; k < n; k++) {
    let x = rng() * total
    const s = seg.find((q) => (x -= q.w) <= 0) ?? seg[seg.length - 1]
    const f = rng()
    const [a, b] = [s.r.c[s.i - 1], s.r.c[s.i]]
    out.push({ lng: a[0] + (b[0] - a[0]) * f, lat: a[1] + (b[1] - a[1]) * f, tripId: s.r.tripId, t: s.r.start })
  }
  return out
}

/** Een straatbeeld van Panoramax (open, Europees) vlak bij een punt. */
export interface StreetImage { id: string; lng: number; lat: number; url: string; thumb: string; pano: boolean; heading?: number; taken?: string; license?: string; by?: string }

export async function streetImageNear(lng: number, lat: number, radiusM = 120, fetcher: typeof fetch = fetch): Promise<StreetImage | undefined> {
  const dLat = radiusM / 111320, dLng = radiusM / (111320 * Math.cos((lat * Math.PI) / 180))
  const res = await fetcher(`https://api.panoramax.xyz/api/search?bbox=${(lng - dLng).toFixed(5)},${(lat - dLat).toFixed(5)},${(lng + dLng).toFixed(5)},${(lat + dLat).toFixed(5)}&limit=10`)
  if (!res.ok) return undefined
  const data = (await res.json()) as { features?: { id: string; geometry: { coordinates: P }; assets?: Record<string, { href: string }>; properties?: Record<string, unknown>; providers?: { name: string }[] }[] }
  const f = (data.features ?? [])
    .filter((x) => x.assets?.sd?.href || x.assets?.hd?.href)
    .sort((a, b) => Math.hypot(a.geometry.coordinates[0] - lng, a.geometry.coordinates[1] - lat) - Math.hypot(b.geometry.coordinates[0] - lng, b.geometry.coordinates[1] - lat))[0]
  if (!f) return undefined
  const props = f.properties ?? {}
  const fov = (props['pers:interior_orientation'] as { field_of_view?: number } | undefined)?.field_of_view
  return {
    id: f.id, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
    // Standaardkwaliteit: een 360°-beeld in HD is vaak meerdere MB en laadt traag
    url: f.assets!.sd?.href ?? f.assets!.hd!.href, thumb: f.assets!.thumb?.href ?? f.assets!.sd?.href ?? '',
    pano: fov === 360, heading: typeof props['view:azimuth'] === 'number' ? (props['view:azimuth'] as number) : undefined,
    taken: typeof props.datetime === 'string' ? props.datetime : undefined,
    license: (props.license as string | undefined) ?? 'CC-BY-SA-4.0', by: f.providers?.[0]?.name,
  }
}

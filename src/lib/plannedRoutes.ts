import { db } from '../db'
import type { MapsItem, Mode, RoadRoute, Trip } from '../types'
import { geocode } from './geocode'
import { flatten, simplify } from './geo'
import { ROAD_VERSION } from './roads'
import { withRouteDetails } from '../importers/mapsActivity'

/**
 * Opgevraagde routes uit je Google Maps-geschiedenis die je zelf aanvinkt als "gereden" omzetten naar ritten.
 * Bestemming: precies uit de link, of opgezocht via het adres (Nominatim). Vertrek: wat je kiest (bijv. Thuis).
 * De weg komt van de routeserver van OpenStreetMap (of, bij OV, het spoornet).
 */

const CONSENT_KEY = 'mijn-reizen:maps-routes-toestemming'
export const hasPlannedConsent = () => localStorage.getItem(CONSENT_KEY) === 'ja'
export const setPlannedConsent = (on: boolean) => (on ? localStorage.setItem(CONSENT_KEY, 'ja') : localStorage.removeItem(CONSENT_KEY))

export type RouteMode = 'car' | 'cycling' | 'walking' | 'transit'
/** Vertrekpunt: een gelabelde plaats, een adres (bijv. je thuisadres of zelf ingetypt), of het vertrekpunt van de route zelf. */
export type Origin = { kind: 'label'; label: MapsItem } | { kind: 'address'; text: string; name?: string } | { kind: 'from' }

/** Heeft deze route zelf een bekend vertrekpunt (niet "je locatie op dat moment")? */
export const hasOwnOrigin = (item: MapsItem) => { const r = withRouteDetails(item); return !!(r.from || r.fromAddress || r.fromLat != null) }
export const tripIdFor = (item: MapsItem, back = false) => `maps:${item.id}${back ? ':terug' : ''}`

const PROFILE: Record<Exclude<RouteMode, 'transit'>, string> = { car: 'routed-car', cycling: 'routed-bike', walking: 'routed-foot' }
const MODE_OF: Record<RouteMode, Mode> = { car: 'car', cycling: 'cycling', walking: 'walking', transit: 'train' }

let lastRoute = 0
const routeCache = new Map<string, Promise<{ coords: [number, number][]; meters: number; seconds: number } | undefined>>()

async function roadRoute(profile: string, pts: [number, number][], fetcher: typeof fetch) {
  const key = `${profile}|${pts.map((p) => p.map((v) => v.toFixed(4)).join(',')).join('|')}`
  let p = routeCache.get(key)
  if (!p) {
    p = (async () => {
      const d = lastRoute + 1100 - Date.now()
      if (d > 0) await new Promise((r) => setTimeout(r, d))
      lastRoute = Date.now()
      const url = `https://routing.openstreetmap.de/${profile}/route/v1/driving/${pts.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(';')}?overview=full&geometries=geojson`
      const res = await fetcher(url)
      if (!res.ok) throw new Error('Routeserver niet bereikbaar')
      const data = (await res.json()) as { code: string; routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] }
      const r = data.code === 'Ok' ? data.routes?.[0] : undefined
      return r ? { coords: r.geometry.coordinates, meters: r.distance, seconds: r.duration } : undefined
    })()
    routeCache.set(key, p)
    p.catch(() => routeCache.delete(key))
  }
  return p
}

/** Treinroute (NL-netwerk via stations, anders Europees netwerk); undefined als het niet lukt. */
async function railRoute(a: [number, number], b: [number, number]) {
  const { loadRailNetwork, loadEuropeRailNetwork } = await import('./rail')
  const nl = await loadRailNetwork().catch(() => undefined)
  const sa = nl?.nearestStation(a[0], a[1]), sb = nl?.nearestStation(b[0], b[1])
  const r = (sa && sb && sa !== sb ? nl!.route(sa, sb) : undefined)
    ?? (await loadEuropeRailNetwork().catch(() => undefined))?.routeBetween(a, b, 5000)
  return r ? { coords: r.coords, meters: r.meters, seconds: (r.meters / 1000 / 80) * 3600 } : undefined
}

/** Begin-, tussen- en eindpunten bepalen. Gooit een fout met uitleg als dat niet lukt. */
export async function endpoints(raw: MapsItem, origin: Origin, fetcher: typeof fetch = fetch): Promise<{ from: [number, number]; via: [number, number][]; to: [number, number] }> {
  const item = withRouteDetails(raw)
  const near: [number, number] | undefined = item.lat != null ? [item.lng!, item.lat] : undefined
  let to: [number, number] | undefined = item.exact && item.lat != null ? [item.lng!, item.lat] : undefined
  if (!to && item.address) to = await geocode(item.address, near, fetcher)
  if (!to) to = await geocode(item.text, near, fetcher)
  if (!to) throw new Error(`Bestemming "${item.text}" niet gevonden`)
  let from: [number, number] | undefined
  if (origin.kind === 'label') from = [origin.label.lng!, origin.label.lat!]
  else if (origin.kind === 'address') {
    from = await geocode(origin.text, near ?? to, fetcher)
    if (!from) throw new Error(`Vertrekadres "${origin.text}" niet gevonden`)
  } else if (item.fromLat != null) from = [item.fromLng!, item.fromLat]
  else if (item.fromAddress) from = await geocode(item.fromAddress, near ?? to, fetcher) ?? (item.from ? await geocode(item.from, near ?? to, fetcher) : undefined)
  else if (item.from) from = await geocode(item.from, near ?? to, fetcher)
  if (!from) throw new Error(item.from ? `Vertrekpunt "${item.from}" niet gevonden` : 'Kies een vertrekpunt')
  // Tussenstops: opzoeken; wat niet te vinden is, slaan we over
  const via: [number, number][] = []
  for (const v of item.via ?? []) { const p = await geocode(v, to, fetcher); if (p) via.push(p) }
  return { from, via, to }
}

/** Maakt de rit (en eventueel de terugrit) aan en slaat ze op. */
export async function addDrivenRoute(item: MapsItem, origin: Origin, mode: RouteMode, returnTrip: boolean, fetcher: typeof fetch = fetch): Promise<Trip[]> {
  const { from, via, to } = await endpoints(item, origin, fetcher)
  const go = async (pts: [number, number][]) =>
    (mode === 'transit' && pts.length === 2 ? await railRoute(pts[0], pts[1]) : undefined) ?? await roadRoute(PROFILE[mode === 'transit' ? 'car' : mode], pts, fetcher)
  const there = await go([from, ...via, to])
  if (!there) throw new Error('Geen route gevonden')
  const own = withRouteDetails(item)
  const fromName = origin.kind === 'label' ? origin.label.text : origin.kind === 'address' ? (origin.name ?? origin.text) : own.from || 'Vertrek'
  const make = (r: NonNullable<typeof there>, back: boolean, start: number): { trip: Trip; road: RoadRoute } => {
    const id = tripIdFor(item, back)
    const [a, b] = back ? [to, from] : [from, to]
    return {
      trip: {
        id, source: 'maps', sourceId: item.id, mode: MODE_OF[mode], subtype: `${{ car: 'Auto', cycling: 'Fiets', walking: 'Lopen', transit: 'OV' }[mode]} (uit Google Maps)`,
        name: back ? `${item.text} → ${fromName}` : `${fromName} → ${item.text}`,
        start, durationS: Math.round(r.seconds), elapsedS: Math.round(r.seconds), distanceM: Math.round(r.meters),
        startLat: a[1], startLng: a[0], endLat: b[1], endLng: b[0], fromMaps: { itemId: item.id, returnTrip: back || undefined },
      },
      road: { tripId: id, status: 'ok', coords: flatten(simplify(r.coords, 0.00004)), distanceM: Math.round(r.meters), profile: mode, at: Date.now(), v: ROAD_VERSION, method: 'uit Google Maps' },
    }
  }
  const out = [make(there, false, item.time)]
  if (returnTrip) {
    const back = await go([to, from]) // terug: rechtstreeks, zonder de tussenstops
    // Terugrit: tijdstip onbekend, dus na de heenrit plus een geschat verblijf van 3 uur
    if (back) out.push(make(back, true, item.time + Math.round(there.seconds) * 1000 + 3 * 3600000))
  }
  await db.transaction('rw', db.trips, db.roads, async () => {
    await db.trips.bulkPut(out.map((o) => o.trip))
    await db.roads.bulkPut(out.map((o) => o.road))
  })
  return out.map((o) => o.trip)
}

/** Aanvinken ongedaan maken. */
export async function removeDrivenRoute(item: MapsItem) {
  const ids = [tripIdFor(item), tripIdFor(item, true)]
  await db.transaction('rw', db.trips, db.roads, async () => {
    await db.trips.bulkDelete(ids)
    await db.roads.bulkDelete(ids)
  })
}

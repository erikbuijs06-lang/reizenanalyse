import { db } from '../db'
import type { Mode, Trip } from '../types'
import { flatten, greatCircle, haversineM, simplify } from './geo'

/**
 * Ritten zelf intekenen op de kaart. Tussen twee aangeklikte punten volgt de lijn de weg (auto, fiets, lopen),
 * het spoor (trein) of gaat recht (vliegtuig, boot, of als je geen routeserver wilt gebruiken).
 */

export type P = [number, number]
/** Gemiddelde snelheid (km/u) om de duur te schatten. */
export const SPEED: Record<Mode, number> = { car: 60, cycling: 18, walking: 5, running: 10, train: 80, transit: 25, flight: 700, water: 20, other: 30 }
const PROFILE: Partial<Record<Mode, string>> = { car: 'routed-car', transit: 'routed-car', cycling: 'routed-bike', walking: 'routed-foot', running: 'routed-foot' }

let last = 0
const throttle = async () => { const d = last + 1100 - Date.now(); if (d > 0) await new Promise((r) => setTimeout(r, d)); last = Date.now() }

export const lineLengthM = (pts: P[]) => pts.reduce((s, p, i) => (i ? s + haversineM(pts[i - 1][1], pts[i - 1][0], p[1], p[0]) : 0), 0)

/** Het stukje lijn tussen twee aangeklikte punten. `follow` = wegen/spoor volgen (anders recht). */
export async function segment(mode: Mode, a: P, b: P, follow: boolean, fetcher: typeof fetch = fetch): Promise<P[]> {
  if (mode === 'flight') return greatCircle(a[0], a[1], b[0], b[1], 32)
  if (follow && mode === 'water') {
    // Boot: over een veerbootlijn of over zee, niet over land
    const { waterRoute } = await import('./seaRoute')
    return (await waterRoute(a, b).catch(() => undefined)) ?? [a, b]
  }
  if (!follow || mode === 'water' || mode === 'other') return [a, b]
  if (mode === 'train' || mode === 'transit') {
    // OV: over het spoor als er een station in de buurt is; bus/tram in de stad (zelfde station) gewoon over de weg
    const { ovRailRoute } = await import('./ovRoute')
    const r = await ovRailRoute([a, b])
    if (r) return r.coords
    if (mode === 'train') {
      const { loadEuropeRailNetwork } = await import('./rail')
      return (await loadEuropeRailNetwork().catch(() => undefined))?.routeBetween(a, b, 15000)?.coords ?? [a, b]
    }
  }
  const profile = PROFILE[mode]!
  try {
    await throttle()
    const res = await fetcher(`https://routing.openstreetmap.de/${profile}/route/v1/driving/${a[0].toFixed(5)},${a[1].toFixed(5)};${b[0].toFixed(5)},${b[1].toFixed(5)}?overview=full&geometries=geojson`)
    const data = (await res.json()) as { code: string; routes?: { geometry: { coordinates: P[] } }[] }
    return data.code === 'Ok' && data.routes?.[0] ? data.routes[0].geometry.coordinates : [a, b]
  } catch {
    return [a, b] // geen verbinding: dan een rechte lijn
  }
}

export interface ManualTrip { line: P[]; mode: Mode; start: number; name: string; returnTrip: boolean }

/** Slaat de ingetekende rit (en eventueel de terugrit) op. */
export async function saveManualTrip({ line, mode, start, name, returnTrip }: ManualTrip): Promise<Trip[]> {
  const meters = lineLengthM(line)
  const seconds = Math.round((meters / 1000 / SPEED[mode]) * 3600)
  const make = (pts: P[], back: boolean, t: number): Trip => ({
    id: `manual:${Date.now()}${back ? ':terug' : ''}`, source: 'manual', sourceId: String(t), mode,
    subtype: 'Handmatig ingetekend', name: back ? `${name} (terug)` : name,
    start: t, durationS: seconds, elapsedS: seconds, distanceM: Math.round(meters),
    startLat: pts[0][1], startLng: pts[0][0], endLat: pts[pts.length - 1][1], endLng: pts[pts.length - 1][0],
  })
  const trips = [make(line, false, start)]
  if (returnTrip) trips.push(make([...line].reverse(), true, start + seconds * 1000 + 3 * 3600000))
  const routes = trips.map((t, i) => ({ tripId: t.id, source: 'manual' as const, coords: flatten(simplify(i ? [...line].reverse() : line, 0.00003)) }))
  await db.transaction('rw', db.trips, db.routes, async () => {
    await db.trips.bulkPut(trips)
    await db.routes.bulkPut(routes)
  })
  return trips
}

export async function deleteManualTrip(id: string) {
  await db.transaction('rw', db.trips, db.routes, async () => {
    await db.trips.delete(id)
    await db.routes.delete(id)
  })
}

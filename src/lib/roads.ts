import { db } from '../db'
import type { Mode, RoadRoute, Trip } from '../types'
import { flatten, haversineM, simplify, unflatten } from './geo'

/**
 * Ritten op de weg leggen met de openbare routeservers van OpenStreetMap (FOSSGIS, routing.openstreetmap.de).
 * Gebruiksregels: maximaal één verzoek per seconde en geen zwaar gebruik. Daarom: rustig na elkaar,
 * elk resultaat bewaard, en elke rit maar één keer.
 * Privacy: begin-, eind- en tussenpunten van de rit worden naar die server gestuurd. Alleen na toestemming.
 */

const SERVER = 'https://routing.openstreetmap.de'
export const PROFILES: Partial<Record<Mode, string>> = { car: 'routed-car', cycling: 'routed-bike', walking: 'routed-foot', running: 'routed-foot' }
const MIN_DISTANCE_M = 400
const MAX_WAYPOINTS = 20
const PAUSE_MS = 1100

const CONSENT_KEY = 'mijn-reizen:wegen-toestemming'
export const hasConsent = () => localStorage.getItem(CONSENT_KEY) === 'ja'
export const setConsent = (on: boolean) => (on ? localStorage.setItem(CONSENT_KEY, 'ja') : localStorage.removeItem(CONSENT_KEY))

/** Ritten die een weg nodig hebben: auto/fiets/lopen uit Google Tijdlijn (die heeft geen nauwkeurige GPS-lijn). */
export function needsRoad(t: Trip): boolean {
  return t.source === 'google' && !!PROFILES[t.mode] && t.startLat != null && t.endLat != null && t.distanceM >= MIN_DISTANCE_M
}

/**
 * Punten om langs te routeren: begin, de tussenpunten van Google (uitgedund) en het eind.
 * Punten die vlak bij elkaar liggen (< 150 m) of terugspringen worden overgeslagen.
 */
export function waypoints(t: Trip, routeFlat?: number[]): [number, number][] {
  const raw: [number, number][] = routeFlat ? unflatten(routeFlat) : []
  const pts: [number, number][] = [[t.startLng!, t.startLat!], ...raw, [t.endLng!, t.endLat!]]
  const out: [number, number][] = []
  for (const p of pts) {
    const last = out[out.length - 1]
    if (!last || haversineM(last[1], last[0], p[1], p[0]) > 150) out.push(p)
  }
  const end: [number, number] = [t.endLng!, t.endLat!]
  if (out.length === 1 || haversineM(out[out.length - 1][1], out[out.length - 1][0], end[1], end[0]) > 1) out.push(end)
  if (out.length <= MAX_WAYPOINTS) return out
  // Gelijkmatig uitdunnen, begin en eind blijven
  const step = (out.length - 1) / (MAX_WAYPOINTS - 1)
  return Array.from({ length: MAX_WAYPOINTS }, (_, i) => out[Math.round(i * step)])
}

export function routeUrl(profile: string, pts: [number, number][]): string {
  const coords = pts.map(([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(';')
  return `${SERVER}/${profile}/route/v1/driving/${coords}?overview=full&geometries=geojson&continue_straight=false`
}

/** Is de gevonden weg geloofwaardig? Vergelijkt met de afstand die Google mat. */
export function plausible(routedM: number, tripM: number): boolean {
  if (!tripM) return true
  const r = routedM / tripM
  return r > 0.6 && r < 1.8
}

interface OsrmResponse { code: string; routes?: { distance: number; geometry: { coordinates: [number, number][] } }[] }

/** Vraagt de weg op voor één rit. */
export async function roadFor(t: Trip, routeFlat: number[] | undefined, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<RoadRoute> {
  const profile = PROFILES[t.mode]!
  const res = await fetcher(routeUrl(profile, waypoints(t, routeFlat)), { signal })
  if (res.status === 429) throw new RateLimited()
  if (!res.ok) return { tripId: t.id, status: 'failed', profile, at: Date.now() }
  const data = (await res.json()) as OsrmResponse
  const r = data.routes?.[0]
  if (data.code !== 'Ok' || !r || !plausible(r.distance, t.distanceM)) return { tripId: t.id, status: 'failed', profile, at: Date.now() }
  return { tripId: t.id, status: 'ok', profile, distanceM: Math.round(r.distance), coords: flatten(simplify(r.geometry.coordinates, 0.00004)), at: Date.now() }
}

export class RateLimited extends Error {}

// ---------- achtergrondtaak (blijft lopen als je van tabblad wisselt) ----------

export interface RoadProgress { running: boolean; done: number; total: number; ok: number; failed: number; error?: string }
type Listener = (p: RoadProgress) => void

let state: RoadProgress = { running: false, done: 0, total: 0, ok: 0, failed: 0 }
let abort: AbortController | null = null
const listeners = new Set<Listener>()
const emit = (p: Partial<RoadProgress>) => { state = { ...state, ...p }; listeners.forEach((l) => l(state)) }
export const roadProgress = () => state
export function onRoadProgress(l: Listener) { listeners.add(l); return () => { listeners.delete(l) } }

/** Hoeveel ritten nog op de weg gelegd kunnen worden. */
export async function pendingRoadTrips(): Promise<Trip[]> {
  const [trips, done] = await Promise.all([db.trips.where('source').equals('google').toArray(), db.roads.toCollection().primaryKeys()])
  const doneSet = new Set(done)
  return trips.filter((t) => needsRoad(t) && !doneSet.has(t.id)).sort((a, b) => b.start - a.start) // nieuwste eerst
}

export async function startRoadMatching(onBatch?: () => void) {
  if (state.running) return
  abort = new AbortController()
  const signal = abort.signal
  const todo = await pendingRoadTrips()
  emit({ running: true, done: 0, total: todo.length, ok: 0, failed: 0, error: undefined })
  let batch = 0
  for (const t of todo) {
    if (signal.aborted) break
    const started = Date.now()
    try {
      const route = await db.routes.get(t.id)
      const road = await roadFor(t, route?.coords, fetch, signal)
      await db.roads.put(road)
      emit({ done: state.done + 1, ok: state.ok + (road.status === 'ok' ? 1 : 0), failed: state.failed + (road.status === 'failed' ? 1 : 0) })
      if (++batch % 20 === 0) onBatch?.()
    } catch (e) {
      if (signal.aborted) break
      if (e instanceof RateLimited) { await sleep(30000, signal); continue } // even wachten als de server het te druk vindt
      emit({ error: 'Geen verbinding met de routeserver. Probeer het later opnieuw.' })
      break
    }
    await sleep(Math.max(0, PAUSE_MS - (Date.now() - started)), signal)
  }
  emit({ running: false })
  onBatch?.()
}

export function stopRoadMatching() { abort?.abort(); emit({ running: false }) }

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((res) => {
  const id = setTimeout(res, ms)
  signal.addEventListener('abort', () => { clearTimeout(id); res() }, { once: true })
})

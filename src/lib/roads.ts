import { db } from '../db'
import type { Mode, RoadRoute, Trip } from '../types'
import { flatten, haversineM, simplify, unflatten } from './geo'
import { cleanPath, pathLengthM } from './pathclean'

/**
 * Ritten op de weg leggen met de openbare routeservers van OpenStreetMap (FOSSGIS, routing.openstreetmap.de).
 * Gebruiksregels: maximaal één verzoek per seconde en geen zwaar gebruik. Daarom: rustig na elkaar,
 * elk resultaat bewaard, en elke rit maar één keer.
 * Privacy: begin-, eind- en tussenpunten van de rit worden naar die server gestuurd. Alleen na toestemming.
 */

const SERVER = 'https://routing.openstreetmap.de'
const CAR = 'routed-car', BIKE = 'routed-bike', FOOT = 'routed-foot'
export const PROFILES: Partial<Record<Mode, string>> = { car: CAR, cycling: BIKE, walking: FOOT, running: FOOT, transit: CAR, other: CAR }
const MIN_DISTANCE_M = 150
const MAX_WAYPOINTS = 20
const PAUSE_MS = 1100
/** Verhoog dit als de zoekmethode beter wordt: dan worden eerder mislukte ritten opnieuw geprobeerd. */
export const ROAD_VERSION = 3

const CONSENT_KEY = 'mijn-reizen:wegen-toestemming'
export const hasConsent = () => localStorage.getItem(CONSENT_KEY) === 'ja'
export const setConsent = (on: boolean) => (on ? localStorage.setItem(CONSENT_KEY, 'ja') : localStorage.removeItem(CONSENT_KEY))

/**
 * Ritten die een weg nodig hebben: alles uit Google Tijdlijn over land (auto, fiets, lopen, bus/tram, onbekend).
 * Trein, vliegtuig en boot niet: die hebben hun eigen weergave.
 */
export function needsRoad(t: Trip, routeFlat?: number[]): boolean {
  if (t.source !== 'google' || !PROFILES[t.mode] || t.startLat == null || t.endLat == null) return false
  // Google meldt niet altijd een afstand (dan 0), en bij een rondrit liggen begin en eind op dezelfde plek:
  // dan telt de lengte van de (opgeschoonde) GPS-punten.
  return effectiveDistance(t, routeFlat) >= MIN_DISTANCE_M
}

const straightM = (t: Trip) => haversineM(t.startLat!, t.startLng!, t.endLat!, t.endLng!)

/** De beste schatting van de afstand: wat Google mat, anders de lengte van de (opgeschoonde) punten, anders hemelsbreed. */
export function effectiveDistance(t: Trip, routeFlat?: number[]): number {
  if (t.distanceM > 0) return t.distanceM
  if (routeFlat?.length) return Math.max(straightM(t), pathLengthM(cleanPath([[t.startLng!, t.startLat!], ...unflatten(routeFlat), [t.endLng!, t.endLat!]])))
  return straightM(t)
}

/** Gemiddelde snelheid in km/u, op basis van de afstand die Google mat (of hemelsbreed). */
const speedKmh = (t: Trip) => (t.durationS > 0 ? ((t.distanceM || straightM(t)) / t.durationS) * 3.6 : undefined)

/** Welk routeprofiel past het best bij de snelheid? (Google vergist zich soms in het vervoermiddel.) */
export function profileBySpeed(t: Trip): string {
  const v = speedKmh(t)
  if (v === undefined) return PROFILES[t.mode] ?? CAR
  return v < 7 ? FOOT : v < 25 ? BIKE : CAR
}

/**
 * Punten om langs te routeren: begin, de tussenpunten van Google (uitgedund) en het eind.
 * Punten die vlak bij elkaar liggen (< 150 m) worden overgeslagen.
 */
export function waypoints(t: Trip, routeFlat?: number[]): [number, number][] {
  const raw: [number, number][] = routeFlat ? unflatten(routeFlat) : []
  // Eerst uitschieters weghalen: één verkeerd GPS-punt laat de route anders een grote omweg maken
  const pts = cleanPath([[t.startLng!, t.startLat!], ...raw, [t.endLng!, t.endLat!]])
  const out: [number, number][] = []
  for (const p of pts) {
    const last = out[out.length - 1]
    if (!last || haversineM(last[1], last[0], p[1], p[0]) > 150) out.push(p)
  }
  const end: [number, number] = [t.endLng!, t.endLat!]
  if (out.length === 1 || haversineM(out[out.length - 1][1], out[out.length - 1][0], end[1], end[0]) > 1) out.push(end)
  if (out.length <= MAX_WAYPOINTS) return out
  const step = (out.length - 1) / (MAX_WAYPOINTS - 1)
  return Array.from({ length: MAX_WAYPOINTS }, (_, i) => out[Math.round(i * step)])
}

export function routeUrl(profile: string, pts: [number, number][]): string {
  const coords = pts.map(([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(';')
  return `${SERVER}/${profile}/route/v1/driving/${coords}?overview=full&geometries=geojson&continue_straight=false`
}

/** Strenge controle: de weg lijkt op de afstand die Google mat. */
export function plausible(routedM: number, tripM: number): boolean {
  if (!tripM) return true
  const r = routedM / tripM
  return r > 0.7 && r < 1.4
}

/** Tussenpunten die verder dan dit van een weg liggen, trekken de route scheef (bijv. een punt in een meer). */
const MAX_SNAP_M = 250

/**
 * Ruimere controle voor latere pogingen: Google's afstand is soms flink mis (bijv. bij een gemiste
 * tussenstop), dus mag de weg meer afwijken, zolang hij niet absurd lang is t.o.v. hemelsbreed.
 */
export function plausibleRelaxed(routedM: number, t: Trip, tripM = t.distanceM): boolean {
  const direct = straightM(t)
  if (routedM > Math.max(direct * 3, direct + 3000)) return false
  if (!tripM) return true
  const r = routedM / tripM
  return r > 0.4 && r < 2.5
}

interface OsrmResponse {
  code: string
  routes?: { distance: number; geometry: { coordinates: [number, number][] } }[]
  /** Per opgegeven punt: hoe ver de server het moest verschuiven om op een weg te komen */
  waypoints?: { distance?: number }[]
}

export class RateLimited extends Error {}

async function ask(profile: string, pts: [number, number][], fetcher: typeof fetch, signal?: AbortSignal) {
  const res = await fetcher(routeUrl(profile, pts), { signal })
  if (res.status === 429) throw new RateLimited()
  if (!res.ok) return undefined
  const data = (await res.json()) as OsrmResponse
  const route = data.code === 'Ok' ? data.routes?.[0] : undefined
  if (!route) return undefined
  // Hoogste verschuiving van een tússenpunt (begin en eind mogen wat verder van de weg liggen, bijv. een parkeerplaats)
  const maxSnap = Math.max(0, ...(data.waypoints ?? []).slice(1, -1).map((w) => w.distance ?? 0))
  return { ...route, maxSnap }
}

/**
 * Vraagt de weg op voor één rit, in maximaal drie pogingen:
 *  1. langs de tussenpunten van Google, met het profiel van het vervoermiddel (strenge controle);
 *  2. alleen begin en eind (tussenpunten van Google liggen soms ernaast en veroorzaken omwegen);
 *  3. alleen begin en eind met het profiel dat bij de snelheid past (als Google zich vergiste in het vervoer).
 * `pause` wordt tussen pogingen aangeroepen (één verzoek per seconde).
 */
export async function roadFor(
  t: Trip, routeFlat: number[] | undefined, fetcher: typeof fetch = fetch, signal?: AbortSignal,
  pause: () => Promise<void> = async () => {},
): Promise<RoadRoute> {
  const own = PROFILES[t.mode] ?? CAR
  const ends: [number, number][] = [[t.startLng!, t.startLat!], [t.endLng!, t.endLat!]]
  const pts = waypoints(t, routeFlat)
  const dist = effectiveDistance(t, routeFlat)
  const attempts: { profile: string; pts: [number, number][]; ok: (m: number, snap: number) => boolean; method: string }[] = []
  if (pts.length > 2) attempts.push({ profile: own, pts, ok: (m, snap) => snap <= MAX_SNAP_M && plausible(m, dist), method: 'tussenpunten' })
  attempts.push({ profile: own, pts: ends, ok: (m) => plausibleRelaxed(m, t, dist), method: 'begin-eind' })
  const bySpeed = profileBySpeed(t)
  if (bySpeed !== own) attempts.push({ profile: bySpeed, pts: ends, ok: (m) => plausibleRelaxed(m, t, dist), method: 'ander profiel' })

  for (const [i, a] of attempts.entries()) {
    if (i > 0) await pause()
    const r = await ask(a.profile, a.pts, fetcher, signal)
    if (r && a.ok(r.distance, r.maxSnap)) {
      return { tripId: t.id, status: 'ok', profile: a.profile, method: a.method, distanceM: Math.round(r.distance), coords: flatten(simplify(r.geometry.coordinates, 0.00004)), at: Date.now(), v: ROAD_VERSION }
    }
  }
  return { tripId: t.id, status: 'failed', profile: own, at: Date.now(), v: ROAD_VERSION }
}

// ---------- achtergrondtaak (blijft lopen als je van tabblad wisselt) ----------

export interface RoadProgress { running: boolean; done: number; total: number; ok: number; failed: number; error?: string }
type Listener = (p: RoadProgress) => void

let state: RoadProgress = { running: false, done: 0, total: 0, ok: 0, failed: 0 }
let abort: AbortController | null = null
const listeners = new Set<Listener>()
const emit = (p: Partial<RoadProgress>) => { state = { ...state, ...p }; listeners.forEach((l) => l(state)) }
export const roadProgress = () => state
export function onRoadProgress(l: Listener) { listeners.add(l); return () => { listeners.delete(l) } }

/** Ritten die nog op de weg gelegd kunnen worden (nieuw, of eerder mislukt met een oudere methode). */
export async function pendingRoadTrips(): Promise<Trip[]> {
  const [trips, roads, routes] = await Promise.all([
    db.trips.where('source').equals('google').toArray(), db.roads.toArray(), db.routes.where('source').equals('google').toArray(),
  ])
  const byId = new Map(trips.map((t) => [t.id, t]))
  const pathOf = new Map(routes.map((r) => [r.tripId, r.coords]))
  const finished = new Set(roads.filter((r) => {
    if ((r.v ?? 1) >= ROAD_VERSION) return true
    if (r.status !== 'ok') return false // eerder mislukt: opnieuw proberen
    // Eerder gelukt met de oude, ruimere controle: alleen opnieuw als het een flinke omweg lijkt
    const t = byId.get(r.tripId)
    return !t || !r.distanceM || r.distanceM / effectiveDistance(t, pathOf.get(t.id)) <= 1.4
  }).map((r) => r.tripId))
  return trips.filter((t) => needsRoad(t, pathOf.get(t.id)) && !finished.has(t.id)).sort((a, b) => b.start - a.start) // nieuwste eerst
}

/** Hoeveel ritten na alle pogingen niet op de weg lukten. */
export async function failedRoadCount(): Promise<number> {
  return db.roads.where('status').equals('failed').filter((r) => (r.v ?? 1) >= ROAD_VERSION).count()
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
      const road = await roadFor(t, route?.coords, fetch, signal, () => sleep(PAUSE_MS, signal))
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

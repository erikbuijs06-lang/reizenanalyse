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
export const ROAD_VERSION = 4

const CONSENT_KEY = 'mijn-reizen:wegen-toestemming'
export const hasConsent = () => localStorage.getItem(CONSENT_KEY) === 'ja'
export const setConsent = (on: boolean) => (on ? localStorage.setItem(CONSENT_KEY, 'ja') : localStorage.removeItem(CONSENT_KEY))

type P = [number, number]
const dist = (a: P, b: P) => haversineM(a[1], a[0], b[1], b[0])

/** Bronnen met een echte GPS-lijn: die hoeven niet op de weg gelegd te worden. */
const GPS_SOURCES = new Set<Trip['source']>(['strava', 'komoot', 'gpx', 'maps', 'manual', 'demo'])

/**
 * De lijn zoals die op de kaart staat (zonder weg): begin, eigen punten en eind, zonder uitschieters.
 * Ontbreekt het begin of eind, dan telt het eerste/laatste punt. Undefined als er geen lijn is.
 */
export function roadGeometry(t: Trip, routeFlat?: number[]): P[] | undefined {
  const pts: P[] = []
  if (t.startLat != null && t.startLng != null) pts.push([t.startLng, t.startLat])
  if (routeFlat?.length) pts.push(...unflatten(routeFlat))
  if (t.endLat != null && t.endLng != null) pts.push([t.endLng, t.endLat])
  const clean = cleanPath(pts)
  return clean.length >= 2 ? clean : undefined
}

/** Langste rechte stuk in een lijn (meters). Echte wegen en GPS hebben korte stukken; ontbrekende data lange. */
export function longestSegmentM(pts: P[]): number {
  let max = 0
  for (let i = 1; i < pts.length; i++) max = Math.max(max, dist(pts[i - 1], pts[i]))
  return max
}

/**
 * De beste schatting van de afstand. Wat Google mat, tenzij dat verdacht is: 0, of veel korter dan
 * de punten zelf (dan klopt het niet). Anders de lengte van de punten, minstens hemelsbreed.
 */
export function effectiveDistance(t: Trip, routeFlat?: number[]): number {
  const g = roadGeometry(t, routeFlat)
  const own = g ? Math.max(pathLengthM(g), dist(g[0], g[g.length - 1])) : 0
  if (t.distanceM > 0 && (!own || t.distanceM >= own * 0.5)) return t.distanceM
  return own
}

/**
 * Moet deze rit op de weg gelegd worden? Elke rit over land (auto, fiets, lopen, bus/tram, onbekend)
 * zonder eigen GPS-lijn, die als lijn op de kaart staat en minstens 150 m lang is.
 * Trein, vliegtuig en boot niet: die hebben hun eigen weergave.
 */
export function needsRoad(t: Trip, routeFlat?: number[]): boolean {
  if (GPS_SOURCES.has(t.source) || !PROFILES[t.mode] || t.virtual) return false
  if (!roadGeometry(t, routeFlat)) return false
  return effectiveDistance(t, routeFlat) >= MIN_DISTANCE_M
}

/** Gemiddelde snelheid in km/u. */
const speedKmh = (t: Trip, d: number) => (t.durationS > 0 ? (d / t.durationS) * 3.6 : undefined)

/** Welk routeprofiel past het best bij de snelheid? (Google vergist zich soms in het vervoermiddel.) */
export function profileBySpeed(t: Trip, routeFlat?: number[]): string {
  const v = speedKmh(t, effectiveDistance(t, routeFlat))
  if (v === undefined) return PROFILES[t.mode] ?? CAR
  return v < 7 ? FOOT : v < 25 ? BIKE : CAR
}

/**
 * Punten om langs te routeren: de lijn (zonder uitschieters), punten < 150 m uit elkaar samengevoegd,
 * maximaal 20, begin en eind blijven altijd.
 */
export function waypoints(t: Trip, routeFlat?: number[]): P[] {
  const pts = roadGeometry(t, routeFlat) ?? []
  if (pts.length < 2) return pts
  const end = pts[pts.length - 1]
  const out: P[] = []
  for (const p of pts.slice(0, -1)) {
    const last = out[out.length - 1]
    if (!last || dist(last, p) > 150) out.push(p)
  }
  if (out.length > 1 && dist(out[out.length - 1], end) < 150) out.pop()
  out.push(end)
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
export function plausibleRelaxed(routedM: number, t: Trip, tripM = t.distanceM, routeFlat?: number[]): boolean {
  const g = roadGeometry(t, routeFlat)
  const direct = g ? dist(g[0], g[g.length - 1]) : 0
  // Niet absurd lang t.o.v. hemelsbreed (behalve bij een rondrit, waar hemelsbreed bijna 0 is)
  if (direct > 300 && routedM > Math.max(direct * 3, direct + 3000)) return false
  if (!tripM) return true
  const r = routedM / tripM
  return r > 0.4 && r < 2.5 && (direct > 300 || routedM < tripM * 2)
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
  const pts = waypoints(t, routeFlat)
  const ends: P[] = [pts[0], pts[pts.length - 1]]
  const tripM = effectiveDistance(t, routeFlat)
  // Rondrit (begin ≈ eind): alleen begin-eind heeft geen zin, dan alleen via de punten
  const roundTrip = dist(ends[0], ends[1]) < Math.max(300, tripM * 0.15)
  const attempts: { profile: string; pts: [number, number][]; ok: (m: number, snap: number) => boolean; method: string }[] = []
  const bySpeed = profileBySpeed(t, routeFlat)
  if (pts.length > 2) {
    attempts.push({ profile: own, pts, ok: (m, snap) => snap <= MAX_SNAP_M && plausible(m, tripM), method: 'tussenpunten' })
    // Tussenpunten met een ruimere controle (punten liggen soms wat naast de weg)
    attempts.push({ profile: own, pts, ok: (m, snap) => snap <= 1000 && plausibleRelaxed(m, t, tripM, routeFlat), method: 'tussenpunten (ruim)' })
    if (bySpeed !== own) attempts.push({ profile: bySpeed, pts, ok: (m, snap) => snap <= 1000 && plausibleRelaxed(m, t, tripM, routeFlat), method: 'tussenpunten, ander profiel' })
  }
  if (!roundTrip) {
    attempts.push({ profile: own, pts: ends, ok: (m) => plausibleRelaxed(m, t, tripM, routeFlat), method: 'begin-eind' })
    if (bySpeed !== own) attempts.push({ profile: bySpeed, pts: ends, ok: (m) => plausibleRelaxed(m, t, tripM, routeFlat), method: 'ander profiel' })
  }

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

/** Is een eerder gevonden weg nog goed volgens de huidige regels? */
export function roadStillGood(r: RoadRoute, t: Trip, routeFlat?: number[]): boolean {
  if (r.status !== 'ok' || !r.coords || r.coords.length < 4) return false
  // Geen controle op rechte stukken: een lijn van de routeserver ligt altijd op een weg, en een weg kan
  // kilometers recht zijn (Afsluitdijk, polderwegen). Alleen een flinke omweg t.o.v. de rit telt.
  const d = effectiveDistance(t, routeFlat)
  return !r.distanceM || !d || r.distanceM / d <= 2.5
}

/**
 * Ritten die (opnieuw) op de weg gelegd moeten worden:
 *  - nog nooit geprobeerd;
 *  - eerder mislukt met een oudere methode;
 *  - eerder "gelukt", maar volgens de huidige regels niet goed (bijv. een recht stuk of een flinke omweg).
 */
export async function pendingRoadTrips(): Promise<Trip[]> {
  const [trips, roads, routes] = await Promise.all([db.trips.toArray(), db.roads.toArray(), db.routes.toArray()])
  const pathOf = new Map(routes.map((r) => [r.tripId, r.coords]))
  const roadOf = new Map(roads.map((r) => [r.tripId, r]))
  return trips.filter((t) => {
    const path = pathOf.get(t.id)
    if (!needsRoad(t, path)) return false
    const r = roadOf.get(t.id)
    if (!r) return true
    if (r.status === 'ok') return !roadStillGood(r, t, path)
    return (r.v ?? 1) < ROAD_VERSION
  }).sort((a, b) => b.start - a.start) // nieuwste eerst
}

/** Overzicht voor het paneel. */
export async function roadSummary() {
  const [trips, roads, routes] = await Promise.all([db.trips.toArray(), db.roads.toArray(), db.routes.toArray()])
  const pathOf = new Map(routes.map((r) => [r.tripId, r.coords]))
  const roadOf = new Map(roads.map((r) => [r.tripId, r]))
  let candidates = 0, ok = 0, failed = 0
  for (const t of trips) {
    const path = pathOf.get(t.id)
    if (!needsRoad(t, path)) continue
    candidates++
    const r = roadOf.get(t.id)
    if (r?.status === 'ok' && roadStillGood(r, t, path)) ok++
    else if (r?.status === 'failed' && (r.v ?? 1) >= ROAD_VERSION) failed++
  }
  return { candidates, ok, failed, pending: candidates - ok - failed }
}

/** Alles opnieuw: alle gevonden wegen wissen. */
export async function resetRoads() { await db.roads.clear() }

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

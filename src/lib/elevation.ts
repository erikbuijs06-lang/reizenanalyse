import { db } from '../db'
import type { Trip } from '../types'
import { haversineM, unflatten } from './geo'
import { cleanFlat } from './pathclean'

/**
 * Hoogtemeters schatten voor tochten zonder hoogtedata (bijv. uit Google Tijdlijn), met de openbare
 * hoogtekaart van Mapzen/AWS (terrarium-tegels, dezelfde als het 3D-terrein op de kaart).
 * Privacy: de app laadt de hoogtekaart-tegels van de gebieden waar je fietste of liep (zoals een kaart ook doet).
 */

const ZOOM = 12 // ±25 m per pixel in Nederland
const TILE_URL = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`
const STEP_M = 60
/** Alleen tochten op eigen kracht: bij auto of trein zegt "geklommen" niets (en zou het badges vertekenen). */
export const ELEVATION_MODES: Trip['mode'][] = ['cycling', 'walking', 'running']

const CONSENT_KEY = 'mijn-reizen:hoogte-toestemming'
export const hasElevationConsent = () => localStorage.getItem(CONSENT_KEY) === 'ja'
export const setElevationConsent = (on: boolean) => (on ? localStorage.setItem(CONSENT_KEY, 'ja') : localStorage.removeItem(CONSENT_KEY))

/** Terrarium: hoogte = R·256 + G + B/256 − 32768 (meter). */
export const decodeTerrarium = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768

const tileCache = new Map<string, Promise<Uint8ClampedArray | null>>()
async function loadTile(x: number, y: number): Promise<Uint8ClampedArray | null> {
  const key = `${x}/${y}`
  let p = tileCache.get(key)
  if (!p) {
    p = (async () => {
      const res = await fetch(TILE_URL(ZOOM, x, y))
      if (!res.ok) return null
      const bmp = await createImageBitmap(await res.blob())
      const c = new OffscreenCanvas(256, 256)
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(bmp, 0, 0)
      bmp.close()
      return ctx.getImageData(0, 0, 256, 256).data
    })().catch(() => null)
    tileCache.set(key, p)
  }
  return p
}

/** Hoogte (m) op een punt, of undefined als de tegel niet laadt. */
export async function elevationAt(lng: number, lat: number, tile = loadTile): Promise<number | undefined> {
  const n = 2 ** ZOOM
  const fx = ((lng + 180) / 360) * n
  const r = (lat * Math.PI) / 180
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n
  const x = Math.floor(fx), y = Math.floor(fy)
  const data = await tile(x, y)
  if (!data) return undefined
  const px = Math.min(255, Math.floor((fx - x) * 256)), py = Math.min(255, Math.floor((fy - y) * 256))
  const i = (py * 256 + px) * 4
  return decodeTerrarium(data[i], data[i + 1], data[i + 2])
}

/** Punten om de STEP_M meter langs een lijn. */
export function samplePoints(coords: [number, number][], step = STEP_M): [number, number][] {
  const out: [number, number][] = coords.length ? [coords[0]] : []
  for (let i = 1; i < coords.length; i++) {
    const [x1, y1] = coords[i - 1], [x2, y2] = coords[i]
    const d = haversineM(y1, x1, y2, x2)
    const k = Math.floor(d / step)
    for (let j = 1; j <= k; j++) out.push([x1 + ((x2 - x1) * j) / (k + 1), y1 + ((y2 - y1) * j) / (k + 1)])
    out.push(coords[i])
  }
  return out
}

/**
 * Totaal geklommen meters uit een hoogteprofiel. Eerst gladstrijken (de hoogtekaart is wat ruizig),
 * dan alleen klimmen meetellen van minstens `threshold` meter (zo tellen kleine hobbels en ruis niet mee).
 */
export function climbFromProfile(elev: number[], threshold = 4): number {
  if (elev.length < 2) return 0
  const w = 2
  const smooth = elev.map((_, i) => {
    let s = 0, n = 0
    for (let j = Math.max(0, i - w); j <= Math.min(elev.length - 1, i + w); j++) { s += elev[j]; n++ }
    return s / n
  })
  let gain = 0, low = smooth[0], high = smooth[0], climbing = false
  for (const h of smooth) {
    if (climbing) {
      if (h > high) high = h
      else if (high - h >= threshold) { gain += high - low; climbing = false; low = h }
    } else {
      if (h < low) low = h
      else if (h - low >= threshold) { climbing = true; high = h }
    }
  }
  if (climbing) gain += high - low
  return Math.round(gain)
}

/** Hoogtemeters voor één lijn. */
export async function climbForLine(coords: [number, number][], tile = loadTile): Promise<number | undefined> {
  const pts = samplePoints(coords)
  const elev: number[] = []
  for (const [lng, lat] of pts) {
    const h = await elevationAt(lng, lat, tile)
    if (h === undefined) return undefined
    elev.push(h)
  }
  return climbFromProfile(elev)
}

/** Tochten die (nog) geen hoogtemeters hebben maar wel een lijn: over de weg gelegd, of eigen punten. */
export async function pendingElevationTrips(): Promise<{ trip: Trip; coords: [number, number][] }[]> {
  const [trips, roads, routes] = await Promise.all([db.trips.toArray(), db.roads.where('status').equals('ok').toArray(), db.routes.toArray()])
  const roadOf = new Map(roads.map((r) => [r.tripId, r.coords!]))
  const routeOf = new Map(routes.map((r) => [r.tripId, r.source === 'google' ? cleanFlat(r.coords) : r.coords]))
  const out: { trip: Trip; coords: [number, number][] }[] = []
  for (const t of trips) {
    if (!ELEVATION_MODES.includes(t.mode) || t.virtual || t.elevationGainM !== undefined) continue
    const flat = roadOf.get(t.id) ?? routeOf.get(t.id)
    if (!flat || flat.length < 6) continue // minstens 3 punten
    out.push({ trip: t, coords: unflatten(flat) })
  }
  return out.sort((a, b) => b.trip.start - a.trip.start)
}

// ---------- achtergrondtaak ----------
export interface ElevationProgress { running: boolean; done: number; total: number }
let state: ElevationProgress = { running: false, done: 0, total: 0 }
let stop = false
const listeners = new Set<(p: ElevationProgress) => void>()
const emit = (p: Partial<ElevationProgress>) => { state = { ...state, ...p }; listeners.forEach((l) => l(state)) }
export const elevationProgress = () => state
export function onElevationProgress(l: (p: ElevationProgress) => void) { listeners.add(l); return () => { listeners.delete(l) } }
export function stopElevation() { stop = true }

export async function startElevation(onBatch?: () => void) {
  if (state.running) return
  stop = false
  const todo = await pendingElevationTrips()
  emit({ running: true, done: 0, total: todo.length })
  let batch: { key: string; changes: Partial<Trip> }[] = []
  for (const { trip, coords } of todo) {
    if (stop) break
    const gain = await climbForLine(coords)
    // Lukt het niet (bijv. geen internet), dan 0 niet opslaan: later opnieuw proberen
    if (gain !== undefined) batch.push({ key: trip.id, changes: { elevationGainM: gain, elevationEstimated: true } })
    emit({ done: state.done + 1 })
    if (batch.length >= 25) { await db.trips.bulkUpdate(batch); batch = []; onBatch?.() }
  }
  if (batch.length) await db.trips.bulkUpdate(batch)
  emit({ running: false })
  onBatch?.()
}

export interface ProfilePoint { km: number; ele: number; lng: number; lat: number }

/** Hoogteprofiel langs een lijn: elke ±50-200 m een punt (afhankelijk van de lengte), max. ±800 punten. */
export async function profileForLine(coords: [number, number][], tile = loadTile): Promise<ProfilePoint[]> {
  let len = 0
  for (let i = 1; i < coords.length; i++) len += haversineM(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
  const pts = samplePoints(coords, Math.max(50, len / 800))
  const out: ProfilePoint[] = []
  let km = 0
  for (let i = 0; i < pts.length; i++) {
    if (i) km += haversineM(pts[i - 1][1], pts[i - 1][0], pts[i][1], pts[i][0]) / 1000
    const ele = await elevationAt(pts[i][0], pts[i][1], tile)
    if (ele !== undefined) out.push({ km, ele, lng: pts[i][0], lat: pts[i][1] })
  }
  return out
}

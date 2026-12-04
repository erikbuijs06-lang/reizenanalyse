import type { Mode, Photo, Trip, Visit } from '../types'
import { unflatten } from '../lib/geo'

/** Een plek waar je bent geweest, met wanneer en hoe. `mode` is undefined voor een bezoek (verblijf). */
export interface SeenPoint { lng: number; lat: number; t: number; mode?: Mode }

/** Punten langs een lijn, ongeveer elke `step` graden, zodat we niets "overslaan" tussen twee GPS-punten. */
function densify(coords: [number, number][], step: number, emit: (lng: number, lat: number) => void) {
  for (let i = 0; i < coords.length; i++) {
    const [x, y] = coords[i]
    emit(x, y)
    if (i + 1 < coords.length) {
      const [nx, ny] = coords[i + 1]
      const n = Math.floor(Math.hypot(nx - x, (ny - y) * 1.6) / step)
      for (let k = 1; k <= n && n < 5000; k++) emit(x + ((nx - x) * k) / (n + 1), y + ((ny - y) * k) / (n + 1))
    }
  }
}

/**
 * Verzamelt alle plekken waar je bent geweest:
 *  - echte routes (Strava, Google-tussenpunten): langs de hele lijn
 *  - vluchten en ritten met alleen begin/eind: alleen die twee punten (je vloog er niet "doorheen")
 *  - bezoeken en foto's: de plek zelf
 * Dubbele punten (op ~200 m) worden samengevoegd; de vroegste datum per vervoersmiddel blijft.
 */
export function collectPoints(trips: Trip[], routes: Map<string, number[]>, visits: Visit[], photos: Photo[] = []): SeenPoint[] {
  const seen = new Map<string, SeenPoint>()
  const add = (lng: number, lat: number, t: number, mode?: Mode) => {
    const k = `${Math.round(lng * 500)},${Math.round(lat * 500)},${mode ?? 'v'}`
    const cur = seen.get(k)
    if (!cur || t < cur.t) seen.set(k, { lng, lat, t, mode })
  }
  for (const t of trips) {
    if (t.virtual) continue
    const flat = routes.get(t.id)
    if (flat && t.mode !== 'flight') {
      densify(unflatten(flat), 0.002, (x, y) => add(x, y, t.start, t.mode))
    } else {
      // Vlucht of rit zonder route: alleen vertrek en aankomst tellen.
      const end = t.start + t.elapsedS * 1000
      const n = flat?.length ?? 0
      const sLng = t.startLng ?? (n >= 2 ? flat![0] : undefined), sLat = t.startLat ?? (n >= 2 ? flat![1] : undefined)
      const eLng = t.endLng ?? (n >= 2 ? flat![n - 2] : undefined), eLat = t.endLat ?? (n >= 2 ? flat![n - 1] : undefined)
      if (sLng != null && sLat != null) add(sLng, sLat, t.start, t.mode)
      if (eLng != null && eLat != null) add(eLng, eLat, end, t.mode)
    }
  }
  for (const v of visits) add(v.lng, v.lat, v.start)
  for (const p of photos) if (p.takenAt > 0) add(p.lng, p.lat, p.takenAt)
  return [...seen.values()]
}

// ---- Tegels (zoals "Squadrats"/"VeloViewer"): de wereld als raster van kaarttegels op zoom 14 ----

export const TILE_ZOOM = 14

export function lngLatToTile(lng: number, lat: number, z = TILE_ZOOM): [number, number] {
  const n = 2 ** z
  const x = Math.floor(((lng + 180) / 360) * n)
  const r = (lat * Math.PI) / 180
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)
  return [x, y]
}

export function tileToLngLat(x: number, y: number, z = TILE_ZOOM): [number, number] {
  const n = 2 ** z
  const lng = (x / n) * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI
  return [lng, lat]
}

export const HUMAN_POWERED_MODES: Mode[] = ['cycling', 'walking', 'running']

export interface TileStats {
  tiles: Map<string, number> // "x,y" → eerste keer (ms)
  maxSquare: { size: number; x: number; y: number } // linkerbovenhoek
}

/** Tegels die je op eigen kracht (fietsen, lopen, hardlopen) hebt aangeraakt, plus je grootste volle vierkant. */
export function computeTiles(trips: Trip[], routes: Map<string, number[]>): TileStats {
  const tiles = new Map<string, number>()
  for (const t of trips) {
    if (t.virtual || !HUMAN_POWERED_MODES.includes(t.mode)) continue
    const flat = routes.get(t.id)
    if (!flat) continue
    densify(unflatten(flat), 0.001, (lng, lat) => {
      const [x, y] = lngLatToTile(lng, lat)
      const k = `${x},${y}`
      const cur = tiles.get(k)
      if (cur === undefined || t.start < cur) tiles.set(k, t.start)
    })
  }
  return { tiles, maxSquare: maxSquare(tiles) }
}

/** Grootste k×k-blok van aaneengesloten tegels (klassiek dynamisch-programmeren-trucje). */
export function maxSquare(tiles: Map<string, unknown>): { size: number; x: number; y: number } {
  const coords = [...tiles.keys()].map((k) => k.split(',').map(Number) as [number, number])
  coords.sort((a, b) => a[1] - b[1] || a[0] - b[0])
  const dp = new Map<string, number>()
  let best = { size: 0, x: 0, y: 0 }
  for (const [x, y] of coords) {
    const v = 1 + Math.min(dp.get(`${x - 1},${y}`) ?? 0, dp.get(`${x},${y - 1}`) ?? 0, dp.get(`${x - 1},${y - 1}`) ?? 0)
    dp.set(`${x},${y}`, v)
    if (v > best.size) best = { size: v, x: x - v + 1, y: y - v + 1 }
  }
  return best
}

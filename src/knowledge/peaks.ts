import { haversineM } from '../lib/geo'

/**
 * Beklommen toppen (zoals Komoot): bergtoppen uit OpenStreetMap (natural=peak, met naam) in de gebieden waar je
 * wandelde, rende of fietste. Een top telt als beklommen als een van je tochten er binnen ±60 m langs kwam.
 * De toppen worden per vak van 0,25 graad opgehaald en in je browser bewaard.
 */

export interface Peak { id: number; name: string; ele?: number; lat: number; lng: number }
export interface PeakTile { key: string; fetchedAt: number; peaks: Peak[] }
export interface Summit extends Peak { first: number; count: number; modes: string[] }

export const TILE = 0.25
export const tileKey = (lng: number, lat: number) => `${Math.floor(lng / TILE)},${Math.floor(lat / TILE)}`
export const PEAKS_CONSENT_KEY = 'mijn-reizen:toppen-toestemming'
const NEAR_M = 60

/** Vakken waar je tochten op eigen kracht doorheen gingen. */
export function tilesFor(tracks: { c: number[] }[]): Set<string> {
  const out = new Set<string>()
  for (const { c } of tracks) for (let i = 0; i + 1 < c.length; i += 2) out.add(tileKey(c[i], c[i + 1]))
  return out
}

/** Welke toppen je tochten aandeden. */
export function findSummits(tracks: { c: number[]; t: number; mode: string }[], peaks: Peak[]): Summit[] {
  const cell = 0.004
  const grid = new Map<string, Peak[]>()
  for (const p of peaks) {
    const k = `${Math.floor(p.lng / cell)},${Math.floor(p.lat / cell)}`
    const l = grid.get(k); if (l) l.push(p); else grid.set(k, [p])
  }
  const hits = new Map<number, Summit>()
  const seenInTrack = new Set<number>()
  for (const { c, t, mode } of tracks) {
    seenInTrack.clear()
    for (let i = 0; i + 3 < c.length; i += 2) {
      const [x0, y0, x1, y1] = [c[i], c[i + 1], c[i + 2], c[i + 3]]
      const n = Math.min(500, Math.max(1, Math.ceil(haversineM(y0, x0, y1, x1) / 25)))
      for (let k = 0; k <= n; k++) {
        const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n
        const gx = Math.floor(x / cell), gy = Math.floor(y / cell)
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          for (const p of grid.get(`${gx + dx},${gy + dy}`) ?? []) {
            if (seenInTrack.has(p.id) || haversineM(y, x, p.lat, p.lng) > NEAR_M) continue
            seenInTrack.add(p.id)
            const s = hits.get(p.id)
            if (s) { s.count++; s.first = Math.min(s.first, t); if (!s.modes.includes(mode)) s.modes.push(mode) }
            else hits.set(p.id, { ...p, first: t, count: 1, modes: [mode] })
          }
        }
      }
    }
  }
  return [...hits.values()].sort((a, b) => (b.ele ?? 0) - (a.ele ?? 0))
}

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']

/** Toppen ophalen voor een aantal vakken in één verzoek. */
export async function fetchPeakTiles(keys: string[]): Promise<PeakTile[]> {
  const boxes = keys.map((k) => { const [x, y] = k.split(',').map(Number); return [y * TILE, x * TILE, (y + 1) * TILE, (x + 1) * TILE] })
  const q = `[out:json][timeout:120];(${boxes.map((b) => `node["natural"="peak"]["name"](${b.join(',')});`).join('')});out qt;`
  let last = ''
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }) })
      const text = await res.text()
      if (!res.ok || !text.trimStart().startsWith('{')) { last = `${res.status}`; continue }
      const json = JSON.parse(text) as { elements: { id: number; lat: number; lon: number; tags?: Record<string, string> }[] }
      const byTile = new Map<string, Peak[]>(keys.map((k) => [k, []]))
      for (const e of json.elements) {
        const ele = parseFloat((e.tags?.ele ?? '').replace(',', '.'))
        const p: Peak = { id: e.id, name: e.tags?.['name:nl'] ?? e.tags?.name ?? '', ele: isFinite(ele) ? Math.round(ele) : undefined, lat: e.lat, lng: e.lon }
        byTile.get(tileKey(p.lng, p.lat))?.push(p)
      }
      return [...byTile].map(([key, peaks]) => ({ key, fetchedAt: Date.now(), peaks }))
    } catch (e) { last = e instanceof Error ? e.message : String(e) }
  }
  throw new Error(`De OpenStreetMap-servers doen het nu niet (${last}). Probeer het later opnieuw.`)
}

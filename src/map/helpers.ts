import type { Feature, Polygon } from 'geojson'
import type { Photo } from '../types'
import { lngLatToTile, tileToLngLat } from '../achievements/points'

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export const PLACE_TYPES: Record<string, string> = {
  HOME: '🏠 Thuis', INFERRED_HOME: '🏠 Thuis', 'INFERRED HOME': '🏠 Thuis',
  WORK: '💼 Werk', INFERRED_WORK: '💼 Werk', 'INFERRED WORK': '💼 Werk',
}

/** Foto's die tussen twee tijdstippen zijn genomen (de lijst is gesorteerd op tijd). */
export function photosDuring(photos: Photo[], from: number, to: number): Photo[] {
  let lo = 0, hi = photos.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (photos[mid].takenAt < from) lo = mid + 1; else hi = mid }
  const out: Photo[] = []
  for (let i = lo; i < photos.length && photos[i].takenAt <= to; i++) out.push(photos[i])
  return out
}

export function photoStrip(photos: Photo[], max = 6): string {
  if (!photos.length) return ''
  const items = photos.slice(0, max).map((p) =>
    `<a class="thumb" ${p.url ? `href="${esc(p.url)}" target="_blank" rel="noreferrer"` : ''} title="${esc(p.name)}"><img data-thumb="${esc(p.id)}" alt="" /></a>`).join('')
  return `<div class="thumb-row">${items}${photos.length > max ? `<span class="muted small">+${photos.length - max}</span>` : ''}</div>`
}

/**
 * Kraskaart: één grote "mist"-vlak over de hele wereld, met gaten waar je bent geweest.
 * De plekken worden afgerond op kaarttegels (zoom 13, ±3 km in NL) en per rij samengevoegd tot stroken,
 * zodat er niet duizenden losse gaatjes nodig zijn.
 */
export function fogPolygon(points: { lng: number; lat: number }[], zoom = 13): Feature<Polygon> {
  const rows = new Map<number, Set<number>>()
  for (const p of points) {
    if (Math.abs(p.lat) > 84) continue
    const [x, y] = lngLatToTile(p.lng, p.lat, zoom)
    if (!rows.has(y)) rows.set(y, new Set())
    rows.get(y)!.add(x)
  }
  const holes: [number, number][][] = []
  for (const [y, xs] of rows) {
    const sorted = [...xs].sort((a, b) => a - b)
    let start = sorted[0], prev = sorted[0]
    for (let i = 1; i <= sorted.length; i++) {
      const x = sorted[i]
      if (x === prev + 1) { prev = x; continue }
      // strook van tegel `start` t/m `prev` op rij `y`
      const [w, n] = tileToLngLat(start, y, zoom), [e, s] = tileToLngLat(prev + 1, y + 1, zoom)
      holes.push([[w, n], [w, s], [e, s], [e, n], [w, n]]) // tegen de klok in t.o.v. de buitenrand
      start = prev = x
    }
  }
  const outer: [number, number][] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [outer, ...holes] } }
}

/** Kleur per jaar: oud → nieuw, licht → donker (op een donkere kaart andersom), uit één blauwe reeks. */
export function yearColorExpression(minYear: number, maxYear: number, darkBase: boolean): unknown {
  const ramp = darkBase
    ? ['#1b64be', '#257de0', '#338ced', '#519ced', '#84b9f3', '#b6d5f8', '#e6f1fe']
    : ['#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0f4a96', '#0e3d7e']
  if (maxYear <= minYear) return ramp[ramp.length - 1]
  const stops: unknown[] = []
  ramp.forEach((c, i) => stops.push(minYear + ((maxYear - minYear) * i) / (ramp.length - 1), c))
  return ['interpolate', ['linear'], ['get', 'year'], ...stops]
}

export const YEAR_RAMP_CSS = (darkBase: boolean) =>
  darkBase ? 'linear-gradient(90deg, #1b64be, #338ced, #84b9f3, #e6f1fe)' : 'linear-gradient(90deg, #9dc8f7, #338ced, #1757ac, #0e3d7e)'

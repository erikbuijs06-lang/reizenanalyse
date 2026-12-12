import type { MapsItem, Wish } from '../types'

/** Was je er al? De eerste keer dat je binnen ±1 km kwam (na of vóór het toevoegen maakt niet uit). */
export function visitedAt(w: { lat: number; lng: number }, points: { lat: number; lng: number; t: number }[], index?: Map<string, { lat: number; lng: number; t: number }[]>): number | undefined {
  const idx = index ?? indexPoints(points)
  const gx = Math.floor(w.lng / 0.02), gy = Math.floor(w.lat / 0.02)
  let best: number | undefined
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    for (const p of idx.get(`${gx + dx},${gy + dy}`) ?? []) {
      const d = Math.hypot((p.lng - w.lng) * 111 * Math.cos((w.lat * Math.PI) / 180), (p.lat - w.lat) * 111)
      if (d <= 1 && (best === undefined || p.t < best)) best = p.t
    }
  }
  return best
}

export function indexPoints(points: { lat: number; lng: number; t: number }[]) {
  const m = new Map<string, { lat: number; lng: number; t: number }[]>()
  for (const p of points) { const k = `${Math.floor(p.lng / 0.02)},${Math.floor(p.lat / 0.02)}`; (m.get(k) ?? m.set(k, []).get(k)!).push(p) }
  return m
}

/**
 * Suggesties uit je Google Maps-geschiedenis: plekken die je opzocht of bekeek (met een precieze plek),
 * waar je nog nooit binnen ±2 km kwam. De vaakst opgezochte eerst.
 */
export function suggestions(items: MapsItem[], points: { lat: number; lng: number; t: number }[], wishes: Wish[], max = 12) {
  const idx = indexPoints(points)
  const byName = new Map<string, { name: string; lat: number; lng: number; count: number; last: number }>()
  for (const it of items) {
    if ((it.kind !== 'search' && it.kind !== 'place' && it.kind !== 'route') || it.lat == null || it.lng == null || !it.exact) continue
    const key = it.text.trim().toLowerCase()
    const cur = byName.get(key)
    if (cur) { cur.count++; cur.last = Math.max(cur.last, it.time) }
    else byName.set(key, { name: it.text.trim(), lat: it.lat, lng: it.lng, count: 1, last: it.time })
  }
  const near2 = (a: { lat: number; lng: number }) => {
    const gx = Math.floor(a.lng / 0.02), gy = Math.floor(a.lat / 0.02)
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++)
      for (const p of idx.get(`${gx + dx},${gy + dy}`) ?? []) if (Math.hypot((p.lng - a.lng) * 70, (p.lat - a.lat) * 111) <= 2) return true
    return false
  }
  const have = new Set(wishes.map((w) => w.name.toLowerCase()))
  return [...byName.values()].filter((s) => !have.has(s.name.toLowerCase()) && !near2(s))
    .sort((a, b) => b.count - a.count || b.last - a.last).slice(0, max)
}

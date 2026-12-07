import type { MapsItem, Trip, Visit } from './types'
import { haversineM } from './lib/geo'

/** Rekenwerk voor het tabblad 🔎 Maps (je Google Maps-geschiedenis). */

export const KIND_LABELS: Record<MapsItem['kind'], string> = {
  search: 'Zoekopdrachten', route: 'Routes opgevraagd', place: 'Plekken bekeken', area: 'Gebieden bekeken',
  use: 'Maps geopend', explore: 'Verkend', mymaps: 'My Maps', report: 'Meldingen', label: 'Gelabeld', other: 'Overig',
}

/** Meest voorkomende teksten (zoektermen, bestemmingen, plekken), hoofdletterongevoelig. */
export function topTexts(items: MapsItem[], n = 15): { text: string; count: number; last: number; address?: string }[] {
  const m = new Map<string, { forms: Map<string, number>; count: number; last: number; address?: string }>()
  for (const i of items) {
    const key = i.text.trim().toLowerCase()
    if (!key) continue
    const e: { forms: Map<string, number>; count: number; last: number; address?: string } = m.get(key) ?? { forms: new Map(), count: 0, last: 0 }
    e.count++
    e.forms.set(i.text.trim(), (e.forms.get(i.text.trim()) ?? 0) + 1)
    e.last = Math.max(e.last, i.time)
    e.address ??= i.address
    m.set(key, e)
  }
  return [...m.values()]
    .map((e) => ({ text: [...e.forms].sort((a, b) => b[1] - a[1])[0][0], count: e.count, last: e.last, address: e.address }))
    .sort((a, b) => b.count - a.count || b.last - a.last)
    .slice(0, n)
}

/** Per maand tellen, per soort. */
export function perMonth(items: MapsItem[], kinds: MapsItem['kind'][]) {
  const timed = items.filter((i) => i.time > 0 && kinds.includes(i.kind))
  if (!timed.length) return { months: [] as string[], series: new Map<MapsItem['kind'], number[]>() }
  const key = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
  const first = new Date(Math.min(...timed.map((i) => i.time))), last = new Date(Math.max(...timed.map((i) => i.time)))
  const months: string[] = []
  for (const d = new Date(first.getFullYear(), first.getMonth(), 1); d <= last; d.setMonth(d.getMonth() + 1)) months.push(key(d.getTime()))
  const idx = new Map(months.map((m, i) => [m, i]))
  const series = new Map(kinds.map((k) => [k, new Array(months.length).fill(0) as number[]]))
  for (const i of timed) series.get(i.kind)![idx.get(key(i.time))!]++
  return { months, series }
}

/**
 * Gepland en gedaan: van opgevraagde routes met een precieze bestemming, ben je daar binnen 7 dagen
 * daarna ook echt geweest? (Een bezoek, of het begin/eind van een rit, binnen 400 m.)
 */
export function plannedVsDone(routes: MapsItem[], trips: Trip[], visits: Visit[]) {
  const spots: { lat: number; lng: number; t: number }[] = []
  for (const v of visits) spots.push({ lat: v.lat, lng: v.lng, t: v.start })
  for (const t of trips) {
    if (t.endLat != null && t.endLng != null) spots.push({ lat: t.endLat, lng: t.endLng, t: t.start + t.elapsedS * 1000 })
    if (t.startLat != null && t.startLng != null) spots.push({ lat: t.startLat, lng: t.startLng, t: t.start })
  }
  spots.sort((a, b) => a.t - b.t)
  if (!spots.length) return { checked: 0, done: 0, notDone: [] as MapsItem[] }
  const firstSpot = spots[0].t
  const after = (t: number) => { let lo = 0, hi = spots.length; while (lo < hi) { const m = (lo + hi) >> 1; if (spots[m].t < t) lo = m + 1; else hi = m } return lo }
  const candidates = routes.filter((r) => r.kind === 'route' && r.exact && r.lat != null && r.time >= firstSpot - 7 * 86400000) // niet vóórdat je locatiegegevens beginnen
  let done = 0
  const notDone: MapsItem[] = []
  for (const r of candidates) {
    const end = r.time + 7 * 86400000
    let hit = false
    for (let i = after(r.time - 3600000); i < spots.length && spots[i].t <= end; i++) {
      if (haversineM(r.lat!, r.lng!, spots[i].lat, spots[i].lng) < 400) { hit = true; break }
    }
    if (hit) done++
    else notDone.push(r)
  }
  return { checked: candidates.length, done, notDone: notDone.sort((a, b) => b.time - a.time) }
}

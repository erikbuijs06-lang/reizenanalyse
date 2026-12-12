import type { Mode, Trip } from './types'
import { CO2_KG_PER_KM, HUMAN_POWERED, MODE_ORDER } from './modes'

export interface Filters {
  /** null = alle jaren */
  year: number | null
  modes: Set<Mode>
  includeVirtual: boolean
}

/** Bronnen met nauwkeurige gegevens (GPS of exacte stations): die winnen van Google Tijdlijn als ze tegelijk plaatsvonden. */
// Bronnen die nauwkeuriger zijn dan Google Tijdlijn (ook wat je zelf intekent of aanvinkt)
const PRECISE_SOURCES = new Set<Trip['source']>(['strava', 'komoot', 'gpx', 'ns', 'manual', 'maps'])

/**
 * Verwijdert Google-segmenten die voor minstens de helft overlappen met een Strava-/Komoot-activiteit of NS-reis.
 * Zo telt een fietsrit die in beide staat maar één keer mee.
 */
/** Maakt een "overlapt dit met een van deze activiteiten?"-functie (minstens de helft van de kortste). */
function overlapChecker(intervals: (readonly [number, number])[]) {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0])
  const maxEnd: number[] = []
  sorted.forEach(([, e], i) => (maxEnd[i] = Math.max(e, i ? maxEnd[i - 1] : 0)))
  return (start: number, end: number) => {
    let lo = 0, hi = sorted.length - 1, idx = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (sorted[mid][0] < end) { idx = mid; lo = mid + 1 } else hi = mid - 1
    }
    for (let i = idx; i >= 0 && maxEnd[i] > start; i--) {
      const [ps, pe] = sorted[i]
      const overlap = Math.min(end, pe) - Math.max(start, ps)
      const shorter = Math.min(end - start, pe - ps)
      if (shorter > 0 && overlap >= shorter * 0.5) return true
    }
    return false
  }
}

const span = (t: Trip) => [t.start, t.start + Math.max(t.elapsedS, t.durationS, 60) * 1000] as const

/**
 * Dubbele activiteiten weglaten:
 *  - Google-segmenten die overlappen met een nauwkeurige bron (Strava, Komoot, GPX-bestand, NS);
 *  - Komoot-/GPX-tochten die ook in Strava staan (Strava heeft meestal meer gegevens, bijv. hartslag).
 */
export function dedupe(trips: Trip[]): { trips: Trip[]; removed: number } {
  const precise = trips.filter((t) => PRECISE_SOURCES.has(t.source) && !t.virtual && !t.ov?.missedCheckout)
  if (precise.length === 0) return { trips, removed: 0 }
  const overlapsPrecise = overlapChecker(precise.map(span))
  const overlapsStrava = overlapChecker(trips.filter((t) => t.source === 'strava' && !t.virtual).map(span))
  const kept = trips.filter((t) => {
    if (t.source === 'google') return !overlapsPrecise(...span(t))
    if (t.source === 'komoot' || t.source === 'gpx') return !overlapsStrava(...span(t))
    return true
  })
  return { trips: kept, removed: trips.length - kept.length }
}

export function applyFilters(trips: Trip[], f: Filters): Trip[] {
  return trips.filter(
    (t) =>
      f.modes.has(t.mode) &&
      (f.includeVirtual || !t.virtual) &&
      (f.year === null || new Date(t.start).getFullYear() === f.year),
  )
}

export function yearsIn(trips: Trip[]): number[] {
  return [...new Set(trips.map((t) => new Date(t.start).getFullYear()))].sort((a, b) => b - a)
}

const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export interface Totals {
  count: number
  distanceKm: number
  hours: number
  elevationM: number
  activeDays: number
  co2SavedKg: number
  co2EmittedKg: number
}

export function totals(trips: Trip[]): Totals {
  const days = new Set<string>()
  let d = 0, s = 0, e = 0, saved = 0, emitted = 0
  for (const t of trips) {
    const km = t.distanceM / 1000
    d += km
    s += t.durationS
    e += t.elevationGainM ?? 0
    days.add(dayKey(t.start))
    if (HUMAN_POWERED.includes(t.mode) && !t.virtual) saved += km * CO2_KG_PER_KM.car
    emitted += km * CO2_KG_PER_KM[t.mode]
  }
  return {
    count: trips.length,
    distanceKm: d,
    hours: s / 3600,
    elevationM: e,
    activeDays: days.size,
    co2SavedKg: saved,
    co2EmittedKg: emitted,
  }
}

export interface ModeTotal { mode: Mode; distanceKm: number; hours: number; count: number }

export function byMode(trips: Trip[]): ModeTotal[] {
  const m = new Map<Mode, ModeTotal>()
  for (const t of trips) {
    const cur = m.get(t.mode) ?? { mode: t.mode, distanceKm: 0, hours: 0, count: 0 }
    cur.distanceKm += t.distanceM / 1000
    cur.hours += t.durationS / 3600
    cur.count++
    m.set(t.mode, cur)
  }
  return MODE_ORDER.filter((k) => m.has(k)).map((k) => m.get(k)!)
}

/** Kilometers per periode, uitgesplitst per vervoersmiddel. Lege periodes worden opgevuld. */
export function byPeriod(trips: Trip[], unit: 'month' | 'year') {
  if (trips.length === 0) return { periods: [] as string[], series: new Map<Mode, number[]>() }
  const key = (ms: number) => {
    const d = new Date(ms)
    return unit === 'year' ? `${d.getFullYear()}` : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  }
  const startMs = Math.min(...trips.map((t) => t.start))
  const endMs = Math.max(...trips.map((t) => t.start))
  const periods: string[] = []
  const c = new Date(startMs)
  c.setDate(1)
  if (unit === 'year') c.setMonth(0)
  const end = new Date(endMs)
  while (c <= end || key(c.getTime()) === key(endMs)) {
    periods.push(key(c.getTime()))
    if (unit === 'year') c.setFullYear(c.getFullYear() + 1)
    else c.setMonth(c.getMonth() + 1)
    if (periods.length > 2000) break
  }
  const idx = new Map(periods.map((p, i) => [p, i]))
  const series = new Map<Mode, number[]>()
  for (const t of trips) {
    if (!series.has(t.mode)) series.set(t.mode, new Array(periods.length).fill(0))
    series.get(t.mode)![idx.get(key(t.start))!] += t.distanceM / 1000
  }
  // Vaste volgorde, zodat legenda en stapeling altijd hetzelfde zijn.
  const ordered = new Map(MODE_ORDER.filter((m) => series.has(m)).map((m) => [m, series.get(m)!]))
  return { periods, series: ordered }
}

/** Aantal activiteiten per weekdag (0 = maandag) en startuur, in lokale tijd. */
export function weekdayHour(trips: Trip[]): number[][] {
  const grid = Array.from({ length: 7 }, () => new Array(24).fill(0))
  for (const t of trips) {
    const d = new Date(t.start)
    grid[(d.getDay() + 6) % 7][d.getHours()]++
  }
  return grid
}

/** Cumulatieve km per dag van het jaar, per jaar – om jaren met elkaar te vergelijken. */
export function cumulativeByYear(trips: Trip[]): Map<number, number[]> {
  const out = new Map<number, number[]>()
  for (const t of trips) {
    const d = new Date(t.start)
    const y = d.getFullYear()
    const doy = Math.floor((Date.UTC(y, d.getMonth(), d.getDate()) - Date.UTC(y, 0, 1)) / 86400000)
    if (!out.has(y)) out.set(y, new Array(366).fill(0))
    out.get(y)![doy] += t.distanceM / 1000
  }
  const now = new Date()
  for (const [y, arr] of out) {
    let sum = 0
    const lastDay = y === now.getFullYear()
      ? Math.floor((Date.UTC(y, now.getMonth(), now.getDate()) - Date.UTC(y, 0, 1)) / 86400000)
      : 365
    for (let i = 0; i < 366; i++) {
      sum += arr[i]
      arr[i] = i <= lastDay ? sum : NaN
    }
  }
  return out
}

export interface ModeRecords {
  mode: Mode
  longest?: Trip
  longestTime?: Trip
  mostClimbing?: Trip
  fastestAvg?: Trip
}

/** Records per vervoersmiddel. Snelste gemiddelde telt alleen ritten van minstens 5 km. */
export function records(trips: Trip[]): ModeRecords[] {
  const out = new Map<Mode, ModeRecords>()
  const better = (a: Trip | undefined, b: Trip, f: (t: Trip) => number) => (!a || f(b) > f(a) ? b : a)
  const avg = (t: Trip) => (t.durationS > 0 ? t.distanceM / t.durationS : 0)
  for (const t of trips) {
    const r = out.get(t.mode) ?? { mode: t.mode }
    r.longest = better(r.longest, t, (x) => x.distanceM)
    r.longestTime = better(r.longestTime, t, (x) => x.durationS)
    if (t.elevationGainM) r.mostClimbing = better(r.mostClimbing, t, (x) => x.elevationGainM ?? 0)
    if (t.distanceM >= 5000 && t.durationS > 0) r.fastestAvg = better(r.fastestAvg, t, avg)
    out.set(t.mode, r)
  }
  return MODE_ORDER.filter((m) => out.has(m)).map((m) => out.get(m)!)
}

/** Drukste dag (meeste km) en langste reeks opeenvolgende actieve dagen. */
export function highlights(trips: Trip[]) {
  const perDay = new Map<string, number>()
  for (const t of trips) perDay.set(dayKey(t.start), (perDay.get(dayKey(t.start)) ?? 0) + t.distanceM / 1000)
  let busiest: { day: string; km: number } | undefined
  for (const [day, km] of perDay) if (!busiest || km > busiest.km) busiest = { day, km }

  const days = [...perDay.keys()].sort()
  let best = 0, run = 0, bestEnd = ''
  let prev: number | undefined
  for (const d of days) {
    const ms = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
    run = prev !== undefined && ms - prev === 86400000 ? run + 1 : 1
    if (run > best) { best = run; bestEnd = d }
    prev = ms
  }
  return { busiest, longestStreak: best, longestStreakEnd: bestEnd }
}

/** Leuke vergelijkingen voor een afstand in km. */
export function comparisons(km: number) {
  return [
    { label: 'keer rond de aarde', value: km / 40075 },
    { label: 'keer Amsterdam – Parijs', value: km / 505 },
    { label: 'keer Den Helder – Maastricht', value: km / 330 },
    { label: 'procent van de weg naar de maan', value: (km / 384400) * 100 },
  ]
}

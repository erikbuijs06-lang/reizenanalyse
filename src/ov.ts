import type { Trip } from './types'

/** Rekenwerk voor de OV-pagina (NS / OV-chipkaart). */

export const isOv = (t: Trip) => !!t.ov
export const isTrainTrip = (t: Trip) => t.mode === 'train' && !t.ov?.missedCheckout

/** Spits volgens NS: werkdagen 6:30–9:00 en 16:00–18:30 (inchecktijd). */
export function isPeak(ms: number) {
  const d = new Date(ms)
  const wd = d.getDay()
  if (wd === 0 || wd === 6) return false
  const m = d.getHours() * 60 + d.getMinutes()
  return (m >= 390 && m < 540) || (m >= 960 && m < 1110)
}

export interface RouteStat { key: string; a: string; b: string; count: number; costEur: number; avgMin: number; km: number; last: number }

/** Meest gereden trajecten, heen en terug samen (Utrecht ⇄ Amsterdam). */
export function topRoutes(trips: Trip[], n = 10): RouteStat[] {
  const m = new Map<string, RouteStat & { mins: number[] }>()
  for (const t of trips) {
    if (!t.ov?.to || t.ov.missedCheckout) continue
    const [a, b] = [t.ov.from, t.ov.to].sort((x, y) => x.localeCompare(y))
    const key = `${a}|${b}`
    const r = m.get(key) ?? { key, a, b, count: 0, costEur: 0, avgMin: 0, km: t.distanceM / 1000, last: 0, mins: [] }
    r.count++
    r.costEur += t.ov.costEur ?? 0
    if (t.durationS > 0) r.mins.push(t.durationS / 60)
    r.last = Math.max(r.last, t.start)
    m.set(key, r)
  }
  return [...m.values()]
    .map(({ mins, ...r }) => ({ ...r, avgMin: mins.length ? mins.reduce((s, x) => s + x, 0) / mins.length : 0 }))
    .sort((x, y) => y.count - x.count || y.last - x.last)
    .slice(0, n)
}

export interface StationStat { name: string; code?: string; country?: string; count: number; first: number; lat?: number; lng?: number }

/** Hoe vaak je op elk station in- of uitcheckte. */
export function stationStats(trips: Trip[]): StationStat[] {
  const m = new Map<string, StationStat>()
  const add = (name: string | undefined, code: string | undefined, country: string | undefined, t: number, lat?: number, lng?: number) => {
    if (!name) return
    const key = code ?? name
    const s = m.get(key) ?? { name, code, country, count: 0, first: t, lat, lng }
    s.count++
    s.first = Math.min(s.first, t)
    m.set(key, s)
  }
  for (const t of trips) {
    if (!t.ov) continue
    add(t.ov.from, t.ov.fromCode, t.ov.fromCountry, t.start, t.startLat, t.startLng)
    add(t.ov.to, t.ov.toCode, t.ov.toCountry, t.start, t.endLat, t.endLng)
  }
  return [...m.values()].sort((a, b) => b.count - a.count)
}

export function ovTotals(trips: Trip[]) {
  const ov = trips.filter(isOv)
  const trains = ov.filter(isTrainTrip)
  const missed = ov.filter((t) => t.ov?.missedCheckout)
  const sum = (ts: Trip[], f: (t: Trip) => number) => ts.reduce((s, t) => s + f(t), 0)
  const trainCost = sum(trains, (t) => t.ov?.costEur ?? 0)
  const trainKm = sum(trains, (t) => t.distanceM / 1000)
  const pricedTrains = trains.filter((t) => t.ov?.costEur !== undefined && t.ov.costEur > 0)
  const pricedKm = sum(pricedTrains, (t) => t.distanceM / 1000)
  const peak = trains.filter((t) => isPeak(t.start))
  const firstClass = trains.filter((t) => t.ov?.travelClass === '1')
  return {
    ovCount: ov.length,
    trainCount: trains.length,
    transitCount: ov.filter((t) => t.mode === 'transit' && !t.ov?.missedCheckout).length,
    trainKm,
    trainHours: sum(trains, (t) => t.durationS) / 3600,
    trainCostAll: trainCost,
    totalCost: sum(ov, (t) => t.ov?.costEur ?? 0),
    trainCost,
    avgTrainCost: pricedTrains.length ? sum(pricedTrains, (t) => t.ov!.costEur!) / pricedTrains.length : undefined,
    // Alleen reizen waarvoor je betaalde (met een abonnement kost een reis vaak € 0)
    costPerKm: pricedKm > 0 ? sum(pricedTrains, (t) => t.ov!.costEur!) / pricedKm : undefined,
    freeTrainCount: trains.length - pricedTrains.length,
    timedTrainCount: trains.filter((t) => t.durationS > 0).length,
    missedCount: missed.length,
    missedCost: sum(missed, (t) => t.ov?.costEur ?? 0),
    peakShare: trains.length ? peak.length / trains.length : 0,
    firstClassShare: trains.length ? firstClass.length / trains.length : 0,
    hasCosts: ov.some((t) => t.ov?.costEur !== undefined),
    allTariff: trains.length > 0 && trains.every((t) => t.ov?.tariffDistance),
  }
}

/** Opvallende reizen. */
export function ovRecords(trips: Trip[]) {
  const trains = trips.filter(isTrainTrip)
  const best = (f: (t: Trip) => number) => trains.reduce<Trip | undefined>((m, t) => (!m || f(t) > f(m) ? t : m), undefined)
  const minuteOfDay = (t: Trip) => { const d = new Date(t.start); return d.getHours() * 60 + d.getMinutes() }
  // "Laatste" check-in: na middernacht (tot 4 uur) telt als laat op de avond ervoor.
  const lateness = (t: Trip) => (minuteOfDay(t) + 1440 - 240) % 1440
  return {
    longest: best((t) => t.distanceM),
    priciest: best((t) => t.ov?.costEur ?? 0),
    slowest: best((t) => t.durationS),
    earliest: best((t) => -lateness(t)),
    latest: best(lateness),
  }
}

/** Kosten of aantallen per maand, uitgesplitst trein / bus-tram-metro. */
export function ovByMonth(trips: Trip[], metric: 'cost' | 'count') {
  const ov = trips.filter(isOv)
  if (!ov.length) return { months: [] as string[], train: [] as number[], transit: [] as number[] }
  const key = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
  const first = new Date(Math.min(...ov.map((t) => t.start))), last = new Date(Math.max(...ov.map((t) => t.start)))
  const months: string[] = []
  for (const d = new Date(first.getFullYear(), first.getMonth(), 1); d <= last; d.setMonth(d.getMonth() + 1)) months.push(key(d.getTime()))
  const idx = new Map(months.map((m, i) => [m, i]))
  const train = new Array(months.length).fill(0), transit = new Array(months.length).fill(0)
  for (const t of ov) {
    const i = idx.get(key(t.start))!
    const v = metric === 'cost' ? (t.ov?.costEur ?? 0) : (t.ov?.missedCheckout ? 0 : 1)
    if (t.mode === 'train') train[i] += v
    else transit[i] += v
  }
  return { months, train, transit }
}

/** Provinciehoofdsteden en hun station(s). */
export const CAPITAL_STATIONS: [string, string[]][] = [
  ['Groningen', ['GN']], ['Leeuwarden', ['LW']], ['Assen', ['AS']], ['Zwolle', ['ZL']], ['Lelystad', ['LLS']],
  ['Arnhem', ['AH']], ['Utrecht', ['UT']], ['Haarlem', ['HLM']], ['Den Haag', ['GVC', 'GV']], ['Middelburg', ['MDB']],
  ["'s-Hertogenbosch", ['HT']], ['Maastricht', ['MT']],
]

import type { Mode, Trip } from './types'
import type { RegionSummary } from './achievements/compute'
import type { Achievement } from './achievements/compute'
import type { Journey } from './journeys'

export interface YearReview {
  year: number
  km: number
  trips: number
  hours: number
  activeDays: number
  /** Kilometers per vervoermiddel, aflopend */
  modes: [Mode, number][]
  longest?: Trip
  bestDay?: { day: number; km: number }
  busiestMonth?: { month: number; km: number }
  earliest?: Trip
  newGemeenten: string[]
  newCountries: string[]
  badges: Achievement[]
  journeys: Journey[]
  /** Verschil met vorig jaar in procenten (km), als er een vorig jaar is */
  vsLastYear?: number
}

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']
export const monthName = (m: number) => MONTHS[m]

/** Het jaaroverzicht: alles wat je in één jaar deed, voor de "Wrapped"-slides. */
export function yearReview(all: Trip[], year: number, extra: { regions?: RegionSummary; achievements?: Achievement[]; journeys?: Journey[] } = {}): YearReview {
  const inYear = (t: number) => new Date(t).getFullYear() === year
  const trips = all.filter((t) => !t.virtual && inYear(t.start))
  const prev = all.filter((t) => !t.virtual && new Date(t.start).getFullYear() === year - 1)
  const km = trips.reduce((s, t) => s + t.distanceM / 1000, 0)
  const prevKm = prev.reduce((s, t) => s + t.distanceM / 1000, 0)
  const modes = new Map<Mode, number>()
  const days = new Map<number, number>()
  const months = new Map<number, number>()
  for (const t of trips) {
    modes.set(t.mode, (modes.get(t.mode) ?? 0) + t.distanceM / 1000)
    const d = new Date(t.start); d.setHours(0, 0, 0, 0)
    days.set(d.getTime(), (days.get(d.getTime()) ?? 0) + t.distanceM / 1000)
    months.set(d.getMonth(), (months.get(d.getMonth()) ?? 0) + t.distanceM / 1000)
  }
  const top = <K,>(m: Map<K, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]
  const bd = top(days), bm = top(months)
  // Vroegste vertrek op de klok (niet: de vroegste datum)
  const minutes = (t: Trip) => { const d = new Date(t.start); return d.getHours() * 60 + d.getMinutes() }
  const earliest = trips.filter((t) => minutes(t) >= 180).sort((a, b) => minutes(a) - minutes(b))[0]
  const r = extra.regions
  return {
    year, km, trips: trips.length,
    hours: trips.reduce((s, t) => s + t.durationS / 3600, 0),
    activeDays: days.size,
    modes: [...modes.entries()].sort((a, b) => b[1] - a[1]),
    longest: [...trips].sort((a, b) => b.distanceM - a.distanceM)[0],
    bestDay: bd && { day: bd[0], km: bd[1] },
    busiestMonth: bm && { month: bm[0], km: bm[1] },
    earliest,
    newGemeenten: r ? [...r.gemeenten.values()].filter((g) => inYear(g.first)).map((g) => g.name) : [],
    newCountries: r ? [...r.countries.values()].filter((c) => inYear(c.first)).map((c) => c.name) : [],
    badges: (extra.achievements ?? []).filter((a) => a.achieved && a.achievedAt && inYear(a.achievedAt)),
    journeys: (extra.journeys ?? []).filter((j) => inYear(j.from)),
    vsLastYear: prevKm > 0 ? ((km - prevKm) / prevKm) * 100 : undefined,
  }
}

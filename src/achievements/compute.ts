import type { Mode, Trip, Visit } from '../types'
import { MODES } from '../modes'
import type { Regions } from './regions'
import { HUMAN_POWERED_MODES, type SeenPoint, type TileStats } from './points'
import { aggregatePlaces } from '../lib/places'
import { haversineM } from '../lib/geo'
import { CAPITAL_STATIONS } from '../ov'

// ---------- Gebieden ----------

export interface RegionVisit { code: string; name: string; first: number; modes: Set<Mode> }

export interface RegionSummary {
  countries: Map<string, RegionVisit & { continent: string }>
  gemeenten: Map<string, RegionVisit & { prov: string }>
  provincies: Map<string, RegionVisit>
  /** Aantal gemeenten per provincie (totaal), om percentages te tonen. */
  gemeentenPerProv: Map<string, number>
  /** Regio's in andere Europese landen (deelstaten, provincies, kantons, …) */
  admin1: Map<string, RegionVisit & { country: string; group?: string }>
  /** Per land: totaal aantal regio's en groepen */
  admin1Totals: Map<string, { units: number; groups: number }>
  provNames: Map<string, string>
  continents: Map<string, number> // continent → eerste keer
}

function mark<T extends RegionVisit>(m: Map<string, T>, base: Omit<T, 'first' | 'modes'>, p: SeenPoint) {
  const cur = m.get(base.code)
  if (!cur) m.set(base.code, { ...base, first: p.t, modes: new Set(p.mode ? [p.mode] : []) } as T)
  else {
    if (p.t < cur.first) cur.first = p.t
    if (p.mode) cur.modes.add(p.mode)
  }
}

export function summarizeRegions(points: SeenPoint[], regions: Regions): RegionSummary {
  const countries = new Map<string, RegionVisit & { continent: string }>()
  const gemeenten = new Map<string, RegionVisit & { prov: string }>()
  const provincies = new Map<string, RegionVisit>()
  const provNames = new Map(regions.provincies.map((p) => [p.properties.code, p.properties.name]))
  const gemeentenPerProv = new Map<string, number>()
  const admin1 = new Map<string, RegionVisit & { country: string; group?: string }>()
  const admin1Totals = new Map<string, { units: number; groups: number }>()
  {
    const groups = new Map<string, Set<string>>()
    for (const f of regions.admin1.features) {
      const { country, group } = f.properties
      const t = admin1Totals.get(country) ?? { units: 0, groups: 0 }
      t.units++
      admin1Totals.set(country, t)
      if (group) groups.set(country, (groups.get(country) ?? new Set()).add(group))
    }
    for (const [c, g] of groups) admin1Totals.get(c)!.groups = g.size
  }
  for (const g of regions.gemeenten.features) gemeentenPerProv.set(g.properties.prov, (gemeentenPerProv.get(g.properties.prov) ?? 0) + 1)

  // Eerst grof kijken in welk land: in NL ook de gemeente (en daarmee de provincie).
  // De vereenvoudigde gemeentegrenzen langs de kust zijn wat krap, dus binnen NL's omhullende altijd proberen.
  for (const p of points) {
    const inNlBox = p.lng > 3.2 && p.lng < 7.3 && p.lat > 50.7 && p.lat < 53.6
    const g = inNlBox ? regions.gemeenten.lookupNear(p.lng, p.lat, 0.01) : undefined
    const c = g ? undefined : regions.countries.lookupNear(p.lng, p.lat)
    if (g) {
      const { code, name, prov } = g.properties
      mark(gemeenten, { code, name, prov }, p)
      mark(provincies, { code: prov, name: provNames.get(prov) ?? prov }, p)
      mark(countries, { code: 'NL', name: 'Nederland', continent: 'Europa' }, p)
    } else if (c) {
      const { code, name, continent } = c.properties
      mark(countries, { code, name, continent }, p)
      if (admin1Totals.has(code)) {
        const a = regions.admin1.lookupNear(p.lng, p.lat, 0.02)
        if (a && a.properties.country === code) mark(admin1, { ...a.properties }, p)
      }
    }
  }
  const continents = new Map<string, number>()
  for (const c of countries.values()) {
    if (c.continent === 'Oceanen') continue
    continents.set(c.continent, Math.min(continents.get(c.continent) ?? Infinity, c.first))
  }
  return { countries, gemeenten, provincies, gemeentenPerProv, provNames, continents, admin1, admin1Totals }
}

// ---------- Uiterste punten ----------

export interface Extremes {
  north?: SeenPoint; south?: SeenPoint; east?: SeenPoint; west?: SeenPoint
  home?: { lat: number; lng: number }
  farthest?: SeenPoint & { km: number }
}

export function extremes(points: SeenPoint[], visits: Visit[], labels: { text: string; lat?: number; lng?: number }[] = []): Extremes {
  const e: Extremes = {}
  for (const p of points) {
    if (!e.north || p.lat > e.north.lat) e.north = p
    if (!e.south || p.lat < e.south.lat) e.south = p
    if (!e.east || p.lng > e.east.lng) e.east = p
    if (!e.west || p.lng < e.west.lng) e.west = p
  }
  // Thuis: je gelabelde plaats "Thuis" (Google Maps), anders wat Google als thuis herkent, anders waar je de meeste tijd was.
  const places = aggregatePlaces(visits).sort((a, b) => b.hours - a.hours)
  const label = labels.find((l) => /^(thuis|home|huis)$/i.test(l.text.trim()) && l.lat != null)
  // Zonder label of door Google herkend thuis: alleen een plek waar je in totaal minstens twee weken was
  // (anders zou bijv. één Polarsteps-stap op vakantie "thuis" worden); daarna raadt de app thuis uit je ritten.
  const home = label ? { lat: label.lat!, lng: label.lng! } : places.find((p) => p.type && /HOME/.test(p.type)) ?? (places[0]?.hours >= 14 * 24 ? places[0] : undefined)
  if (home) {
    e.home = { lat: home.lat, lng: home.lng }
    for (const p of points) {
      const km = haversineM(home.lat, home.lng, p.lat, p.lng) / 1000
      if (!e.farthest || km > e.farthest.km) e.farthest = { ...p, km }
    }
  }
  return e
}

// ---------- Achievements ----------

export type Category = 'Gebieden' | 'Afstand' | 'Prestaties' | 'Gewoontes' | 'OV' | 'Tegels'
export const CATEGORIES: Category[] = ['Gebieden', 'Afstand', 'Prestaties', 'Gewoontes', 'OV', 'Tegels']

export interface Achievement {
  id: string
  category: Category
  icon: string
  title: string
  description: string
  achieved: boolean
  /** Wanneer behaald (ms), als dat bekend is. */
  achievedAt?: number
  /** Reeks waar dit niveau bij hoort (standaard: het id zonder het getal aan het eind) */
  series?: string
  progress: { current: number; target: number; unit?: string }
}

/** Het moment waarop de k-de waarde (gesorteerd) werd bereikt. */
const kth = (times: number[], k: number) => {
  const s = [...times].sort((a, b) => a - b)
  return s.length >= k ? s[k - 1] : undefined
}

/** Wanneer de opgetelde waarde voor het eerst `target` haalde. */
function crossedAt(trips: Trip[], value: (t: Trip) => number, target: number) {
  let sum = 0
  for (const t of trips) {
    sum += value(t)
    if (sum >= target) return { at: t.start, sum: total(trips, value) }
  }
  return { at: undefined, sum }
}
const total = (trips: Trip[], value: (t: Trip) => number) => trips.reduce((s, t) => s + value(t), 0)

const fmtKm = (n: number) => new Intl.NumberFormat('nl-NL').format(n)

export interface AchievementInput {
  trips: Trip[] // alle (ontdubbelde) verplaatsingen
  regions?: RegionSummary
  tiles?: TileStats
  /** Gebiedskennis: scores per gebied en ontdekte straten (aandeel 0-1 per gemeente) */
  knowledge?: { scores: { kind: string; code: string; score: number }[]; streets: number[] }
  /** Snelwegen en N-wegen: aandeel gereden (0-1) en aantal snelwegen dat je (bijna) helemaal reed */
  roads?: { aShare: number; nShare: number; aComplete: number; nComplete: number }
  /** Beklommen toppen: hoogte en eerste datum */
  summits?: { ele?: number; first: number }[]
}

export function computeAchievements({ trips, regions, tiles, knowledge, roads, summits }: AchievementInput): Achievement[] {
  const list: Achievement[] = []
  const sorted = trips.filter((t) => !t.virtual).sort((a, b) => a.start - b.start)
  const human = sorted.filter((t) => HUMAN_POWERED_MODES.includes(t.mode))
  const push = (a: Omit<Achievement, 'achieved'> & { achieved?: boolean }) =>
    list.push({ ...a, achieved: a.achieved ?? a.achievedAt !== undefined })

  // --- Gebieden ---
  if (regions) {
    const provTimes = [...regions.provincies.values()].map((r) => r.first)
    for (const [n, title, icon] of [[3, 'Uitstapjes', '🧭'], [6, 'Halverwege', '🗺️'], [9, 'Bijna overal', '🚩'], [12, 'Heel Nederland', '🇳🇱']] as const)
      push({ id: `prov-${n}`, category: 'Gebieden', icon, title, description: `Bezoek ${n} van de 12 provincies`,
        achievedAt: kth(provTimes, n), progress: { current: Math.min(provTimes.length, n), target: n } })

    const gemTimes = [...regions.gemeenten.values()].map((r) => r.first)
    for (const [n, title] of [[25, 'Gemeentelijk'], [50, 'Rondkijker'], [100, 'Ontdekkingsreiziger'], [200, 'Kenner van het land'], [342, 'Alle 342 gemeenten']] as const)
      push({ id: `gem-${n}`, category: 'Gebieden', icon: '🏘️', title, description: `Bezoek ${n} gemeenten`,
        achievedAt: kth(gemTimes, n), progress: { current: Math.min(gemTimes.length, n), target: n } })

    const countryTimes = [...regions.countries.values()].map((r) => r.first)
    for (const [n, title, icon] of [[2, 'Over de grens', '🛂'], [5, 'Europeaan', '🇪🇺'], [10, 'Wereldburger', '🌍'], [25, 'Globetrotter', '🌏'], [50, 'Halve wereld', '🌐']] as const)
      push({ id: `land-${n}`, category: 'Gebieden', icon, title, description: `Bezoek ${n} landen`,
        achievedAt: kth(countryTimes, n), progress: { current: Math.min(countryTimes.length, n), target: n } })

    const contTimes = [...regions.continents.values()]
    for (const [n, title] of [[2, 'Intercontinentaal'], [4, 'Vier windstreken'], [6, 'Alle bewoonde continenten']] as const)
      push({ id: `cont-${n}`, category: 'Gebieden', icon: '✈️', title, description: `Bezoek ${n} continenten`,
        achievedAt: kth(contTimes, n), progress: { current: Math.min(contTimes.length, n), target: n } })

    const wadden = ['GM0448', 'GM0096', 'GM0093', 'GM0060', 'GM0088'] // Texel … Schiermonnikoog
    const waddenTimes = wadden.flatMap((c) => (regions.gemeenten.has(c) ? [regions.gemeenten.get(c)!.first] : []))
    push({ id: 'wadden', category: 'Gebieden', icon: '🏝️', title: 'Wadloper', description: 'Bezoek alle vijf de Waddeneilanden',
      achievedAt: kth(waddenTimes, 5), progress: { current: waddenTimes.length, target: 5 } })

    const bikeProvs = [...regions.provincies.values()].filter((p) => p.modes.has('cycling'))
    push({ id: 'prov-fiets', category: 'Gebieden', icon: '🚲', title: 'Rondje Nederland', description: 'Fiets in alle 12 provincies',
      achievedAt: bikeProvs.length >= 12 ? Math.max(...bikeProvs.map((p) => p.first)) : undefined, progress: { current: bikeProvs.length, target: 12 } })

    // Regio's in het buitenland
    const a1Times = [...regions.admin1.values()].map((r) => r.first)
    for (const [n, title] of [[5, 'Regio-hopper'], [15, 'Europese regio\'s'], [40, 'Grensverlegger'], [100, 'Europa-kenner']] as const)
      push({ id: `admin1-${n}`, category: 'Gebieden', icon: '🗺️', title, description: `Bezoek ${n} regio's in het buitenland (deelstaten, provincies, kantons, …)`,
        achievedAt: kth(a1Times, n), progress: { current: Math.min(a1Times.length, n), target: n } })
    const allOf = (country: string, icon: string, title: string, what: string) => {
      const total = regions.admin1Totals.get(country)?.units ?? 0
      if (!total) return
      const times = [...regions.admin1.values()].filter((r) => r.country === country).map((r) => r.first)
      push({ id: `admin1-all-${country}`, category: 'Gebieden', icon, title, description: `Bezoek alle ${total} ${what}`,
        achievedAt: kth(times, total), progress: { current: times.length, target: total } })
    }
    allOf('BE', '🇧🇪', 'Heel België', 'Belgische provincies (incl. Brussel)')
    allOf('DE', '🇩🇪', 'Alle Bundesländer', 'Duitse deelstaten')
    allOf('CH', '🇨🇭', 'Alle kantons', 'Zwitserse kantons')
    allOf('AT', '🇦🇹', 'Heel Oostenrijk', 'Oostenrijkse deelstaten')
    allOf('LU', '🇱🇺', 'Heel Luxemburg', 'Luxemburgse districten')
    {
      const fr = [...regions.admin1.values()].filter((r) => r.country === 'FR')
      const frGroups = new Map<string, number>()
      for (const r of fr) if (r.group) frGroups.set(r.group, Math.min(frGroups.get(r.group) ?? Infinity, r.first))
      const totalGroups = regions.admin1Totals.get('FR')?.groups ?? 13
      push({ id: 'admin1-fr-regions', category: 'Gebieden', icon: '🇫🇷', title: 'Tour de France', description: `Bezoek alle ${totalGroups} Franse regio's`,
        achievedAt: kth([...frGroups.values()], totalGroups), progress: { current: frGroups.size, target: totalGroups } })
      push({ id: 'admin1-fr-25', category: 'Gebieden', icon: '🥖', title: 'Departementenjager', description: 'Bezoek 25 Franse departementen',
        achievedAt: kth(fr.map((r) => r.first), 25), progress: { current: Math.min(fr.length, 25), target: 25 } })
    }

    // Eén provincie helemaal compleet
    let bestPct = 0, bestDone: number | undefined
    for (const [prov, totalGem] of regions.gemeentenPerProv) {
      const inProv = [...regions.gemeenten.values()].filter((g) => g.prov === prov)
      bestPct = Math.max(bestPct, inProv.length / totalGem)
      if (inProv.length === totalGem) {
        const done = Math.max(...inProv.map((g) => g.first))
        bestDone = bestDone === undefined ? done : Math.min(bestDone, done)
      }
    }
    push({ id: 'prov-compleet', category: 'Gebieden', icon: '✅', title: 'Provinciekenner', description: 'Bezoek alle gemeenten van één provincie',
      achievedAt: bestDone, progress: { current: Math.round(bestPct * 100), target: 100, unit: '%' } })
  }

  // --- Afstand ---
  const distTiers: [Mode | 'all', number[], string][] = [
    ['cycling', [100, 1000, 5000, 10000, 25000], '🚲'],
    ['walking', [100, 500, 1000, 2500], '🥾'],
    ['running', [100, 500, 1000, 2500], '🏃'],
    ['train', [1000, 5000, 10000, 25000, 50000], '🚆'],
    ['flight', [10000, 40075, 100000, 250000], '✈️'],
  ]
  for (const [mode, tiers, icon] of distTiers) {
    const ts = sorted.filter((t) => t.mode === mode)
    if (!ts.length && mode !== 'cycling' && mode !== 'walking') continue
    for (const km of tiers) {
      const { at, sum } = crossedAt(ts, (t) => t.distanceM / 1000, km)
      const label = MODES[mode as Mode].label.toLowerCase()
      push({ id: `km-${mode}-${km}`, category: 'Afstand', icon,
        title: km === 40075 ? 'Rond de wereld in de lucht' : `${fmtKm(km)} km ${label}`,
        description: km === 40075 ? 'Vlieg samen de omtrek van de aarde (40.075 km)' : `In totaal ${fmtKm(km)} km ${label}`,
        achievedAt: at, progress: { current: Math.min(Math.round(sum), km), target: km, unit: 'km' } })
    }
  }
  for (const [km, title, desc, icon] of [
    [10000, 'Tienduizend', 'Leg samen 10.000 km af, met alle vervoer', '🧭'],
    [40075, 'Rond de aarde', 'Leg samen de omtrek van de aarde af (40.075 km), met alle vervoer', '🌍'],
    [100000, 'Honderdduizend', 'Leg samen 100.000 km af, met alle vervoer', '🛰️'],
    [384400, 'Naar de maan', 'Leg samen de afstand tot de maan af (384.400 km)', '🌕'],
  ] as const) {
    const { at, sum } = crossedAt(sorted, (t) => t.distanceM / 1000, km)
    push({ id: `km-all-${km}`, category: 'Afstand', icon, title, description: desc, achievedAt: at,
      progress: { current: Math.min(Math.round(sum), km), target: km, unit: 'km' } })
  }
  const humanKm = crossedAt(human, (t) => t.distanceM / 1000, 40075)
  push({ id: 'km-human-earth', category: 'Afstand', icon: '💪', title: 'Op eigen kracht rond de aarde',
    description: 'Fiets, loop en ren samen 40.075 km', achievedAt: humanKm.at,
    progress: { current: Math.min(Math.round(humanKm.sum), 40075), target: 40075, unit: 'km' } })

  // --- Prestaties (in één keer) ---
  const single = (id: string, icon: string, title: string, description: string, filter: (t: Trip) => boolean, value: (t: Trip) => number, target: number, unit: string) => {
    const ts = sorted.filter(filter)
    const hit = ts.find((t) => value(t) >= target)
    const best = ts.reduce((m, t) => Math.max(m, value(t)), 0)
    push({ id, category: 'Prestaties', icon, title, description, achievedAt: hit?.start,
      progress: { current: Math.min(Math.round(best * 10) / 10, target), target, unit } })
  }
  const km = (t: Trip) => t.distanceM / 1000
  const isRide = (t: Trip) => t.mode === 'cycling', isRun = (t: Trip) => t.mode === 'running', isWalk = (t: Trip) => t.mode === 'walking'
  single('ride-50', '🚴', 'Halve centurion', 'Fiets 50 km in één rit', isRide, km, 50, 'km')
  single('ride-100', '💯', 'Centurion', 'Fiets 100 km in één rit', isRide, km, 100, 'km')
  single('ride-160', '🇬🇧', '100 mijl', 'Fiets 160 km in één rit', isRide, km, 160, 'km')
  single('ride-200', '🔥', 'Dubbele centurion', 'Fiets 200 km in één rit', isRide, km, 200, 'km')
  single('run-5', '👟', '5 kilometer', 'Ren 5 km in één keer', isRun, km, 5, 'km')
  single('run-10', '🎽', '10 kilometer', 'Ren 10 km in één keer', isRun, km, 10, 'km')
  single('run-21', '🏅', 'Halve marathon', 'Ren 21,1 km in één keer', isRun, km, 21.1, 'km')
  single('run-42', '🏆', 'Marathon', 'Ren 42,2 km in één keer', isRun, km, 42.2, 'km')
  single('walk-15', '🚶', 'Flinke wandeling', 'Wandel 15 km in één keer', isWalk, km, 15, 'km')
  single('walk-25', '🥾', 'Lange tocht', 'Wandel 25 km in één keer', isWalk, km, 25, 'km')
  single('walk-40', '🎒', 'Dagmars', 'Wandel 40 km in één keer', isWalk, km, 40, 'km')
  single('climb-500', '⛰️', 'Heuvelop', '500 hoogtemeters in één activiteit', () => true, (t) => t.elevationGainM ?? 0, 500, 'm')
  single('climb-1000', '⛰️', 'Bergop', '1.000 hoogtemeters in één activiteit', () => true, (t) => t.elevationGainM ?? 0, 1000, 'm')
  single('climb-2000', '🏔️', 'Alpenreus', '2.000 hoogtemeters in één activiteit', () => true, (t) => t.elevationGainM ?? 0, 2000, 'm')
  for (const [m, id, title, icon] of [[2500, 'hm-2500', 'Heuvelland', '⛰️'], [8849, 'everest', 'Everest', '🏔️'], [25000, 'hm-25000', 'Alpenkenner', '🗻'], [100000, 'hm-100000', 'Hemelbestormer', '🚀']] as const) {
    const { at, sum } = crossedAt(sorted, (t) => t.elevationGainM ?? 0, m)
    push({ id, series: 'hm', category: 'Prestaties', icon, title, description: `Klim samen ${fmtKm(m)} hoogtemeters`,
      achievedAt: at, progress: { current: Math.min(Math.round(sum), m), target: m, unit: 'm' } })
  }
  {
    // Meeste km op één dag, met welk vervoer dan ook
    const perDay = new Map<string, number>()
    const hitAt = new Map<number, number>()
    const goals = [250, 500, 1000]
    for (const t of sorted) {
      const d = new Date(t.start).toDateString()
      const dayKm = (perDay.get(d) ?? 0) + km(t)
      perDay.set(d, dayKm)
      for (const g of goals) if (dayKm >= g && !hitAt.has(g)) hitAt.set(g, t.start)
    }
    const best = Math.max(0, ...perDay.values())
    for (const [g, title, icon] of [[250, 'Dagje uit', '🚗'], [500, 'Lange reisdag', '🛤️'], [1000, 'Grote reisdag', '🚀']] as const)
      push({ id: `day-${g}`, category: 'Prestaties', icon, title, description: `Leg ${fmtKm(g)} km af op één dag`,
        achievedAt: hitAt.get(g), progress: { current: Math.min(Math.round(best), g), target: g, unit: 'km' } })
  }

  // --- Gewoontes (op eigen kracht) ---
  {
    const days = [...new Set(human.map((t) => { const d = new Date(t.start); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) }))].sort((a, b) => a - b)
    const streakAt = (n: number) => {
      let run = 0, best = 0
      for (let i = 0; i < days.length; i++) {
        run = i && days[i] - days[i - 1] === 86400000 ? run + 1 : 1
        best = Math.max(best, run)
        if (run >= n) return { at: days[i], best: n }
      }
      return { at: undefined, best }
    }
    for (const [n, title] of [[7, 'Week vol'], [14, 'Twee weken'], [30, 'Maand vol'], [100, 'Onstuitbaar']] as const) {
      const r = streakAt(n)
      push({ id: `streak-${n}`, category: 'Gewoontes', icon: '📅', title, description: `${n} dagen achter elkaar fietsen, lopen of rennen`,
        achievedAt: r.at, progress: { current: r.best, target: n, unit: 'dagen' } })
    }
    const early = human.find((t) => new Date(t.start).getHours() < 6)
    push({ id: 'early', category: 'Gewoontes', icon: '🌅', title: 'Vroege vogel', description: 'Begin een activiteit vóór 6:00 uur',
      achievedAt: early?.start, progress: { current: early ? 1 : 0, target: 1 } })
    const late = human.find((t) => new Date(t.start).getHours() >= 23)
    push({ id: 'late', category: 'Gewoontes', icon: '🦉', title: 'Nachtuil', description: 'Begin een activiteit na 23:00 uur',
      achievedAt: late?.start, progress: { current: late ? 1 : 0, target: 1 } })
    // Elke maand van één kalenderjaar actief
    const monthsPerYear = new Map<number, Map<number, number>>()
    for (const t of human) {
      const d = new Date(t.start)
      const m = monthsPerYear.get(d.getFullYear()) ?? new Map<number, number>()
      if (!m.has(d.getMonth())) m.set(d.getMonth(), t.start)
      monthsPerYear.set(d.getFullYear(), m)
    }
    let allYear: number | undefined, bestMonths = 0
    for (const [, m] of [...monthsPerYear].sort((a, b) => a[0] - b[0])) {
      bestMonths = Math.max(bestMonths, m.size)
      if (m.size === 12 && allYear === undefined) allYear = Math.max(...m.values())
    }
    push({ id: 'all-months', category: 'Gewoontes', icon: '🌦️', title: 'Weer of geen weer', description: 'Elke maand van een jaar actief op eigen kracht',
      achievedAt: allYear, progress: { current: bestMonths, target: 12, unit: 'maanden' } })
    const modesUsed = new Map<Mode, number>()
    for (const t of sorted) if (t.mode !== 'other' && !modesUsed.has(t.mode)) modesUsed.set(t.mode, t.start)
    push({ id: 'all-modes', category: 'Gewoontes', icon: '🎒', title: 'Alles geprobeerd', description: 'Gebruik 6 verschillende vervoersmiddelen',
      achievedAt: kth([...modesUsed.values()], 6), progress: { current: Math.min(modesUsed.size, 6), target: 6 } })
  }

  // --- OV (alleen als er NS-/OV-chipkaartgegevens zijn) ---
  const ov = sorted.filter((t) => t.ov)
  if (ov.length) {
    const first = new Map<string, number>() // stationscode → eerste keer
    const foreign = new Map<string, number>()
    for (const t of ov) {
      for (const [code, country] of [[t.ov!.fromCode, t.ov!.fromCountry], [t.ov!.toCode, t.ov!.toCountry]] as const) {
        if (!code) continue
        if (country === 'NL') { if (!first.has(code)) first.set(code, t.start) }
        else if (!foreign.has(code)) foreign.set(code, t.start)
      }
    }
    const times = [...first.values()]
    for (const [n, title] of [[10, 'Op het perron'], [25, 'Treinliefhebber'], [50, 'Spoorzoeker'], [100, 'Stationsverzamelaar'], [200, 'Treinspotter'], [397, 'Alle 397 stations']] as const)
      push({ id: `stations-${n}`, category: 'OV', icon: '🚉', title, description: `In- of uitchecken op ${n} Nederlandse stations`,
        achievedAt: kth(times, n), progress: { current: Math.min(times.length, n), target: n } })
    const capTimes = CAPITAL_STATIONS.flatMap(([, codes]) => {
      const ts = codes.map((c) => first.get(c)).filter((x): x is number => x !== undefined)
      return ts.length ? [Math.min(...ts)] : []
    })
    push({ id: 'ov-capitals', category: 'OV', icon: '🏛️', title: 'Hoofdstedentour', description: 'Bezoek alle 12 provinciehoofdsteden met de trein',
      achievedAt: kth(capTimes, 12), progress: { current: capTimes.length, target: 12 } })
    push({ id: 'ov-foreign', category: 'OV', icon: '🛤️', title: 'Grensoverschrijdend', description: 'Reis met de trein naar een station in het buitenland',
      achievedAt: kth([...foreign.values()], 1), progress: { current: Math.min(foreign.size, 1), target: 1 } })
    const early = ov.find((t) => t.mode === 'train' && new Date(t.start).getHours() < 6)
    push({ id: 'ov-early', category: 'OV', icon: '☕', title: 'Eerste trein', description: 'Check in voor een trein vóór 6:00 uur',
      achievedAt: early?.start, progress: { current: early ? 1 : 0, target: 1 } })
    const routeCount = new Map<string, { n: number; at?: number }>()
    for (const t of ov) {
      if (!t.ov?.to || t.ov.missedCheckout) continue
      const k = [t.ov.from, t.ov.to].sort().join('|')
      const r = routeCount.get(k) ?? { n: 0 }
      r.n++
      if (r.n === 100 && r.at === undefined) r.at = t.start
      routeCount.set(k, r)
    }
    const bestRoute = Math.max(0, ...[...routeCount.values()].map((r) => r.n))
    const stamgast = [...routeCount.values()].map((r) => r.at).filter((x): x is number => x !== undefined).sort((a, b) => a - b)[0]
    push({ id: 'ov-regular', category: 'OV', icon: '🔁', title: 'Stamgast', description: 'Reis 100 keer hetzelfde traject',
      achievedAt: stamgast, progress: { current: Math.min(bestRoute, 100), target: 100 } })
    const clean = ov.filter((t) => !t.ov?.missedCheckout).length
    const missed = ov.length - clean
    push({ id: 'ov-checkout', category: 'OV', icon: '✅', title: 'Nooit vergeten', description: '100 OV-reizen zonder één keer te vergeten uit te checken',
      achieved: missed === 0 && clean >= 100, progress: { current: missed ? 0 : Math.min(clean, 100), target: 100 } })
  }

  // --- Tegels ---
  if (tiles) {
    const times = [...tiles.tiles.values()]
    for (const n of [100, 500, 1000, 2500])
      push({ id: `tiles-${n}`, category: 'Tegels', icon: '🟦', title: `${fmtKm(n)} tegels`, description: `Raak ${fmtKm(n)} kaarttegels (±1,5 km) op eigen kracht`,
        achievedAt: kth(times, n), progress: { current: Math.min(times.length, n), target: n } })
    for (const n of [5, 10, 20, 30])
      push({ id: `square-${n}`, category: 'Tegels', icon: '⬛', title: `Vierkant van ${n}×${n}`, description: `Vul een aaneengesloten blok van ${n}×${n} tegels`,
        achieved: tiles.maxSquare.size >= n, progress: { current: Math.min(tiles.maxSquare.size, n), target: n } })
  }
  // --- Gebiedskennis ---
  if (knowledge) {
    const sc = knowledge.scores
    const kenner = sc.filter((r) => r.score >= 45).length
    for (const [n, title, icon] of [[1, 'Kenner', '🎓'], [5, 'Gebiedskenner', '🗺️'], [15, 'Wandelende atlas', '📚'], [40, 'Levend naslagwerk', '🧠']] as const)
      push({ id: `kenner-${n}`, category: 'Gebieden', icon, title, description: `Word Kenner (score 45+) van ${n} ${n === 1 ? 'gebied' : 'gebieden'}`,
        achieved: kenner >= n, progress: { current: Math.min(kenner, n), target: n } })
    const local = sc.filter((r) => r.score >= 85).length
    for (const [n, title, icon] of [[1, 'Local', '🏡'], [3, 'Op meer plekken thuis', '🏘️'], [10, 'Overal thuis', '🌍']] as const)
      push({ id: `local-${n}`, category: 'Gebieden', icon, title, description: `Word Local (score 85+) van ${n} ${n === 1 ? 'gebied' : 'gebieden'}`,
        achieved: local >= n, progress: { current: Math.min(local, n), target: n } })
    const abroad = Math.max(0, ...sc.filter((r) => r.kind === 'land' && r.code !== 'NL').map((r) => r.score))
    for (const [n, title, icon] of [[25, 'Tweede land', '🧳'], [45, 'Tweede thuis', '🗝️'], [65, 'Halve inwoner', '🛂']] as const)
      push({ id: `abroad-${n}`, category: 'Gebieden', icon, title, description: `Haal een kennisscore van ${n} in een land buiten Nederland`,
        achieved: abroad >= n, progress: { current: Math.min(abroad, n), target: n } })
    const bestStreets = Math.round(Math.max(0, ...knowledge.streets) * 100)
    for (const [n, title, icon] of [[25, 'Buurtkenner', '🚶'], [50, 'Wijkwijze', '🏘️'], [75, 'Stratenkenner', '🛣️'], [90, 'Wandelende plattegrond', '🗺️']] as const)
      push({ id: `straten-${n}`, category: 'Gebieden', icon, title, description: `Zie ${n}% van de straten in een gemeente (tab Kennis)`,
        achieved: bestStreets >= n, progress: { current: Math.min(bestStreets, n), target: n, unit: '%' } })
  }
  // --- Beklommen toppen ---
  if (summits?.length) {
    const byDate = [...summits].sort((a, b) => a.first - b.first)
    for (const [n, title, icon] of [[1, 'Eerste top', '⛰️'], [10, 'Toppenjager', '🥾'], [25, 'Bergliefhebber', '🏔️'], [50, 'Toppenverzamelaar', '📒'], [100, 'Honderd toppen', '👑']] as const)
      push({ id: `toppen-${n}`, category: 'Prestaties', icon, title, description: `Beklim ${n} ${n === 1 ? 'top' : 'verschillende toppen'}`,
        achievedAt: byDate[n - 1]?.first, progress: { current: Math.min(summits.length, n), target: n } })
    const top = Math.max(0, ...summits.map((s) => s.ele ?? 0))
    for (const [m, title, icon] of [[500, 'Heuveltop', '🌄'], [1000, 'Duizender', '⛰️'], [2000, 'Hooggebergte', '🏔️'], [3000, 'Drieduizender', '🗻'], [4000, 'Vierduizender', '❄️']] as const) {
      const hit = byDate.find((s) => (s.ele ?? 0) >= m)
      push({ id: `hoogste-top-${m}`, series: 'hoogste-top', category: 'Prestaties', icon, title, description: `Sta op een top van ${fmtKm(m)} m of hoger`,
        achievedAt: hit?.first, progress: { current: Math.min(top, m), target: m, unit: 'm' } })
    }
  }
  // --- Snelwegen en N-wegen ---
  if (roads) {
    const a = Math.round(roads.aShare * 100), n = Math.round(roads.nShare * 100)
    for (const [p, title, icon] of [[5, 'Op de snelweg', '🚗'], [15, 'Snelwegrijder', '🛣️'], [30, 'Kilometervreter', '🏎️'], [50, 'Halve rijkswegenkaart', '🗺️'], [75, 'Snelwegkoning', '👑']] as const)
      push({ id: `snelweg-${p}`, category: 'Afstand', icon, title, description: `Rij ${p}% van alle Nederlandse snelwegen`,
        achieved: a >= p, progress: { current: Math.min(a, p), target: p, unit: '%' } })
    for (const [p, title, icon] of [[5, 'Binnendoor', '🛤️'], [10, 'N-wegverkenner', '🚙'], [25, 'Provinciaal', '🧭'], [50, 'N-wegkenner', '🏅']] as const)
      push({ id: `nweg-${p}`, category: 'Afstand', icon, title, description: `Rij ${p}% van alle N-wegen`,
        achieved: n >= p, progress: { current: Math.min(n, p), target: p, unit: '%' } })
    for (const [c, title, icon] of [[1, 'Van begin tot eind', '🏁'], [5, 'Vijf snelwegen af', '✋'], [15, 'Snelwegverzamelaar', '📒'], [30, 'Rijkswegexpert', '🎖️']] as const)
      push({ id: `snelweg-af-${c}`, category: 'Afstand', icon, title, description: `Rij ${c} ${c === 1 ? 'snelweg' : 'snelwegen'} (bijna) helemaal (90%+)`,
        achieved: roads.aComplete >= c, progress: { current: Math.min(roads.aComplete, c), target: c } })
  }
  return list
}

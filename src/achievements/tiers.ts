import type { Achievement, Category } from './compute'

export type Tier = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond'
const ORDER: Tier[] = ['bronze', 'silver', 'gold', 'platinum', 'diamond']

/** Reeks waar een badge bij hoort: "gem-25", "gem-50", … horen samen bij "gem". */
export const seriesOf = (id: string) => id.replace(/-\d+$/, '')
const keyOf = (a: Achievement) => a.series ?? seriesOf(a.id)

/** Naam van de reeks, zoals die op de kaart staat. Onbekend: de titel van het eerste niveau. */
const SERIES_NAMES: Record<string, string> = {
  prov: 'Provincies', gem: 'Gemeenten', land: 'Landen', cont: 'Continenten', admin1: "Regio's in het buitenland",
  'km-cycling': 'Fietsen', 'km-walking': 'Wandelen', 'km-running': 'Hardlopen', 'km-train': 'Treinreizen', 'km-flight': 'Vliegen',
  'km-all': 'Totale afstand', ride: 'Lange fietsrit', run: 'Hardloopafstand', walk: 'Lange wandeling', climb: 'Klimmen in één keer',
  hm: 'Hoogtemeters', day: 'Grote reisdag', streak: 'Reeks actieve dagen', tiles: 'Tegels', square: 'Grootste vierkant',
  'ov-stations': 'Stations', stations: 'Stations',
  toppen: 'Beklommen toppen', 'hoogste-top': 'Hoogste top',
  snelweg: 'Snelwegen gereden', nweg: 'N-wegen gereden', 'snelweg-af': 'Snelwegen helemaal gereden',
  kenner: 'Gebiedskenner', local: 'Local', abroad: 'Tweede thuis', straten: 'Straten ontdekken',
}

export const TIER_LABEL: Record<Tier, string> = { bronze: 'Brons', silver: 'Zilver', gold: 'Goud', platinum: 'Platina', diamond: 'Diamant' }

export interface Level extends Achievement { tier: Tier }

/** Eén achievement met niveaus (brons → diamant), of een unieke badge met één niveau. */
export interface SeriesAchievement {
  key: string
  name: string
  category: Category
  levels: Level[]
  /** Hoogste behaalde niveau */
  current?: Level
  /** Volgende niveau om te halen */
  next?: Level
  unique: boolean
}

const tierFor = (i: number, n: number): Tier =>
  n === 1 ? 'gold' : n <= ORDER.length ? ORDER[i] : ORDER[Math.min(ORDER.length - 1, Math.floor((i / (n - 1)) * (ORDER.length - 1)))]

/** Bundelt de losse niveaus per reeks. */
export function groupSeries(list: Achievement[]): SeriesAchievement[] {
  const groups = new Map<string, Achievement[]>()
  for (const a of list) groups.set(keyOf(a), [...(groups.get(keyOf(a)) ?? []), a])
  return [...groups].map(([key, g]) => {
    const sorted = [...g].sort((a, b) => a.progress.target - b.progress.target)
    const levels = sorted.map((a, i) => ({ ...a, tier: tierFor(i, sorted.length) }))
    const done = levels.filter((l) => l.achieved)
    return {
      key, name: levels.length === 1 ? levels[0].title : SERIES_NAMES[key] ?? levels[0].title,
      category: levels[0].category, levels, current: done[done.length - 1], next: levels.find((l) => !l.achieved), unique: levels.length === 1,
    }
  })
}

/** Medaillekleur per losse badge (voor meldingen en "laatst behaald"). */
export function tiers(list: Achievement[]): Map<string, Tier> {
  const out = new Map<string, Tier>()
  for (const s of groupSeries(list)) for (const l of s.levels) out.set(l.id, l.tier)
  return out
}

const SEEN_KEY = 'mijn-reizen:badges-gezien'

/** Welke behaalde badges je nog niet eerder zag; slaat meteen op dat je ze nu gezien hebt. */
export function takeNewlyAchieved(list: Achievement[]): Achievement[] {
  let seen: Set<string>
  try { seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]) } catch { seen = new Set() }
  const fresh = list.filter((a) => a.achieved && !seen.has(a.id))
  if (fresh.length) {
    for (const a of fresh) seen.add(a.id)
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]))
  }
  return fresh
}

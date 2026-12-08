import { haversineM } from '../lib/geo'
import type { Sample } from './score'

/**
 * Reizigersprofiel: wat voor reiziger ben je? Op basis van waar je je tijd doorbrengt.
 *  - Stad: binnen de bebouwing van een plaats met 50.000+ inwoners
 *  - Dorp: binnen de bebouwing van een kleinere plaats
 *  - Natuur: buiten alle bebouwing
 *  - Water: langs de kust of een groot meer, of op het water
 *  - Bergen: tochten met veel hoogtemeters per kilometer
 *  - Avontuur: ver van huis (meer dan 100 km)
 * Hoe groot de "bebouwing" van een plaats is, schatten we uit het aantal inwoners (open data van GeoNames).
 */

export interface GeoData {
  /** [lng*1000, lat*1000, inwoners], aflopend op inwoners */
  places: [number, number, number][]
  /** Watercellen (kust en grote meren): sleutels, zie build-geo.py */
  water: { eu: Set<number>; world: Set<number> }
}

export const AXES = ['stad', 'dorp', 'natuur', 'water', 'bergen', 'avontuur'] as const
export type Axis = (typeof AXES)[number]
export const AXIS_LABEL: Record<Axis, string> = { stad: '🏙️ Stad', dorp: '🏡 Dorp', natuur: '🌲 Natuur', water: '🌊 Water', bergen: '⛰️ Bergen', avontuur: '🧭 Avontuur' }

export interface Profile {
  /** Aandeel van je (gewogen) tijd, 0-1 */
  share: Record<Axis, number>
  /** -100 (helemaal cultuur) … +100 (helemaal natuur) */
  cultureNature: number
  persona: { emoji: string; title: string; text: string }
  hours: number
}

/** Bebouwde straal (km) van een plaats, geschat uit het aantal inwoners. */
export const builtRadiusKm = (pop: number) => 0.5 * (pop / 1000) ** 0.38

/** Snel opzoeken: plaatsen per cel van 0,25 graad. */
export class PlaceIndex {
  private grid = new Map<string, [number, number, number][]>()
  constructor(places: [number, number, number][]) {
    for (const p of places) {
      const k = `${Math.floor(p[0] / 250)},${Math.floor(p[1] / 250)}`
      const l = this.grid.get(k)
      if (l) l.push(p); else this.grid.set(k, [p])
    }
  }
  /** 'stad' | 'dorp' | 'natuur' voor een punt */
  classify(lng: number, lat: number): 'stad' | 'dorp' | 'natuur' {
    const gx = Math.floor((lng * 1000) / 250), gy = Math.floor((lat * 1000) / 250)
    let best: 'stad' | 'dorp' | 'natuur' = 'natuur'
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const [x, y, pop] of this.grid.get(`${gx + dx},${gy + dy}`) ?? []) {
        const d = haversineM(lat, lng, y / 1000, x / 1000) / 1000
        if (d <= builtRadiusKm(pop)) {
          if (pop >= 50000) return 'stad'
          best = 'dorp'
        }
      }
    }
    return best
  }
}

const waterKey = (x: number, y: number) => (x + 20000) * 100000 + (y + 20000)
export function nearWater(lng: number, lat: number, w: GeoData['water']): boolean {
  const eu = lng >= -25 && lng <= 45 && lat >= 34 && lat <= 72
  const size = eu ? 0.02 : 0.1
  const set = eu ? w.eu : w.world
  const x = Math.floor(lng / size), y = Math.floor(lat / size)
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (set.has(waterKey(x + dx, y + dy))) return true
  return false
}

/** Zet de gedeltacodeerde lijsten uit water.json om naar sets. */
export function decodeWater(raw: { eu: number[]; world: number[] }): GeoData['water'] {
  const undelta = (d: number[]) => { let acc = 0; return new Set(d.map((x) => (acc += x))) }
  return { eu: undelta(raw.eu), world: undelta(raw.world) }
}

const PERSONAS: Record<Axis, { emoji: string; title: string; text: string }> = {
  stad: { emoji: '🏙️', title: 'De Stedenjager', text: 'Je voelt je thuis tussen gebouwen, pleinen en drukte. Elke stad is een nieuw verhaal.' },
  dorp: { emoji: '🏡', title: 'De Dorpsverkenner', text: 'Je houdt van kleine kernen, kerktorens en het platteland ertussen.' },
  natuur: { emoji: '🌲', title: 'De Woudloper', text: 'Hoe verder van de bebouwing, hoe beter. Bos, hei en open veld zijn jouw terrein.' },
  water: { emoji: '🌊', title: 'De Strandjutter', text: 'Je zoekt steeds weer het water op: kust, meren en alles wat drijft.' },
  bergen: { emoji: '⛰️', title: 'De Berggeit', text: 'Hoogtemeters schrikken je niet af. Integendeel: hoe steiler, hoe mooier.' },
  avontuur: { emoji: '🧭', title: 'De Ontdekkingsreiziger', text: 'Je bent veel ver van huis. De wereld is je achtertuin.' },
}
const SECOND: Record<Axis, string> = {
  stad: 'met een zwak voor de stad', dorp: 'met een hart voor het platteland', natuur: 'die graag de natuur in trekt',
  water: 'die steeds het water opzoekt', bergen: 'met een liefde voor de bergen', avontuur: 'met reiskriebels',
}
// Hoe vaak iets "gewoon" voorkomt: zo wordt water of bergen niet alleen dominant als je er altijd bent
const NORMAL: Record<Axis, number> = { stad: 0.35, dorp: 0.35, natuur: 0.3, water: 0.12, bergen: 0.05, avontuur: 0.1 }

export function computeProfile(samples: Sample[], geo: GeoData, home?: { lat: number; lng: number }): Profile {
  const idx = new PlaceIndex(geo.places)
  const t: Record<Axis, number> = { stad: 0, dorp: 0, natuur: 0, water: 0, bergen: 0, avontuur: 0 }
  let total = 0
  const cache = new Map<string, ['stad' | 'dorp' | 'natuur', boolean]>()
  for (const s of samples) {
    // Gewogen: erdoorheen rijden of vliegen zegt weinig over wat je opzoekt
    const h = s.hours * s.w
    if (h <= 0) continue
    const ck = `${Math.round(s.lng * 300)},${Math.round(s.lat * 300)}`
    let c = cache.get(ck)
    if (!c) cache.set(ck, (c = [idx.classify(s.lng, s.lat), nearWater(s.lng, s.lat, geo.water)]))
    t[c[0]] += h
    if (c[1] || s.mode === 'water') t.water += h
    if (s.human && (s.climb ?? 0) >= 12) t.bergen += h
    if (home && haversineM(home.lat, home.lng, s.lat, s.lng) > 100_000) t.avontuur += h
    total += h
  }
  const share = Object.fromEntries(AXES.map((a) => [a, total ? t[a] / total : 0])) as Record<Axis, number>
  const culture = share.stad + 0.5 * share.dorp
  const nature = share.natuur + 0.5 * share.water + share.bergen
  const cultureNature = culture + nature ? Math.round(((nature - culture) / (nature + culture)) * 100) : 0
  // Persona: wat je het meest bovengemiddeld doet
  const ranked = [...AXES].sort((a, b) => share[b] / NORMAL[b] - share[a] / NORMAL[a])
  const p = PERSONAS[ranked[0]]
  return {
    share, cultureNature, hours: total,
    persona: { emoji: p.emoji, title: `${p.title}`, text: `${p.text} Een ${p.title.replace(/^De /, '').toLowerCase()} ${SECOND[ranked[1]]}.` },
  }
}

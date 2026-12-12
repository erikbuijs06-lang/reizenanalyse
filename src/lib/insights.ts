import type { Mode, Trip } from '../types'
import { fmt0 } from './format'

/**
 * "Wat opvalt": een paar zinnen die iets zeggen over je gewoontes, automatisch uit je ritten gehaald.
 * Alleen dingen die echt opvallen (genoeg gegevens, flink verschil), de belangrijkste eerst.
 */
export interface Insight {
  key: string
  kind: 'trend-up' | 'trend-down' | 'routine' | 'peak' | 'shift'
  text: string
  /** Hoe opvallend (voor de volgorde) */
  weight: number
}

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']
const DAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag']
const VERB: Partial<Record<Mode, string>> = { cycling: 'fietste je', walking: 'wandelde je', running: 'liep je hard', train: 'reisde je met de trein', car: 'reed je met de auto', transit: 'reisde je met bus, tram of metro' }
const OWN: Mode[] = ['cycling', 'walking', 'running']
const km = (ts: Trip[]) => ts.reduce((a, t) => a + t.distanceM, 0) / 1000
const pct = (a: number, b: number) => Math.round(((a - b) / b) * 100)

/** Dezelfde periode een jaar eerder: 1 januari tot vandaag-min-een-jaar. */
export function sameTimeLastYear(now: number) {
  const d = new Date(now)
  const y = d.getFullYear()
  return { thisFrom: new Date(y, 0, 1).getTime(), lastFrom: new Date(y - 1, 0, 1).getTime(), lastTo: new Date(y - 1, d.getMonth(), d.getDate(), 23, 59, 59).getTime() }
}

export function findInsights(all: Trip[], now = Date.now()): Insight[] {
  const trips = all.filter((t) => !t.virtual && t.start <= now)
  const out: Insight[] = []
  const { thisFrom, lastFrom, lastTo } = sameTimeLastYear(now)
  const year = new Date(now).getFullYear()
  const thisYear = trips.filter((t) => t.start >= thisFrom)
  const lastYear = trips.filter((t) => t.start >= lastFrom && t.start <= lastTo)

  // 1. Meer of minder dan vorig jaar rond deze tijd, per vervoermiddel
  if (lastYear.length >= 20) {
    for (const mode of Object.keys(VERB) as Mode[]) {
      const a = km(thisYear.filter((t) => t.mode === mode)), b = km(lastYear.filter((t) => t.mode === mode))
      if (b < 50 || a < 10) continue
      const p = pct(a, b)
      if (Math.abs(p) < 12) continue
      out.push({
        key: `trend-${mode}`, kind: p > 0 ? 'trend-up' : 'trend-down', weight: Math.min(3, Math.abs(p) / 25) + Math.abs(a - b) / 1000,
        text: `Dit jaar ${VERB[mode]} ${Math.abs(p)}% ${p > 0 ? 'meer' : 'minder'} dan vorig jaar rond deze tijd: ${fmt0(a)} km, tegen ${fmt0(b)} km.`,
      })
    }
  }

  // 2. Trein of auto: verschuiving in de laatste drie maanden
  const q = 91 * 86400000
  const share = (from: number, to: number) => {
    const ts = trips.filter((t) => t.start >= from && t.start <= to)
    const tr = km(ts.filter((t) => t.mode === 'train')), car = km(ts.filter((t) => t.mode === 'car'))
    return tr + car >= 100 ? tr / (tr + car) : undefined
  }
  const sNow = share(now - q, now), sThen = share(now - 365 * 86400000 - q, now - 365 * 86400000)
  if (sNow !== undefined && sThen !== undefined && Math.abs(sNow - sThen) >= 0.12) {
    out.push({
      key: 'shift-train', kind: 'shift', weight: Math.abs(sNow - sThen) * 6,
      text: `De afgelopen drie maanden ging ${Math.round(sNow * 100)}% van je trein- en autokilometers met de trein. Een jaar eerder was dat ${Math.round(sThen * 100)}%.`,
    })
  }

  // 3. Vaste ritten: hetzelfde begin en eind, vaak herhaald
  const recent = trips.filter((t) => t.start >= now - 365 * 86400000 && t.mode !== 'flight' && t.startLat != null && t.endLat != null)
  if (recent.length >= 30) {
    const cell = (lat: number, lng: number) => `${Math.round(lat * 100)},${Math.round(lng * 100)}`
    const groups = new Map<string, Trip[]>()
    for (const t of recent) {
      const a = cell(t.startLat!, t.startLng!), b = cell(t.endLat!, t.endLng!)
      if (a === b) continue // rondjes horen er niet bij
      const k = a < b ? `${a}|${b}` : `${b}|${a}`
      groups.set(k, [...(groups.get(k) ?? []), t])
    }
    const routine = [...groups.values()].filter((g) => g.length >= 8)
    const total = km(recent)
    const rKm = routine.reduce((a, g) => a + km(g), 0)
    if (routine.length && total > 0 && rKm / total >= 0.15) {
      const top = routine.sort((a, b) => b.length - a.length)[0]
      const names = new Map<string, number>()
      for (const t of top) if (t.name) names.set(t.name, (names.get(t.name) ?? 0) + 1)
      const name = [...names].sort((a, b) => b[1] - a[1])[0]?.[0]
      out.push({
        key: 'routine', kind: 'routine', weight: 1.5,
        text: `${Math.round((rKm / total) * 100)}% van je kilometers het afgelopen jaar waren vaste ritten die je steeds herhaalt${name ? `, het vaakst „${name}” (${top.length}×)` : ` (${routine.length} vaste trajecten)`}.`,
      })
    }
  }

  // 4. Je actiefste maand dit jaar op eigen kracht
  const own = thisYear.filter((t) => OWN.includes(t.mode))
  if (own.length >= 20) {
    const byMonth = new Array(12).fill(0) as number[]
    for (const t of own) byMonth[new Date(t.start).getMonth()] += t.distanceM / 1000
    const filled = byMonth.slice(0, new Date(now).getMonth() + 1)
    const best = filled.indexOf(Math.max(...filled))
    const avg = filled.reduce((a, b) => a + b, 0) / filled.length
    if (filled.length >= 3 && byMonth[best] > avg * 1.4) {
      out.push({ key: 'peak-month', kind: 'peak', weight: 1, text: `Je actiefste maand van ${year} op eigen kracht was ${MONTHS[best]}: ${fmt0(byMonth[best])} km fietsen, wandelen en hardlopen, ${Math.round((byMonth[best] / avg - 1) * 100)}% meer dan je gemiddelde maand.` })
    }
    // 5. Vaste sportdag
    const byDay = new Array(7).fill(0) as number[]
    const ownSport = own.filter((t) => !/werk|huis|school/i.test(t.name ?? ''))
    for (const t of ownSport) byDay[new Date(t.start).getDay()] += t.distanceM / 1000
    const sum = byDay.reduce((a, b) => a + b, 0)
    const d = byDay.indexOf(Math.max(...byDay))
    if (sum > 100 && byDay[d] / sum >= 0.26) {
      out.push({ key: 'peak-day', kind: 'peak', weight: 0.8, text: `De ${DAYS[d]} is je dag: ${Math.round((byDay[d] / sum) * 100)}% van je sportieve kilometers dit jaar maakte je op ${DAYS[d]}.` })
    }
  }
  return limitTrends(out.sort((a, b) => b.weight - a.weight)).slice(0, 5)
}

/** Niet alleen maar "meer/minder dan vorig jaar": hoogstens twee trends, de opvallendste. */
export function limitTrends(list: Insight[], max = 2) {
  let n = 0
  return list.filter((i) => !i.key.startsWith('trend-') || n++ < max)
}

/** Verschil met vorig jaar als percentage, of undefined als er niets te vergelijken is. */
export const change = (now: number, before: number) => (before > 0 ? pct(now, before) : undefined)

import type { Achievement } from './compute'

export type Tier = 'bronze' | 'silver' | 'gold' | 'platinum'

/** Reeks waar een badge bij hoort: "gem-25", "gem-50", … horen samen bij "gem". */
export const seriesOf = (id: string) => id.replace(/-\d+$/, '')

/**
 * Medaillekleur per badge. Binnen een reeks (25, 50, 100 … gemeenten) loopt het op van brons naar goud;
 * de laatste van een lange reeks is platina. Losse badges zijn zilver.
 */
export function tiers(list: Achievement[]): Map<string, Tier> {
  const groups = new Map<string, Achievement[]>()
  for (const a of list) {
    const k = seriesOf(a.id)
    groups.set(k, [...(groups.get(k) ?? []), a])
  }
  const out = new Map<string, Tier>()
  for (const g of groups.values()) {
    const sorted = [...g].sort((a, b) => a.progress.target - b.progress.target)
    const n = sorted.length
    sorted.forEach((a, i) => {
      if (n === 1) return out.set(a.id, 'silver')
      if (n >= 4 && i === n - 1) return out.set(a.id, 'platinum')
      const f = i / (n - 1)
      out.set(a.id, f < 0.34 ? 'bronze' : f < 0.67 ? 'silver' : 'gold')
    })
  }
  return out
}

export const TIER_LABEL: Record<Tier, string> = { bronze: 'Brons', silver: 'Zilver', gold: 'Goud', platinum: 'Platina' }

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

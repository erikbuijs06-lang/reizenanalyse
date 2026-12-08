import type { KnowledgeData } from './computeKnowledge'

/**
 * Vergelijkcode: je scores per land en regio plus je profiel, als korte tekst om te delen.
 * Bevat bewust geen plekken, routes of datums.
 */
export interface CompareCode {
  v: 1
  name: string
  /** profiel: emoji, titel, cultuur-natuur */
  p: { e: string; t: string; cn: number }
  /** score per gebied, bijv. { 'land:DE': 34 } */
  r: Record<string, number>
  /** namen van de gebieden */
  n2: Record<string, string>
}

const PREFIX = 'MR1.'

const toB64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))

export function encodeCompare(k: KnowledgeData, name: string): string {
  const regions = k.regions.filter((r) => r.kind === 'land' || r.kind === 'regio').slice(0, 120)
  const code: CompareCode = {
    v: 1, name: name.trim().slice(0, 30),
    p: { e: k.profile.persona.emoji, t: k.profile.persona.title, cn: k.profile.cultureNature },
    r: Object.fromEntries(regions.map((r) => [r.id, r.score])),
    n2: Object.fromEntries(regions.map((r) => [r.id, r.name])),
  }
  return PREFIX + toB64(JSON.stringify(code))
}

export function decodeCompare(text: string): CompareCode {
  const s = text.trim()
  if (!s.startsWith(PREFIX)) throw new Error('Dit is geen vergelijkcode van Mijn Reizen (die begint met MR1.)')
  let c: CompareCode
  try { c = JSON.parse(fromB64(s.slice(PREFIX.length))) } catch { throw new Error('De code is niet compleet. Kopieer hem nog een keer helemaal.') }
  if (c?.v !== 1 || typeof c.r !== 'object') throw new Error('Deze vergelijkcode wordt niet herkend.')
  return c
}

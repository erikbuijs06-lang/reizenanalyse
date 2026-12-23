import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate'
import { country, normalizeRegion } from './data'

/** Eén keer een nummerbord gezien: land, eventueel de regio, wanneer en (als je dat wilt) waar. */
export interface PlateSighting { id: string; country: string; region?: string; at: number; lat?: number; lng?: number }

export interface CountrySummary { code: string; count: number; first: number; last: number; regions: Map<string, { count: number; first: number }> }

/** Alles per land en regio op een rij. */
export function summarize(list: PlateSighting[]): Map<string, CountrySummary> {
  const out = new Map<string, CountrySummary>()
  for (const s of [...list].sort((a, b) => a.at - b.at)) {
    const c = out.get(s.country) ?? { code: s.country, count: 0, first: s.at, last: s.at, regions: new Map() }
    c.count++; c.last = s.at
    if (s.region) {
      const r = c.regions.get(s.region) ?? { count: 0, first: s.at }
      r.count++
      c.regions.set(s.region, r)
    }
    out.set(s.country, c)
  }
  return out
}

/** Nieuwe waarneming maken uit wat je intypte. */
export function makeSighting(countryCode: string, typedRegion = '', at = Date.now(), pos?: { lat: number; lng: number }): PlateSighting {
  const c = country(countryCode)
  const region = c?.regions && typedRegion ? normalizeRegion(c, typedRegion) : undefined
  return { id: `${at}-${Math.random().toString(36).slice(2, 8)}`, country: c?.code ?? countryCode, ...(region ? { region } : {}), at, ...(pos ? { lat: pos.lat, lng: pos.lng } : {}) }
}

// ---------- vergelijken met vrienden ----------
/** Wat in een vergelijkcode zit: je naam en per land de regio's die je zag (geen datums of plekken). */
export interface ShareData { name: string; countries: Record<string, string[]> }

const b64url = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0))

export function shareCode(name: string, summary: Map<string, CountrySummary>): string {
  const countries: Record<string, string[]> = {}
  for (const [code, c] of summary) countries[code] = [...c.regions.keys()].sort()
  return `NB1.${b64url(gzipSync(strToU8(JSON.stringify({ n: name, c: countries }))))}`
}

export function readShareCode(code: string): ShareData | undefined {
  const m = code.trim().match(/NB1\.([A-Za-z0-9_-]+)/)
  if (!m) return undefined
  try {
    const d = JSON.parse(strFromU8(gunzipSync(fromB64url(m[1])))) as { n?: string; c?: Record<string, string[]> }
    if (!d.c || typeof d.c !== 'object') return undefined
    return { name: String(d.n ?? 'Vriend').slice(0, 40), countries: d.c }
  } catch {
    return undefined
  }
}

export interface CompareRow { code: string; mine: number; theirs: number; onlyMine: string[]; onlyTheirs: string[]; both: number; mineHas: boolean; theirsHas: boolean }

/** Per land: hoeveel regio's jij en je vriend zagen, en welke alleen de een of de ander heeft. */
export function compare(mine: ShareData, theirs: ShareData): CompareRow[] {
  const codes = new Set([...Object.keys(mine.countries), ...Object.keys(theirs.countries)])
  return [...codes].map((code) => {
    const a = new Set(mine.countries[code] ?? []), b = new Set(theirs.countries[code] ?? [])
    return {
      code, mine: a.size, theirs: b.size, both: [...a].filter((x) => b.has(x)).length,
      onlyMine: [...a].filter((x) => !b.has(x)).sort(), onlyTheirs: [...b].filter((x) => !a.has(x)).sort(),
      mineHas: code in mine.countries, theirsHas: code in theirs.countries,
    }
  }).sort((x, y) => (y.mine + y.theirs) - (x.mine + x.theirs) || Number(y.mineHas || y.theirsHas) - Number(x.mineHas || x.theirsHas))
}

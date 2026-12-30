import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate'
import { country, normalizeRegion } from './data'

/** Eén keer een nummerbord gezien: land, eventueel de regio, wanneer en (als je dat wilt) waar. */
export interface PlateSighting { id: string; country: string; region?: string; at: number; lat?: number; lng?: number; /** Wie hem zag (bij een ronde met spelers) */ player?: string }

/** Een vakantieronde: alles wat je in die periode ziet telt apart, eventueel per speler. */
export interface PlateRound { id: string; name: string; from: number; to?: number; players: string[] }

export const inRound = (s: { at: number }, r: Pick<PlateRound, 'from' | 'to'>) => s.at >= r.from && (r.to === undefined || s.at <= r.to)
export const roundActive = (r: PlateRound, now: number) => r.from <= now && (r.to === undefined || r.to >= now)

export interface PlayerScore { player: string; points: number; sightings: number; found: string[] }

/**
 * Scorebord van een ronde: wie een land (zonder regiocodes) of een regio als eerste zag, krijgt het punt.
 * Waarnemingen zonder speler tellen als "zonder naam".
 */
export function scoreboard(list: PlateSighting[], round: PlateRound): PlayerScore[] {
  const scores = new Map<string, PlayerScore>()
  for (const p of round.players) scores.set(p, { player: p, points: 0, sightings: 0, found: [] })
  const firstSeen = new Set<string>()
  for (const s of [...list].filter((x) => inRound(x, round)).sort((a, b) => a.at - b.at)) {
    const who = s.player ?? 'Zonder naam'
    const sc = scores.get(who) ?? scores.set(who, { player: who, points: 0, sightings: 0, found: [] }).get(who)!
    sc.sightings++
    const key = s.region ? `${s.country} ${s.region}` : s.country
    if (!firstSeen.has(key)) { firstSeen.add(key); sc.points++; sc.found.push(key) }
  }
  return [...scores.values()].filter((x) => x.sightings || round.players.includes(x.player)).sort((a, b) => b.points - a.points || b.sightings - a.sightings)
}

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
export interface ShareData { name: string; countries: Record<string, string[]>; /** Periode, als de code voor een vakantieronde is */ round?: { name: string; from: number; to?: number }; /** Wanneer de stand gedeeld werd */ updatedAt?: number }

/** Een bewaarde stand van een vriend of familielid (de laatste die je kreeg). */
export interface PlateFriend { id: string; name: string; code: string; round?: ShareData['round']; updatedAt?: number; receivedAt: number }
/** Eén vriend per naam en ronde: een nieuwe link vervangt de oude stand */
export const friendId = (d: Pick<ShareData, 'name' | 'round'>) => `${d.name.trim().toLowerCase()}|${d.round?.from ?? 'alles'}`

/** Link om je stand te delen. De code staat achter #: dat deel gaat niet naar de webserver. */
export const shareLink = (code: string, base: string) => `${base.split('#')[0]}#nb=${code}`
export const codeFromLink = (s: string) => s.match(/NB1\.[A-Za-z0-9_-]+/)?.[0]

const b64url = (u: Uint8Array) => btoa(Array.from(u, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0))

// ---------- doorgeven aan een meerijder ----------
/**
 * Een "cadeau": de nummerborden zelf (land, regio, tijdstip) van een periode, voor iemand die meereed maar niets invulde.
 * Die voegt ze toe aan de eigen verzameling. Geen plekken en geen spelers.
 */
export interface GiftData { name: string; sightings: Pick<PlateSighting, 'country' | 'region' | 'at'>[] }

export function giftCode(name: string, list: PlateSighting[]): string {
  const sorted = [...list].sort((a, b) => a.at - b.at)
  const base = sorted[0]?.at ?? 0
  // Tijden in minuten na de eerste: houdt de link kort
  const s = sorted.map((x) => [x.country, x.region ?? '', Math.round((x.at - base) / 60000)])
  return `NBG1.${b64url(gzipSync(strToU8(JSON.stringify({ n: name, b: base, s }))))}`
}

export function readGiftCode(code: string): GiftData | undefined {
  const m = code.trim().match(/NBG1\.([A-Za-z0-9_-]+)/)
  if (!m) return undefined
  try {
    const d = JSON.parse(strFromU8(gunzipSync(fromB64url(m[1])))) as { n?: string; b?: number; s?: [string, string, number][] }
    if (!Array.isArray(d.s) || typeof d.b !== 'number') return undefined
    const sightings = d.s.filter((x) => Array.isArray(x) && typeof x[0] === 'string').map(([c, r, min]) => ({ country: c, ...(r ? { region: String(r) } : {}), at: d.b! + Number(min) * 60000 }))
    return { name: String(d.n ?? 'Iemand').slice(0, 40), sightings }
  } catch {
    return undefined
  }
}

/**
 * Wat er van een cadeau bij jou bijkomt: vaste id's (twee keer dezelfde link openen telt één keer),
 * en niet wat je zelf rond hetzelfde moment al invulde (binnen 15 minuten hetzelfde land en dezelfde regio).
 */
export function giftToAdd(gift: GiftData, mine: PlateSighting[]): PlateSighting[] {
  const ids = new Set(mine.map((x) => x.id))
  return gift.sightings
    .map((s) => ({ ...s, id: `g-${s.at}-${s.country}-${s.region ?? ''}` }))
    .filter((s) => !ids.has(s.id) && !mine.some((x) => x.country === s.country && (x.region ?? '') === (s.region ?? '') && Math.abs(x.at - s.at) < 15 * 60000))
}

export function shareCode(name: string, summary: Map<string, CountrySummary>, round?: { name: string; from: number; to?: number }, updatedAt?: number): string {
  const countries: Record<string, string[]> = {}
  for (const [code, c] of summary) countries[code] = [...c.regions.keys()].sort()
  const r = round ? { n: round.name, f: round.from, ...(round.to !== undefined ? { t: round.to } : {}) } : undefined
  return `NB1.${b64url(gzipSync(strToU8(JSON.stringify({ n: name, c: countries, ...(r ? { r } : {}), ...(updatedAt ? { u: updatedAt } : {}) }))))}`
}

export function readShareCode(code: string): ShareData | undefined {
  const m = code.trim().match(/NB1\.([A-Za-z0-9_-]+)/)
  if (!m) return undefined
  try {
    const d = JSON.parse(strFromU8(gunzipSync(fromB64url(m[1])))) as { n?: string; c?: Record<string, string[]>; r?: { n?: string; f?: number; t?: number }; u?: number }
    if (!d.c || typeof d.c !== 'object') return undefined
    const round = d.r && typeof d.r.f === 'number' ? { name: String(d.r.n ?? 'Ronde').slice(0, 60), from: d.r.f, ...(typeof d.r.t === 'number' ? { to: d.r.t } : {}) } : undefined
    return { name: String(d.n ?? 'Vriend').slice(0, 40), countries: d.c, ...(round ? { round } : {}), ...(typeof d.u === 'number' ? { updatedAt: d.u } : {}) }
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

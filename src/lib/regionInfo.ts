import { dataUrl } from './dataUrl'

/**
 * Algemene informatie over een gebied (vlag, wapen, inwoners, oppervlakte, hoofdstad, korte tekst),
 * van Wikidata en Wikipedia. Wordt pas opgehaald als je erom vraagt, en alleen met toestemming.
 *
 * Een gebied heet hier zoals in de rest van de app: "land:DE", "regio:DE-BY", "prov:PV26", "gem:GM0344",
 * of voor een kentekengebied "plate:D|Kaufbeuren". public/regions/wikidata.json koppelt die aan een Wikidata-nummer
 * (zie scripts/build-region-info.py); zonder nummer zoeken we op naam.
 */
export interface RegionInfo {
  title: string
  extract: string
  url: string
  /** Tekst komt van de Engelse Wikipedia (geen Nederlands artikel) */
  english?: boolean
  flag?: string
  arms?: string
  image?: string
  population?: number
  populationYear?: number
  areaKm2?: number
  capital?: string
  website?: string
  description?: string
}
export interface InfoTarget { key: string; name: string; /** Land, om op naam te zoeken (bijv. "Slovenië") */ country?: string }

export const WIKI_CONSENT = 'mijn-reizen:wikipedia-toestemming'
export const hasWikiConsent = () => localStorage.getItem(WIKI_CONSENT) === 'ja'
export const setWikiConsent = (on: boolean) => localStorage.setItem(WIKI_CONSENT, on ? 'ja' : 'nee')

let index: Promise<Record<string, string>> | undefined
const loadIndex = () => (index ??= fetch(dataUrl('regions/wikidata.json')).then((r) => r.json()).catch(() => { index = undefined; return {} }))

const WD = 'https://www.wikidata.org/w/api.php'
const file = (name: string, width = 240) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name.replace(/ /g, '_'))}?width=${width}`

type Claim = { rank?: string; mainsnak?: { datavalue?: { value: unknown } }; qualifiers?: Record<string, { datavalue?: { value: unknown } }[]> }
type Entity = { claims?: Record<string, Claim[]>; sitelinks?: Record<string, { title: string }>; labels?: Record<string, { value: string }>; descriptions?: Record<string, { value: string }> }

async function entities(ids: string[], props: string): Promise<Record<string, Entity>> {
  const u = `${WD}?action=wbgetentities&format=json&origin=*&ids=${ids.join('|')}&props=${props}&languages=nl|en&sitefilter=nlwiki|enwiki`
  const r = await fetch(u)
  if (!r.ok) throw new Error(`Wikidata gaf ${r.status}`)
  return ((await r.json()) as { entities?: Record<string, Entity> }).entities ?? {}
}

/** Beste waarde van een eigenschap: voorkeur-rang, anders de nieuwste (op datum-kwalificatie P585). */
function best(e: Entity, p: string): Claim | undefined {
  const list = (e.claims?.[p] ?? []).filter((c) => c.rank !== 'deprecated' && c.mainsnak?.datavalue)
  const pref = list.filter((c) => c.rank === 'preferred')
  const pool = pref.length ? pref : list
  const year = (c: Claim) => Number(String((c.qualifiers?.P585?.[0]?.datavalue?.value as { time?: string } | undefined)?.time ?? '').slice(1, 5)) || 0
  return [...pool].sort((a, b) => year(b) - year(a))[0]
}
const str = (c?: Claim) => (typeof c?.mainsnak?.datavalue?.value === 'string' ? (c.mainsnak.datavalue.value as string) : undefined)
const qty = (c?: Claim) => { const v = c?.mainsnak?.datavalue?.value as { amount?: string; unit?: string } | undefined; return v?.amount ? { n: Number(v.amount), unit: v.unit ?? '' } : undefined }
const item = (c?: Claim) => (c?.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id

async function summary(lang: 'nl' | 'en', title: string) {
  const r = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`)
  if (!r.ok) return undefined
  const s = await r.json() as { type?: string; title: string; extract?: string; description?: string; thumbnail?: { source: string }; content_urls?: { mobile?: { page: string } }; wikibase_item?: string }
  return s.type === 'disambiguation' ? undefined : s
}

const memo = new Map<string, Promise<RegionInfo | null>>()
const CACHE = 'mijn-reizen:regio-info:'
/** Na zo lang ververst de app de informatie (inwoners veranderen), maar alleen als er internet is */
const REFRESH = 90 * 86400000

/** Informatie over een gebied, of null als er niets te vinden is. */
export function regionInfo(t: InfoTarget): Promise<RegionInfo | null> {
  let p = memo.get(t.key)
  if (!p) {
    p = fetchInfo(t)
    p.catch(() => memo.delete(t.key))
    memo.set(t.key, p)
  }
  return p
}

async function fetchInfo(t: InfoTarget): Promise<RegionInfo | null> {
  let c: { at: number; info: RegionInfo | null } | null = null
  try { c = JSON.parse(localStorage.getItem(CACHE + t.key) ?? 'null') } catch { /* kapot: opnieuw ophalen */ }
  // Bewaard blijft bewaard: ook zonder internet (op vakantie) zie je wat je eerder ophaalde
  if (c && (Date.now() - c.at < REFRESH || !navigator.onLine)) return c.info
  try { return await download(t) } catch (e) { if (c) return c.info; throw e }
}

async function download(t: InfoTarget): Promise<RegionInfo | null> {
  let qid = (await loadIndex())[t.key]
  let s: Awaited<ReturnType<typeof summary>>
  if (!qid) {
    // Op naam: eerst "Naam (Land)", dan alleen de naam
    for (const title of [t.country ? `${t.name} (${t.country})` : '', t.name].filter(Boolean)) {
      s = await summary('nl', title)
      if (s?.wikibase_item) { qid = s.wikibase_item; break }
    }
  }
  if (!qid) { save(t.key, null); return null }
  const e = (await entities([qid], 'claims|sitelinks|labels|descriptions'))[qid]
  if (!e) { save(t.key, null); return null }
  const nl = e.sitelinks?.nlwiki?.title, en = e.sitelinks?.enwiki?.title
  if (!s || s.wikibase_item !== qid) s = nl ? await summary('nl', nl) : undefined
  let english = false
  if (!s && en) { s = await summary('en', en); english = !!s }
  const pop = best(e, 'P1082'), area = qty(best(e, 'P2046'))
  const capId = item(best(e, 'P36'))
  let capital: string | undefined
  if (capId) {
    const cap = (await entities([capId], 'labels').catch(() => ({} as Record<string, Entity>)))[capId]
    capital = cap?.labels?.nl?.value ?? cap?.labels?.en?.value
  }
  const flag = str(best(e, 'P41')), arms = str(best(e, 'P94'))
  const label = e.labels?.nl?.value ?? e.labels?.en?.value ?? t.name
  const info: RegionInfo = {
    title: s?.title ?? label,
    extract: s?.extract ?? '',
    url: s?.content_urls?.mobile?.page ?? (nl ? `https://nl.wikipedia.org/wiki/${encodeURIComponent(nl)}` : `https://www.wikidata.org/wiki/${qid}`),
    english: english || undefined,
    flag: flag ? file(flag) : undefined,
    arms: arms ? file(arms) : undefined,
    image: !flag && !arms ? s?.thumbnail?.source : undefined,
    population: qty(pop)?.n,
    populationYear: Number(String((pop?.qualifiers?.P585?.[0]?.datavalue?.value as { time?: string } | undefined)?.time ?? '').slice(1, 5)) || undefined,
    // km² (Q712226) of hectare (Q35852)
    areaKm2: area ? (area.unit.endsWith('Q35852') ? area.n / 100 : area.unit.endsWith('Q712226') ? area.n : undefined) : undefined,
    capital,
    website: str(best(e, 'P856')),
    description: e.descriptions?.nl?.value ?? s?.description,
  }
  save(t.key, info)
  return info
}

function save(key: string, info: RegionInfo | null) {
  try { localStorage.setItem(CACHE + key, JSON.stringify({ at: Date.now(), info })) } catch { /* vol: dan maar zonder cache */ }
}

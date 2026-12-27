import source from './source.json'
import europe from './regions-europe.json'

/**
 * Nummerborden: landcodes (internationale onderscheidingstekens) en, voor landen waar het kenteken iets zegt over
 * de regio, de regiocodes. Duitsland, Oostenrijk en Zwitserland komen uit openpotato/kfz-kennzeichen (ODbL);
 * de overige regio's staan hieronder.
 */
export interface Region { code: string; name: string; group: string; old?: boolean }
export interface PlateCountry {
  code: string
  iso2: string
  name: string
  /** Hoe de regio op het kenteken staat: hele code (D, A, CH, F…) of alleen de eerste letter (PL, UK, CZ) */
  scheme?: 'exact' | 'first-letter'
  regions?: Region[]
  /** Uitleg bij het invoeren */
  hint?: string
}

const r = (list: [string, string][], group = ''): Region[] => list.map(([code, name]) => ({ code, name, group }))

const FR: [string, string][] = [
  ['01', 'Ain'], ['02', 'Aisne'], ['03', 'Allier'], ['04', 'Alpes-de-Haute-Provence'], ['05', 'Hautes-Alpes'], ['06', 'Alpes-Maritimes'], ['07', 'Ardèche'], ['08', 'Ardennes'],
  ['09', 'Ariège'], ['10', 'Aube'], ['11', 'Aude'], ['12', 'Aveyron'], ['13', 'Bouches-du-Rhône'], ['14', 'Calvados'], ['15', 'Cantal'], ['16', 'Charente'], ['17', 'Charente-Maritime'],
  ['18', 'Cher'], ['19', 'Corrèze'], ['2A', 'Corse-du-Sud'], ['2B', 'Haute-Corse'], ['21', 'Côte-d’Or'], ['22', 'Côtes-d’Armor'], ['23', 'Creuse'], ['24', 'Dordogne'], ['25', 'Doubs'],
  ['26', 'Drôme'], ['27', 'Eure'], ['28', 'Eure-et-Loir'], ['29', 'Finistère'], ['30', 'Gard'], ['31', 'Haute-Garonne'], ['32', 'Gers'], ['33', 'Gironde'], ['34', 'Hérault'],
  ['35', 'Ille-et-Vilaine'], ['36', 'Indre'], ['37', 'Indre-et-Loire'], ['38', 'Isère'], ['39', 'Jura'], ['40', 'Landes'], ['41', 'Loir-et-Cher'], ['42', 'Loire'], ['43', 'Haute-Loire'],
  ['44', 'Loire-Atlantique'], ['45', 'Loiret'], ['46', 'Lot'], ['47', 'Lot-et-Garonne'], ['48', 'Lozère'], ['49', 'Maine-et-Loire'], ['50', 'Manche'], ['51', 'Marne'], ['52', 'Haute-Marne'],
  ['53', 'Mayenne'], ['54', 'Meurthe-et-Moselle'], ['55', 'Meuse'], ['56', 'Morbihan'], ['57', 'Moselle'], ['58', 'Nièvre'], ['59', 'Nord'], ['60', 'Oise'], ['61', 'Orne'],
  ['62', 'Pas-de-Calais'], ['63', 'Puy-de-Dôme'], ['64', 'Pyrénées-Atlantiques'], ['65', 'Hautes-Pyrénées'], ['66', 'Pyrénées-Orientales'], ['67', 'Bas-Rhin'], ['68', 'Haut-Rhin'],
  ['69', 'Rhône'], ['70', 'Haute-Saône'], ['71', 'Saône-et-Loire'], ['72', 'Sarthe'], ['73', 'Savoie'], ['74', 'Haute-Savoie'], ['75', 'Paris'], ['76', 'Seine-Maritime'],
  ['77', 'Seine-et-Marne'], ['78', 'Yvelines'], ['79', 'Deux-Sèvres'], ['80', 'Somme'], ['81', 'Tarn'], ['82', 'Tarn-et-Garonne'], ['83', 'Var'], ['84', 'Vaucluse'], ['85', 'Vendée'],
  ['86', 'Vienne'], ['87', 'Haute-Vienne'], ['88', 'Vosges'], ['89', 'Yonne'], ['90', 'Territoire de Belfort'], ['91', 'Essonne'], ['92', 'Hauts-de-Seine'], ['93', 'Seine-Saint-Denis'],
  ['94', 'Val-de-Marne'], ['95', 'Val-d’Oise'], ['971', 'Guadeloupe'], ['972', 'Martinique'], ['973', 'Guyane'], ['974', 'La Réunion'], ['976', 'Mayotte'],
]
const PL: [string, string][] = [
  ['B', 'Podlaskie'], ['C', 'Kujawsko-Pomorskie'], ['D', 'Dolnośląskie'], ['E', 'Łódzkie'], ['F', 'Lubuskie'], ['G', 'Pomorskie'], ['K', 'Małopolskie'], ['L', 'Lubelskie'],
  ['N', 'Warmińsko-Mazurskie'], ['O', 'Opolskie'], ['P', 'Wielkopolskie'], ['R', 'Podkarpackie'], ['S', 'Śląskie'], ['T', 'Świętokrzyskie'], ['W', 'Mazowieckie'], ['Z', 'Zachodniopomorskie'],
]
const CZ: [string, string][] = [
  ['A', 'Praha'], ['S', 'Středočeský kraj'], ['C', 'Jihočeský kraj'], ['P', 'Plzeňský kraj'], ['K', 'Karlovarský kraj'], ['U', 'Ústecký kraj'], ['L', 'Liberecký kraj'],
  ['H', 'Královéhradecký kraj'], ['E', 'Pardubický kraj'], ['J', 'Kraj Vysočina'], ['B', 'Jihomoravský kraj'], ['M', 'Olomoucký kraj'], ['Z', 'Zlínský kraj'], ['T', 'Moravskoslezský kraj'],
]
const UK: [string, string][] = [
  ['A', 'Anglia'], ['B', 'Birmingham'], ['C', 'Wales (Cymru)'], ['D', 'Deeside'], ['E', 'Essex'], ['F', 'Forest & Fens'], ['G', 'Garden of England'], ['H', 'Hampshire & Dorset'],
  ['K', 'Milton Keynes & Luton'], ['L', 'Londen'], ['M', 'Manchester & Merseyside'], ['N', 'Noord-Engeland'], ['O', 'Oxford'], ['P', 'Preston'], ['R', 'Reading'], ['S', 'Schotland'],
  ['V', 'Severn Valley'], ['W', 'West of England'], ['Y', 'Yorkshire'],
]
const RO: [string, string][] = [
  ['AB', 'Alba'], ['AR', 'Arad'], ['AG', 'Argeș'], ['BC', 'Bacău'], ['BH', 'Bihor'], ['BN', 'Bistrița-Năsăud'], ['BT', 'Botoșani'], ['BV', 'Brașov'], ['BR', 'Brăila'], ['B', 'Boekarest'],
  ['BZ', 'Buzău'], ['CS', 'Caraș-Severin'], ['CL', 'Călărași'], ['CJ', 'Cluj'], ['CT', 'Constanța'], ['CV', 'Covasna'], ['DB', 'Dâmbovița'], ['DJ', 'Dolj'], ['GL', 'Galați'], ['GR', 'Giurgiu'],
  ['GJ', 'Gorj'], ['HR', 'Harghita'], ['HD', 'Hunedoara'], ['IL', 'Ialomița'], ['IS', 'Iași'], ['IF', 'Ilfov'], ['MM', 'Maramureș'], ['MH', 'Mehedinți'], ['MS', 'Mureș'], ['NT', 'Neamț'],
  ['OT', 'Olt'], ['PH', 'Prahova'], ['SM', 'Satu Mare'], ['SJ', 'Sălaj'], ['SB', 'Sibiu'], ['SV', 'Suceava'], ['TR', 'Teleorman'], ['TM', 'Timiș'], ['TL', 'Tulcea'], ['VS', 'Vaslui'],
  ['VL', 'Vâlcea'], ['VN', 'Vrancea'],
]
const IRL: [string, string][] = [
  ['C', 'Cork'], ['CE', 'Clare'], ['CN', 'Cavan'], ['CW', 'Carlow'], ['D', 'Dublin'], ['DL', 'Donegal'], ['G', 'Galway'], ['KE', 'Kildare'], ['KK', 'Kilkenny'], ['KY', 'Kerry'],
  ['L', 'Limerick'], ['LD', 'Longford'], ['LH', 'Louth'], ['LM', 'Leitrim'], ['LS', 'Laois'], ['MH', 'Meath'], ['MN', 'Monaghan'], ['MO', 'Mayo'], ['OY', 'Offaly'], ['RN', 'Roscommon'],
  ['SO', 'Sligo'], ['T', 'Tipperary'], ['W', 'Waterford'], ['WH', 'Westmeath'], ['WX', 'Wexford'], ['WW', 'Wicklow'],
]
const SLO: [string, string][] = [
  ['LJ', 'Ljubljana'], ['MB', 'Maribor'], ['CE', 'Celje'], ['KR', 'Kranj'], ['NM', 'Novo mesto'], ['KP', 'Koper'], ['GO', 'Nova Gorica'], ['PO', 'Postojna'], ['MS', 'Murska Sobota'],
  ['SG', 'Slovenj Gradec'], ['KK', 'Krško'],
]

const EXTRA: Record<string, Pick<PlateCountry, 'scheme' | 'regions' | 'hint'>> = {
  F: { scheme: 'exact', regions: r(FR), hint: 'Het nummer van het departement, rechts op het kenteken' },
  PL: { scheme: 'first-letter', regions: r(PL), hint: 'De eerste letter(s) links; de eerste letter is de provincie' },
  CZ: { scheme: 'first-letter', regions: r(CZ), hint: 'De letter op de tweede plek, bijv. 1A2 = Praha (typ A)' },
  UK: { scheme: 'first-letter', regions: r(UK), hint: 'De eerste twee letters; de eerste letter is de regio' },
  RO: { scheme: 'exact', regions: r(RO), hint: 'De letters vooraan (district)' },
  IRL: { scheme: 'exact', regions: r(IRL), hint: 'De letters tussen het jaartal en het nummer, bijv. 191-D-123' },
  SLO: { scheme: 'exact', regions: r(SLO), hint: 'De twee letters vooraan' },
}
// Overige Europese landen met regiocodes (zie scripts/build-plates-europe.py)
const HINTS: Record<string, string> = {
  TR: 'Het getal vooraan (01–81), bijv. 34 = İstanbul',
  BG: 'De letter(s) vooraan, bijv. CA = Sofia',
  UA: 'De twee letters vooraan, bijv. AA = Kyiv',
  BY: 'Het cijfer achteraan, bijv. 7 = Minsk',
  HR: 'De twee letters vooraan, bijv. ZG = Zagreb',
  SK: 'De twee letters vooraan (bij de oudere kentekens), bijv. BA = Bratislava',
  SRB: 'De twee letters vooraan, bijv. BG = Beograd',
  MNE: 'De twee letters vooraan, bijv. PG = Podgorica',
  NMK: 'De twee letters vooraan, bijv. SK = Skopje',
  RKS: 'Het getal vooraan (01–07)',
}
for (const [code, list] of Object.entries(europe as unknown as Record<string, [string, string, string][]>)) {
  EXTRA[code] = { scheme: 'exact', regions: list.map(([c, name, group]) => ({ code: c, name, group })), hint: HINTS[code] }
}
const NAMES = (() => { try { return new Intl.DisplayNames(['nl'], { type: 'region' }) } catch { return undefined } })()
/** Eén regio per code. Een oude code die nu iets anders betekent (L, HZ) komt als "vroeger ook" bij de huidige. */
export function uniqueRegions(list: Region[]): Region[] {
  const out = new Map<string, Region>()
  for (const x of [...list].sort((a, b) => Number(!!a.old) - Number(!!b.old))) {
    const cur = out.get(x.code)
    if (!cur) out.set(x.code, x)
    else if (!cur.name.includes(x.name)) out.set(x.code, { ...cur, name: x.old && !cur.old ? `${cur.name} (vroeger ook ${x.name})` : `${cur.name} / ${x.name}` })
  }
  return [...out.values()]
}

const src = source as unknown as { countries: [string, string][]; regions: Record<string, (string | number)[][]> }

export const COUNTRIES: PlateCountry[] = src.countries.map(([code, iso2]) => {
  const fromData = src.regions[code]?.map(([c, name, group, old]) => ({ code: String(c), name: String(name), group: String(group), ...(old ? { old: true } : {}) }))
  const extra = EXTRA[code]
  if (extra?.regions) extra.regions = uniqueRegions(extra.regions)
  return {
    code, iso2, name: (iso2 && NAMES?.of(iso2 === 'XK' ? 'XK' : iso2)) || code,
    ...(fromData ? { scheme: 'exact' as const, regions: uniqueRegions(fromData), hint: code === 'D' ? 'De letters vóór het streepje, bijv. M, HH of WOB' : code === 'A' ? 'De letters vooraan, bijv. W of IL' : 'De twee letters van het kanton' } : {}),
    ...(extra ?? {}),
  }
}).sort((a, b) => a.name.localeCompare(b.name, 'nl'))

/** Andere codes die mensen nog gebruiken */
const ALIAS: Record<string, string> = { GB: 'UK', MK: 'NMK', KS: 'RKS', SF: 'FIN', DE: 'D', AT: 'A', BE: 'B', FR: 'F', NL: 'NL', ES: 'E', IT: 'I', LU: 'L', PT: 'P', SE: 'S', NO: 'N', DK: 'DK' }
const byCode = new Map(COUNTRIES.map((c) => [c.code, c]))
export const country = (code: string) => byCode.get(code) ?? byCode.get(ALIAS[code.toUpperCase()] ?? '')

export const flagOf = (iso2: string) => (/^[A-Z]{2}$/.test(iso2) ? String.fromCodePoint(...[...iso2].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '🏳️')

/** Hoe een ingetypte code als regiocode wordt bewaard (hoofdletters, zonder spaties; bij "eerste letter" alleen die letter). */
export function normalizeRegion(c: PlateCountry, typed: string): string {
  const t = typed.toUpperCase().replace(/[^A-Z0-9ÄÖÜČĆŠŽĐ]/g, '')
  return c.scheme === 'first-letter' ? t.slice(0, 1) : t
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Đ/g, 'D')

/** Regio bij een (deel van een) code: exacte treffer en suggesties die ermee beginnen. */
export function lookupRegion(c: PlateCountry, typed: string): { exact?: Region; matches: Region[] } {
  if (!c.regions) return { matches: [] }
  // Zonder accenten mag ook: CK vindt ČK (handig op een Nederlands toetsenbord)
  const t = fold(normalizeRegion(c, typed))
  if (!t) return { matches: [] }
  const exact = c.regions.find((x) => fold(x.code) === t)
  // Corsica: 2A en 2B (vroeger 20). Op het cijfertoetsenbord kun je geen letter typen, dus die komen bij "2" en "20" vooraan.
  const corsica = c.code === 'F' && (t === '2' || t === '20') ? c.regions.filter((x) => x.code === '2A' || x.code === '2B') : []
  const matches = [...corsica, ...c.regions.filter((x) => !corsica.includes(x) && fold(x.code).startsWith(t)).sort((a, b) => a.code.length - b.code.length || a.code.localeCompare(b.code))]
  return { exact, matches }
}

/** Bron, voor de vermelding in de app (de ODbL vraagt erom). */
export const PLATE_DATA_CREDIT = 'Kentekencodes Duitsland, Oostenrijk en Zwitserland en landcodes: openpotato/kfz-kennzeichen (ODbL); Slowakije, Servië, Noord-Macedonië en Slovenië: Wikipedia (CC BY-SA)'

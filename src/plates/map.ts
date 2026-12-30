import type { FeatureCollection, Geometry } from 'geojson'
import { dataUrl } from '../lib/dataUrl'
import { COUNTRIES, country } from './data'
import type { CountrySummary } from './store'

/**
 * Grenzen van de kentekenregio's voor de kaart. Duitsland en Oostenrijk hebben eigen bestanden (Kreise en
 * Bezirke, met de codes erin; zie scripts/build-plates.py); voor de andere landen vallen de bestaande
 * regiogrenzen samen met de kentekenregio's en vertalen we alleen de code.
 */
export interface PlateArea { country: string; codes: string[]; name: string; /** Een heel land (op de landenkaart, of als achtergrond) */ land?: boolean; /** Sleutel voor de regio-informatie (zie lib/regionInfo) */ info: string }

const OWN_FILE: Record<string, string> = { D: 'plates/DE.json', A: 'plates/AT.json', SK: 'plates/SK.json', SRB: 'plates/SRB.json', RKS: 'plates/RKS.json', SLO: 'plates/SLO.json', NMK: 'plates/NMK.json', MNE: 'plates/MNE.json' }
const PL: Record<string, string> = { DS: 'D', KP: 'C', LU: 'L', LB: 'F', LD: 'E', MA: 'K', MZ: 'W', OP: 'O', PK: 'R', PD: 'B', PM: 'G', SL: 'S', SK: 'T', WN: 'N', WP: 'P', ZP: 'Z' }
const CZ: Record<string, string> = { PR: 'A', ST: 'S', JC: 'C', PL: 'P', KA: 'K', US: 'U', LI: 'L', KR: 'H', PA: 'E', VY: 'J', JM: 'B', OL: 'M', ZL: 'Z', MO: 'T' }
const IE: Record<string, string> = { CO: 'C', LK: 'L', TA: 'T', WD: 'W' }
/** Landcode op het kenteken → ISO-landcode en hoe de regiocode uit de ISO-code volgt */
const BG: Record<string, string[]> = { '01': ['E'], '02': ['A'], '03': ['B'], '04': ['BT'], '05': ['BH'], '06': ['BP'], '07': ['EB'], '08': ['TX'], '09': ['K'], '10': ['KH'], '11': ['OB'],
  '12': ['M'], '13': ['PA'], '14': ['PK'], '15': ['EH'], '16': ['PB'], '17': ['PP'], '18': ['P'], '19': ['CC'], '20': ['CH'], '21': ['CM'], '22': ['C', 'CA', 'CB'], '23': ['CO'],
  '24': ['CT'], '25': ['T'], '26': ['X'], '27': ['H'], '28': ['Y'] }
const UA: Record<string, string[]> = { '05': ['AB', 'KB'], '07': ['AC', 'KC'], '09': ['BB', 'HB'], '12': ['AE', 'KE'], '14': ['AH', 'KH'], '18': ['AM', 'KM'], '21': ['AO', 'KO'],
  '23': ['AP', 'KP'], '26': ['AT', 'KT'], '30': ['AA', 'KA'], '32': ['AI', 'KI'], '35': ['BA', 'HA'], '40': ['CH', 'IH'], '43': ['AK', 'KK'], '46': ['BC', 'HC'], '48': ['BE', 'HE'],
  '51': ['BH', 'HH'], '53': ['BI', 'HI'], '56': ['BK', 'HK'], '59': ['BM', 'HM'], '61': ['BO', 'HO'], '63': ['AX', 'KX'], '65': ['BT', 'HT'], '68': ['BX', 'HX'], '71': ['CA', 'IA'],
  '74': ['CB', 'IB'], '77': ['CE', 'IE'] }
const BY: Record<string, string> = { BR: '1', VI: '2', HO: '3', HR: '4', MI: '5', MA: '6', HM: '7' }
/** Kroatië: codes per provincie, op (een deel van) de naam, want de provinciecodes in de grenzen zijn niet overal goed */
const HR: [string, string[]][] = [['Krapina', ['KR']], ['Sisak', ['SK', 'KT']], ['Karlovac', ['KA', 'OG']], ['Varaždin', ['VŽ']], ['Koprivnica', ['KC', 'KŽ']],
  ['Bjelovar', ['BJ', 'DA']], ['Primorje', ['RI', 'DE']], ['Lika', ['GS']], ['Virovitica', ['VT', 'SL']], ['Brod', ['SB', 'NG']], ['Požega', ['PŽ']], ['Zadar', ['ZD']],
  ['Osijek', ['OS', 'BM', 'DJ', 'NA']], ['Šibenik', ['ŠI']], ['Vukovar', ['VU', 'VK', 'ŽU']], ['Split', ['ST', 'MA', 'IM']], ['Istri', ['PU']], ['Dubrovnik', ['DU']],
  ['Međimurje', ['ČK']], ['Zagreb', ['ZG']]]
const one = (c?: string) => (c ? [c] : [])
const VIA_REGIONS: Record<string, { iso2: string; codes: (suffix: string, name: string) => string[] }> = {
  F: { iso2: 'FR', codes: (s) => [s] },
  CH: { iso2: 'CH', codes: (s) => [s] },
  RO: { iso2: 'RO', codes: (s) => [s] },
  PL: { iso2: 'PL', codes: (s) => one(PL[s]) },
  CZ: { iso2: 'CZ', codes: (s) => one(CZ[s]) },
  IRL: { iso2: 'IE', codes: (s) => [IE[s] ?? s] },
  TR: { iso2: 'TR', codes: (s) => [s] },
  BG: { iso2: 'BG', codes: (s) => BG[s] ?? [] },
  UA: { iso2: 'UA', codes: (s) => UA[s] ?? [] },
  BY: { iso2: 'BY', codes: (s) => one(BY[s]) },
  HR: { iso2: 'HR', codes: (_s, name) => HR.find(([n]) => name.includes(n))?.[1] ?? [] },
}
export const MAPPABLE = new Set([...Object.keys(OWN_FILE), ...Object.keys(VIA_REGIONS)])

const cache = new Map<string, Promise<FeatureCollection<Geometry, PlateArea>>>()
export function loadPlateAreas(country: string): Promise<FeatureCollection<Geometry, PlateArea>> {
  let p = cache.get(country)
  if (!p) {
    const own = OWN_FILE[country], via = VIA_REGIONS[country]
    p = own
      ? fetch(dataUrl(own)).then((r) => r.json()).then((fc: FeatureCollection<Geometry, { codes: string[]; name: string }>) => ({
        type: 'FeatureCollection' as const, features: fc.features.map((f) => ({ ...f, properties: { country, codes: f.properties.codes, name: f.properties.name, info: `plate:${country}|${f.properties.name}` } })),
      }))
      : via
        ? fetch(dataUrl(`regions/detail/regio-${via.iso2}.json`)).then((r) => r.json()).then((fc: FeatureCollection<Geometry, { code: string; name: string }>) => ({
          type: 'FeatureCollection' as const,
          features: fc.features.flatMap((f) => {
            const codes = via.codes(f.properties.code.split('-')[1] ?? '', f.properties.name)
            return codes.length ? [{ ...f, properties: { country, codes, name: f.properties.name, info: `regio:${f.properties.code}` } }] : []
          }),
        }))
        : Promise.resolve({ type: 'FeatureCollection' as const, features: [] })
    p.catch(() => cache.delete(country))
    cache.set(country, p)
  }
  return p
}

/** Alle landen als vlakken, met hun kentekencode (landen zonder kenteken in de lijst krijgen geen code). */
let landen: Promise<FeatureCollection<Geometry, PlateArea>> | undefined
export function loadCountries(): Promise<FeatureCollection<Geometry, PlateArea>> {
  landen ??= fetch(dataUrl('regions/landen.json')).then((r) => r.json()).then((fc: FeatureCollection<Geometry, { code: string; name: string }>) => {
    const byIso = new Map<string, string>()
    for (const c of COUNTRIES) if (c.iso2 && !byIso.has(c.iso2)) byIso.set(c.iso2, c.code)
    // Voorkeur voor de gangbare code (UK boven GBA enz.)
    for (const [iso, code] of [['GB', 'UK'], ['DE', 'D'], ['FR', 'F'], ['IT', 'I'], ['ES', 'E'], ['AT', 'A'], ['BE', 'B'], ['NL', 'NL']]) byIso.set(iso, code)
    return {
      type: 'FeatureCollection' as const,
      features: fc.features.map((f) => {
        const code = byIso.get(f.properties.code) ?? ''
        return { ...f, properties: { country: code, codes: [], name: country(code)?.name ?? f.properties.name, info: `land:${f.properties.code}`, land: true } }
      }),
    }
  })
  landen.catch(() => { landen = undefined })
  return landen
}

/** Overzicht van Europa: alle landen, met daarop de kentekenregio's van elk land dat ze heeft. */
export async function loadEurope(): Promise<FeatureCollection<Geometry, PlateArea>> {
  const [base, ...parts] = await Promise.all([loadCountries(), ...[...MAPPABLE].map((c) => loadPlateAreas(c).catch(() => null))])
  // Landen met eigen kentekenregio's komen er alleen als regio's in, niet ook nog als heel land eronder
  return { type: 'FeatureCollection', features: [...base.features.filter((f) => !MAPPABLE.has(f.properties.country)), ...parts.flatMap((p) => p?.features ?? [])] }
}

/** Hoe ver je bent met een gebied: 0 nog niet, 1 een deel van de codes, 2 alle codes. */
export function areaState(codes: string[], seen?: CountrySummary): 0 | 1 | 2 {
  const n = codes.filter((c) => seen?.regions.has(c)).length
  return n === 0 ? 0 : n === codes.length ? 2 : 1
}

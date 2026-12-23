import type { FeatureCollection, Geometry } from 'geojson'
import { dataUrl } from '../lib/dataUrl'
import type { CountrySummary } from './store'

/**
 * Grenzen van de kentekenregio's voor de kaart. Duitsland en Oostenrijk hebben eigen bestanden (Kreise en
 * Bezirke, met de codes erin; zie scripts/build-plates.py); voor de andere landen vallen de bestaande
 * regiogrenzen samen met de kentekenregio's en vertalen we alleen de code.
 */
export interface PlateArea { country: string; codes: string[]; name: string }

const OWN_FILE: Record<string, string> = { D: 'plates/DE.json', A: 'plates/AT.json' }
const PL: Record<string, string> = { DS: 'D', KP: 'C', LU: 'L', LB: 'F', LD: 'E', MA: 'K', MZ: 'W', OP: 'O', PK: 'R', PD: 'B', PM: 'G', SL: 'S', SK: 'T', WN: 'N', WP: 'P', ZP: 'Z' }
const CZ: Record<string, string> = { PR: 'A', ST: 'S', JC: 'C', PL: 'P', KA: 'K', US: 'U', LI: 'L', KR: 'H', PA: 'E', VY: 'J', JM: 'B', OL: 'M', ZL: 'Z', MO: 'T' }
const IE: Record<string, string> = { CO: 'C', LK: 'L', TA: 'T', WD: 'W' }
/** Landcode op het kenteken → ISO-landcode en hoe de regiocode uit de ISO-code volgt */
const VIA_REGIONS: Record<string, { iso2: string; code: (suffix: string) => string | undefined }> = {
  F: { iso2: 'FR', code: (s) => s },
  CH: { iso2: 'CH', code: (s) => s },
  RO: { iso2: 'RO', code: (s) => s },
  PL: { iso2: 'PL', code: (s) => PL[s] },
  CZ: { iso2: 'CZ', code: (s) => CZ[s] },
  IRL: { iso2: 'IE', code: (s) => IE[s] ?? s },
}
export const MAPPABLE = new Set([...Object.keys(OWN_FILE), ...Object.keys(VIA_REGIONS)])

const cache = new Map<string, Promise<FeatureCollection<Geometry, PlateArea>>>()
export function loadPlateAreas(country: string): Promise<FeatureCollection<Geometry, PlateArea>> {
  let p = cache.get(country)
  if (!p) {
    const own = OWN_FILE[country], via = VIA_REGIONS[country]
    p = own
      ? fetch(dataUrl(own)).then((r) => r.json()).then((fc: FeatureCollection<Geometry, { codes: string[]; name: string }>) => ({
        type: 'FeatureCollection' as const, features: fc.features.map((f) => ({ ...f, properties: { country, codes: f.properties.codes, name: f.properties.name } })),
      }))
      : via
        ? fetch(dataUrl(`regions/detail/regio-${via.iso2}.json`)).then((r) => r.json()).then((fc: FeatureCollection<Geometry, { code: string; name: string }>) => ({
          type: 'FeatureCollection' as const,
          features: fc.features.flatMap((f) => {
            const code = via.code(f.properties.code.split('-')[1] ?? '')
            return code ? [{ ...f, properties: { country, codes: [code], name: f.properties.name } }] : []
          }),
        }))
        : Promise.resolve({ type: 'FeatureCollection' as const, features: [] })
    p.catch(() => cache.delete(country))
    cache.set(country, p)
  }
  return p
}

/** Hoe ver je bent met een gebied: 0 nog niet, 1 een deel van de codes, 2 alle codes. */
export function areaState(codes: string[], seen?: CountrySummary): 0 | 1 | 2 {
  const n = codes.filter((c) => seen?.regions.has(c)).length
  return n === 0 ? 0 : n === codes.length ? 2 : 1
}

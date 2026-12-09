import { dataUrl } from '../lib/dataUrl'
/** Grenzen van landen, provincies en gemeenten, met een snelle "in welk gebied ligt dit punt?". */

export type Ring = [number, number][]
export type MultiPolygon = Ring[][]

export interface RegionFeature<P> {
  type: 'Feature'
  properties: P
  geometry: { type: 'MultiPolygon'; coordinates: MultiPolygon }
}
export interface RegionCollection<P> { type: 'FeatureCollection'; features: RegionFeature<P>[] }

export interface CountryProps { code: string; name: string; continent: string }
export interface GemeenteProps { code: string; name: string; prov: string }
export interface ProvincieProps { code: string; name: string }
export interface Admin1Props { code: string; name: string; country: string; group?: string }

export function pointInRing(x: number, y: number, ring: Ring): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Binnen de buitenrand en niet in een gat. */
export function pointInMultiPolygon(x: number, y: number, mp: MultiPolygon): boolean {
  for (const poly of mp) {
    if (!pointInRing(x, y, poly[0])) continue
    let inHole = false
    for (let h = 1; h < poly.length; h++) if (pointInRing(x, y, poly[h])) { inHole = true; break }
    if (!inHole) return true
  }
  return false
}

/**
 * Ruimtelijke index: deelt de wereld op in vakjes van `cell` graden en onthoudt per vakje welke
 * gebieden er (met hun omhullende rechthoek) in kunnen liggen. Zo hoeven we per punt maar een paar
 * gebieden echt te controleren.
 */
/** Snel punt-in-polygoon voor grenzen met heel veel hoekpunten: de randen per horizontale strook. */
export class FastPolygon {
  private rings: { bands: Map<number, number[]>; holes: boolean }[][] = []
  private readonly band = 0.02
  constructor(multi: number[][][][]) {
    for (const poly of multi) {
      this.rings.push(poly.map((ring, ri) => {
        const bands = new Map<number, number[]>()
        for (let i = 0; i + 1 < ring.length; i++) {
          const [x0, y0] = ring[i], [x1, y1] = ring[i + 1]
          for (let b = Math.floor(Math.min(y0, y1) / this.band); b <= Math.floor(Math.max(y0, y1) / this.band); b++) {
            const l = bands.get(b)
            if (l) l.push(x0, y0, x1, y1); else bands.set(b, [x0, y0, x1, y1])
          }
        }
        return { bands, holes: ri > 0 }
      }))
    }
  }
  private inRing(r: { bands: Map<number, number[]> }, x: number, y: number) {
    const e = r.bands.get(Math.floor(y / this.band))
    if (!e) return false
    let inside = false
    for (let i = 0; i < e.length; i += 4) {
      const [x0, y0, x1, y1] = [e[i], e[i + 1], e[i + 2], e[i + 3]]
      if ((y0 > y) !== (y1 > y) && x < ((x1 - x0) * (y - y0)) / (y1 - y0) + x0) inside = !inside
    }
    return inside
  }
  contains(x: number, y: number) {
    for (const poly of this.rings) {
      if (!this.inRing(poly[0], x, y)) continue
      if (!poly.slice(1).some((h) => this.inRing(h, x, y))) return true
    }
    return false
  }
  /** Binnen het land, of binnen ±150 m ervan (kustlijnen en rivieren) */
  near(x: number, y: number, d = 0.0015) {
    if (this.contains(x, y)) return true
    for (let a = 0; a < 8; a++) if (this.contains(x + Math.cos((a * Math.PI) / 4) * d * 1.5, y + Math.sin((a * Math.PI) / 4) * d)) return true
    return false
  }
}

export class RegionIndex<P> {
  private grid = new Map<string, number[]>()
  private bboxes: [number, number, number, number][] = []
  readonly features: RegionFeature<P>[]
  private cell: number
  constructor(features: RegionFeature<P>[], cell: number) {
    this.features = features
    this.cell = cell
    features.forEach((f, idx) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (const poly of f.geometry.coordinates) for (const [x, y] of poly[0]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      }
      this.bboxes.push([x0, y0, x1, y1])
      for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++)
        for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
          const k = `${gx},${gy}`
          const list = this.grid.get(k)
          if (list) list.push(idx); else this.grid.set(k, [idx])
        }
    })
  }
  private fast: (FastPolygon | undefined)[] = []
  /** Snelle versie van de grens, pas gemaakt als hij nodig is */
  private poly(idx: number) {
    return (this.fast[idx] ??= new FastPolygon(this.features[idx].geometry.coordinates as unknown as number[][][][]))
  }
  lookup(lng: number, lat: number): RegionFeature<P> | undefined {
    const list = this.grid.get(`${Math.floor(lng / this.cell)},${Math.floor(lat / this.cell)}`)
    if (!list) return undefined
    for (const idx of list) {
      const [x0, y0, x1, y1] = this.bboxes[idx]
      if (lng < x0 || lng > x1 || lat < y0 || lat > y1) continue
      if (this.poly(idx).contains(lng, lat)) return this.features[idx]
    }
    return undefined
  }
  /**
   * Zoals lookup, maar ligt het punt nét buiten alle grenzen (vereenvoudigde kustlijn), dan kijken we
   * in een kring van ~`radiusDeg` eromheen. Zo telt een dag op het strand toch mee.
   */
  lookupNear(lng: number, lat: number, radiusDeg = 0.03): RegionFeature<P> | undefined {
    const hit = this.lookup(lng, lat)
    if (hit) return hit
    const sx = radiusDeg / Math.max(0.2, Math.cos((lat * Math.PI) / 180))
    for (const f of [0.5, 1]) {
      for (let a = 0; a < 8; a++) {
        const ang = (a * Math.PI) / 4
        const near = this.lookup(lng + Math.cos(ang) * sx * f, lat + Math.sin(ang) * radiusDeg * f)
        if (near) return near
      }
    }
    return undefined
  }
}

export interface Regions {
  countries: RegionIndex<CountryProps>
  gemeenten: RegionIndex<GemeenteProps>
  provincies: RegionFeature<ProvincieProps>[]
  /** Deelstaten, provincies, kantons, … in andere Europese landen */
  admin1: RegionIndex<Admin1Props>
}

export function buildRegions(
  countries: RegionCollection<CountryProps>,
  gemeenten: RegionCollection<GemeenteProps>,
  provincies: RegionCollection<ProvincieProps>,
  admin1: RegionCollection<Admin1Props> = { type: 'FeatureCollection', features: [] },
): Regions {
  return {
    countries: new RegionIndex(countries.features, 2),
    gemeenten: new RegionIndex(gemeenten.features, 0.05),
    provincies: provincies.features,
    admin1: new RegionIndex(admin1.features, 0.5),
  }
}

let cached: Promise<Regions> | null = null

/** Laadt de grensbestanden één keer (ze staan in public/regions/). */
export function loadRegions(): Promise<Regions> {
  if (!cached) {
    const get = <T,>(f: string) => fetch(dataUrl(`regions/${f}`)).then((r) => {
      if (!r.ok) throw new Error(`Kon ${f} niet laden`)
      return r.json() as Promise<T>
    })
    cached = Promise.all([
      get<RegionCollection<CountryProps>>('landen.json'),
      get<RegionCollection<GemeenteProps>>('nl-gemeenten.json'),
      get<RegionCollection<ProvincieProps>>('nl-provincies.json'),
      get<RegionCollection<Admin1Props>>('regios-europa.json'),
    ]).then(([c, g, p, a]) => buildRegions(c, g, p, a))
    cached.catch(() => { cached = null })
  }
  return cached
}

/** Hoe de regio's per land heten (en hoe de groepen erboven heten, als die er zijn). */
export const ADMIN1_LABELS: Record<string, { unit: string; group?: string }> = {
  DE: { unit: 'deelstaten' }, AT: { unit: 'deelstaten' }, CH: { unit: 'kantons' }, BE: { unit: 'provincies', group: 'gewesten' },
  FR: { unit: 'departementen', group: 'regio\'s' }, IT: { unit: 'provincies', group: 'regio\'s' }, ES: { unit: 'provincies', group: 'regio\'s' },
  GB: { unit: 'graafschappen', group: 'regio\'s' }, PT: { unit: 'districten', group: 'regio\'s' }, IE: { unit: 'graafschappen', group: 'provincies' },
  LU: { unit: 'districten' }, DK: { unit: 'regio\'s' }, PL: { unit: 'woiwodschappen' }, CZ: { unit: 'regio\'s' }, NO: { unit: 'provincies' },
  SE: { unit: 'provincies' }, FI: { unit: 'regio\'s' }, HU: { unit: 'comitaten' }, GR: { unit: 'regio\'s' }, HR: { unit: 'provincies' },
  CA: { unit: 'provincies en territoria' }, US: { unit: 'staten' }, KZ: { unit: 'regio\'s' }, UZ: { unit: 'regio\'s' }, AU: { unit: 'staten' },
  MX: { unit: 'staten' }, BR: { unit: 'staten' }, IN: { unit: 'staten' }, CN: { unit: 'provincies' }, JP: { unit: 'prefecturen' }, TR: { unit: 'provincies' },
}
export const admin1Label = (country: string) => ADMIN1_LABELS[country] ?? { unit: "regio's" }

/** Nederlandse namen voor de groepen die Natural Earth in het Engels geeft. */
export const GROUP_NAMES: Record<string, string> = { Flemish: 'Vlaanderen', Walloon: 'Wallonië', Brussels: 'Brussel' }

// ---------- Regio's buiten Europa (per land, alleen geladen voor landen waar je was) ----------
const admin1Cache = new Map<string, Promise<RegionFeature<Admin1Props>[]>>()
export function loadAdmin1For(codes: string[]): Promise<RegionFeature<Admin1Props>[]> {
  return Promise.all(codes.map((c) => {
    let p = admin1Cache.get(c)
    if (!p) {
      p = fetch(dataUrl(`regions/admin1/${c}.json`))
        .then((r) => (r.ok ? (r.json() as Promise<RegionCollection<Admin1Props>>) : { type: 'FeatureCollection' as const, features: [] }))
        .then((fc) => asMulti(fc.features))
        .catch(() => [])
      admin1Cache.set(c, p)
    }
    return p
  })).then((l) => l.flat())
}

/** Dezelfde grenzen, met extra regio's erbij. */
export function withAdmin1(r: Regions, extra: RegionFeature<Admin1Props>[]): Regions {
  if (!extra.length) return r
  return { ...r, admin1: new RegionIndex([...r.admin1.features, ...extra], 0.5) }
}

/** Landen met een eigen regio-indeling in het compacte Europese bestand. */
export const hasEuropeanAdmin1 = (r: Regions, code: string) => r.admin1.features.some((f) => f.properties.country === code)

/** Polygon of MultiPolygon: altijd als MultiPolygon (de opzoekcode verwacht dat). */
export function asMulti<P>(features: { type: string; properties: P; geometry: { type: string; coordinates: unknown } }[]): RegionFeature<P>[] {
  return features.filter((f) => f.geometry).map((f) => (f.geometry.type === 'Polygon'
    ? { ...f, geometry: { type: 'MultiPolygon', coordinates: [f.geometry.coordinates] } }
    : f) as unknown as RegionFeature<P>)
}

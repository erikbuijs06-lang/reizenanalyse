import { dataUrl } from '../lib/dataUrl'
import type { Feature, FeatureCollection } from 'geojson'

/**
 * Gedetailleerde grenzen om mooi te tekenen (public/regions/detail/, per land een bestand).
 * Alleen geladen voor landen waar je bent geweest. Ontbreekt een bestand, dan valt de kaart terug op de
 * compacte grenzen die ook voor het opzoeken worden gebruikt.
 */
const cache = new Map<string, Promise<Feature[] | undefined>>()

function load(file: string): Promise<Feature[] | undefined> {
  let p = cache.get(file)
  if (!p) {
    p = fetch(dataUrl(`regions/detail/${file}`))
      .then((r) => (r.ok ? (r.json() as Promise<FeatureCollection>) : undefined))
      .then((fc) => fc?.features)
      .catch(() => undefined)
    cache.set(file, p)
  }
  return p
}

export interface DetailShapes { countries: Feature[]; admin1: Feature[]; gemeenten?: Feature[] }

/** Laadt gedetailleerde grenzen voor de gegeven landen (ISO-codes) en, als NL erbij is, de Nederlandse gemeenten. */
export async function loadDetailShapes(countryCodes: string[], admin1Countries: string[]): Promise<DetailShapes> {
  const [countries, admin1, gemeenten] = await Promise.all([
    Promise.all(countryCodes.map((c) => load(`land-${c}.json`))),
    Promise.all(admin1Countries.map((c) => load(`regio-${c}.json`))),
    countryCodes.includes('NL') ? load('nl-gemeenten.json') : Promise.resolve(undefined),
  ])
  return {
    countries: countries.flatMap((f) => f ?? []),
    admin1: admin1.flatMap((f) => f ?? []),
    gemeenten,
  }
}

import { dataUrl } from '../lib/dataUrl'
import { db } from '../db'
import type { Trip, Visit } from '../types'
import { loadRegions } from '../achievements/regions'
import { loadBestRoutes } from '../achievements/computeData'
import { computeKnowledge, gapsBetween, samplesFrom, type KnowledgeRegion } from './score'
import { computeProfile, decodeWater, type GeoData, type Profile } from './profile'
import { coverage, trackCells } from './streets'

export interface StreetSummary { code: string; name: string; fetchedAt: number; totalM: number; seenM: number }
export interface KnowledgeData { regions: KnowledgeRegion[]; profile: Profile; streets: StreetSummary[] }

let geo: Promise<GeoData> | null = null
function loadGeo(): Promise<GeoData> {
  if (!geo) {
    const get = (f: string) => fetch(dataUrl(`geo/${f}`)).then((r) => { if (!r.ok) throw new Error(`Kon ${f} niet laden`); return r.json() })
    geo = Promise.all([get('places.json'), get('water.json')]).then(([places, water]) => ({ places, water: decodeWater(water) }))
    geo.catch(() => { geo = null })
  }
  return geo
}

/** Ritten waarmee je echt door straten kwam (geen trein of vliegtuig) */
const streetModes = new Set(['walking', 'running', 'cycling', 'car', 'transit', 'other'])

/** Gebiedskennis, reizigersprofiel en ontdekte straten. Draait in de Web Worker. */
export async function computeKnowledgeData(trips: Trip[], home?: { lat: number; lng: number }): Promise<KnowledgeData> {
  const [regions, routes, visits, photos, g, areas] = await Promise.all([
    loadRegions(), loadBestRoutes(trips), db.visits.toArray() as Promise<Visit[]>, db.photos.toArray(), loadGeo(), db.streets.toArray(),
  ])
  const { prepareRegions } = await import('../achievements/borders')
  const allSamples = samplesFrom(trips, routes, visits, photos)
  const prep = await prepareRegions(allSamples, regions)
  const samples = allSamples.filter((s) => prep.keep(s.lng, s.lat))
  const knowledge = computeKnowledge(samples, prep.regions, gapsBetween(allSamples).filter((g) => prep.keep(g.a.lng, g.a.lat) && prep.keep(g.b.lng, g.b.lat)))
  const profile = computeProfile(samples, g, home)

  // Straten: opnieuw uitrekenen met je huidige routes en het resultaat bewaren (voor de kaart)
  const tracks = trips.filter((t) => !t.virtual && streetModes.has(t.mode)).map((t) => routes.get(t.id)).filter((r): r is number[] => !!r && r.length >= 4)
  const streets: StreetSummary[] = []
  for (const a of areas) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const w of a.ways) for (let i = 0; i < w.length; i += 2) {
      if (w[i] < x0) x0 = w[i]; if (w[i] > x1) x1 = w[i]; if (w[i + 1] < y0) y0 = w[i + 1]; if (w[i + 1] > y1) y1 = w[i + 1]
    }
    const c = coverage(a.ways, trackCells(tracks, [x0, y0, x1, y1]))
    await db.streets.put({ ...a, totalM: c.totalM, seenM: c.seenM, computedAt: Date.now(), seenLines: c.seenLines, openLines: c.openLines })
    streets.push({ code: a.code, name: a.name, fetchedAt: a.fetchedAt, totalM: c.totalM, seenM: c.seenM })
  }
  return { regions: knowledge, profile, streets: streets.sort((p, q) => q.seenM / q.totalM - p.seenM / p.totalM) }
}

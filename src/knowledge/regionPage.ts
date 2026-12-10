import { db } from '../db'
import type { JournalStep, Mode, Trip, Visit } from '../types'
import { loadRegions, type RegionFeature } from '../achievements/regions'
import { loadBestRoutes } from '../achievements/computeData'
import { samplesFrom } from './score'

/** Alles over één gebied, voor de gebiedspagina. Draait in de Web Worker. */
export interface RegionPageData {
  id: string
  name: string
  kind: 'land' | 'regio' | 'prov' | 'gem'
  /** Buitengrens (vereenvoudigd), platte ringen [lng, lat, …] */
  outline: number[][]
  /** Deelgebieden (regio's van een land, gemeenten van een provincie): naam, bezocht, en grens */
  parts: { code: string; name: string; visited: boolean; first?: number; rings: number[][] }[]
  /** Plekken waar je was, met vervoer (max. ±4000) */
  points: [number, number, string][]
  /** Dagen (middernacht, ms) waarop je er was */
  days: number[]
  /** Bezoeken: aaneengesloten dagen */
  visits: { from: number; to: number; days: number; modes: string[] }[]
  /** Kilometers in het gebied per vervoer */
  kmByMode: Partial<Record<Mode, number>>
  /** Stappen uit je Polarsteps-dagboek in dit gebied */
  steps: JournalStep[]
}

const simplifyRing = (ring: number[][], max: number): number[] => {
  const step = Math.max(1, Math.ceil(ring.length / max))
  const out: number[] = []
  for (let i = 0; i < ring.length; i += step) out.push(Math.round(ring[i][0] * 1e4) / 1e4, Math.round(ring[i][1] * 1e4) / 1e4)
  return out
}
const ringsOf = (f: RegionFeature<unknown>, max: number) => f.geometry.coordinates.map((poly) => simplifyRing(poly[0] as unknown as number[][], max)).filter((r) => r.length >= 6)

export async function computeRegionPage(trips: Trip[], id: string): Promise<RegionPageData> {
  const [kind, code] = id.split(':') as [RegionPageData['kind'], string]
  const [base, routes, visits, photos] = await Promise.all([loadRegions(), loadBestRoutes(trips), db.visits.toArray() as Promise<Visit[]>, db.photos.toArray()])
  const all = samplesFrom(trips, routes, visits, photos)
  const { prepareRegions } = await import('../achievements/borders')
  const { regions, keep } = await prepareRegions(all, base)
  const samples = all.filter((s) => keep(s.lng, s.lat))

  // Het gebied zelf en een functie "ligt dit punt erin?" (zelfde opzoeklogica als de kennisscore)
  const country = kind === 'land' ? code : kind === 'regio' ? regions.admin1.features.find((f) => f.properties.code === code)?.properties.country : 'NL'
  let feature: RegionFeature<{ name: string }> | undefined
  if (kind === 'land') feature = regions.countries.features.find((f) => f.properties.code === code)
  else if (kind === 'regio') feature = regions.admin1.features.find((f) => f.properties.code === code)
  else if (kind === 'prov') feature = regions.provincies.find((f) => f.properties.code === code)
  else feature = regions.gemeenten.features.find((f) => f.properties.code === code)
  if (!feature) throw new Error('Gebied niet gevonden')
  const cache = new Map<string, { gem?: string; prov?: string; land?: string; regio?: string }>()
  const where = (lng: number, lat: number) => {
    const k = `${Math.round(lng * 200)},${Math.round(lat * 200)}`
    let w = cache.get(k)
    if (!w) {
      const inNl = lng > 3.2 && lng < 7.3 && lat > 50.7 && lat < 53.6
      const g = inNl ? regions.gemeenten.lookupNear(lng, lat, 0.01) : undefined
      const c = g ? undefined : regions.countries.lookupNear(lng, lat)
      const a = c && c.properties.code !== 'NL' ? regions.admin1.lookupNear(lng, lat, 0.02) : undefined
      w = { gem: g?.properties.code, prov: g?.properties.prov, land: g ? 'NL' : c?.properties.code, regio: a && a.properties.country === c?.properties.code ? a.properties.code : undefined }
      cache.set(k, w)
    }
    return w
  }
  const inside = (lng: number, lat: number) => where(lng, lat)[kind] === code

  const mine = samples.filter((s) => inside(s.lng, s.lat))
  // Kilometers per vervoer: per rit het deel van zijn punten dat in het gebied ligt
  const perTrip = new Map<string, { inn: number; all: number }>()
  for (const s of all) if (s.trip) { const x = perTrip.get(s.trip) ?? { inn: 0, all: 0 }; x.all++; perTrip.set(s.trip, x) }
  for (const s of mine) if (s.trip) perTrip.get(s.trip)!.inn++
  const kmByMode: Partial<Record<Mode, number>> = {}
  for (const t of trips) {
    const x = perTrip.get(t.id)
    if (!x?.inn || t.mode === 'flight') continue // een vlucht leg je niet "in" het gebied af
    kmByMode[t.mode] = (kmByMode[t.mode] ?? 0) + (t.distanceM / 1000) * (x.inn / x.all)
  }
  // Dagen en bezoeken (rustdagen zonder gegevens knippen een vakantie niet op)
  const dayOf = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
  const dayModes = new Map<number, Set<string>>()
  for (const s of mine) if (s.w >= 0.3 || s.mode === 'visit') { const d = dayOf(s.t); (dayModes.get(d) ?? dayModes.set(d, new Set()).get(d)!).add(s.mode) }
  const days = [...dayModes.keys()].sort((a, b) => a - b)
  const visitsOut: RegionPageData['visits'] = []
  for (const d of days) {
    const last = visitsOut[visitsOut.length - 1]
    if (last && d - last.to <= 4 * 86400000) { last.to = d; last.days++; for (const m of dayModes.get(d)!) if (!last.modes.includes(m)) last.modes.push(m) }
    else visitsOut.push({ from: d, to: d, days: 1, modes: [...dayModes.get(d)!] })
  }
  // Deelgebieden
  const parts: RegionPageData['parts'] = []
  const firstIn = new Map<string, number>()
  const sub = kind === 'land' ? (country === 'NL' ? 'prov' : 'regio') : kind === 'prov' ? 'gem' : undefined
  if (sub) for (const s of mine) { const c = where(s.lng, s.lat)[sub]; if (c && (!firstIn.has(c) || s.t < firstIn.get(c)!)) firstIn.set(c, s.t) }
  const subFeatures: RegionFeature<{ code: string; name: string }>[] =
    sub === 'regio' ? regions.admin1.features.filter((f) => f.properties.country === code)
      : sub === 'prov' ? regions.provincies
        : sub === 'gem' ? regions.gemeenten.features.filter((f) => f.properties.prov === code) : []
  for (const f of subFeatures) parts.push({ code: f.properties.code, name: f.properties.name, visited: firstIn.has(f.properties.code), first: firstIn.get(f.properties.code), rings: ringsOf(f, 300) })
  parts.sort((a, b) => Number(b.visited) - Number(a.visited) || a.name.localeCompare(b.name))

  const journal = (await db.steps.orderBy('start').toArray().catch(() => [] as JournalStep[])).filter((st) => inside(st.lng, st.lat)).reverse()
  const stride = Math.max(1, Math.ceil(mine.length / 4000))
  return {
    id, kind, name: feature.properties.name, outline: ringsOf(feature, 1500), parts,
    points: mine.filter((_, i) => i % stride === 0).map((s) => [Math.round(s.lng * 1e4) / 1e4, Math.round(s.lat * 1e4) / 1e4, s.mode]),
    days, visits: visitsOut.reverse(), kmByMode, steps: journal,
  }
}

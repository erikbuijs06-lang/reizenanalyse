import { db } from '../db'
import { cleanFlat } from '../lib/pathclean'
import type { Trip, Visit } from '../types'
import { loadRegions } from './regions'
import { collectPoints, computeTiles, type SeenPoint, type TileStats } from './points'
import { extremes, summarizeRegions, type Extremes, type RegionSummary } from './compute'

/** Het rekenwerk-resultaat: alleen gewone gegevens, zodat het uit de Web Worker terug kan. */
export interface AchievementSummary {
  regions: RegionSummary
  tiles: TileStats
  extremes: Extremes
  points: SeenPoint[]
}

/**
 * Bezochte gebieden, tegels en uiterste punten voor álle verplaatsingen. Draait normaal in een Web Worker
 * (zie worker.ts), zodat de app niet hapert terwijl duizenden ritten tegen alle grenzen worden gelegd.
 */
/** De beste lijn per rit: over de weg gelegd → over het spoor (treinen) → eigen GPS-punten. */
export async function loadBestRoutes(trips: Trip[]): Promise<Map<string, number[]>> {
  const [routeRows, roads] = await Promise.all([db.routes.toArray(), db.roads.where('status').equals('ok').toArray()])
  const routes = new Map(routeRows.map((r) => [r.tripId, r.source === 'google' ? cleanFlat(r.coords) : r.coords]))
  // Ritten die over echte wegen zijn gelegd: die lijn is nauwkeuriger dan de Google-tussenpunten
  for (const r of roads) routes.set(r.tripId, r.coords!)
  // Treinreizen over het spoor: zo tellen ook de gemeenten waar je doorheen reed.
  const { loadRailNetwork, loadEuropeRailNetwork, needsEuropeRail, railRoutesFor, wantsRail } = await import('../lib/rail')
  if (trips.some(wantsRail)) {
    const net = await loadRailNetwork().catch(() => undefined)
    const europe = trips.some(needsEuropeRail) ? await loadEuropeRailNetwork().catch(() => undefined) : undefined
    if (net) for (const [id, coords] of railRoutesFor(trips, net, europe)) routes.set(id, coords)
  }
  return routes
}

export async function computeSummary(trips: Trip[]): Promise<AchievementSummary> {
  const [regionsData, routes, visits, photos, labels] = await Promise.all([
    loadRegions(), loadBestRoutes(trips), db.visits.toArray() as Promise<Visit[]>, db.photos.toArray(),
    db.maps.where('kind').equals('label').toArray(),
  ])
  const all = collectPoints(trips, routes, visits, photos)
  // Grenscontrole (geen valse buurlanden) en regio's voor landen buiten Europa
  const { prepareRegions } = await import('./borders')
  const prep = await prepareRegions(all, regionsData)
  const points = all.filter((p) => prep.keep(p.lng, p.lat))
  return {
    regions: summarizeRegions(points, prep.regions),
    tiles: computeTiles(trips, routes),
    extremes: extremes(points, visits, labels),
    points,
  }
}

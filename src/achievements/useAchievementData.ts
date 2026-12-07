import { useEffect, useState } from 'react'
import { db } from '../db'
import { cleanFlat } from '../lib/pathclean'
import type { Trip, Visit } from '../types'
import { loadRegions, type Regions } from './regions'
import { collectPoints, computeTiles, type SeenPoint, type TileStats } from './points'
import { extremes, summarizeRegions, type Extremes, type RegionSummary } from './compute'

export interface AchievementData {
  regionsData: Regions
  regions: RegionSummary
  tiles: TileStats
  extremes: Extremes
  points: SeenPoint[]
}

// Eén keer berekenen per dataset; kaart en achievements gebruiken hetzelfde resultaat.
let cache: { key: string; promise: Promise<AchievementData> } | null = null

function compute(trips: Trip[], key: string): Promise<AchievementData> {
  if (cache?.key === key) return cache.promise
  const promise = (async () => {
    const [regionsData, routeRows, visits, photos] = await Promise.all([loadRegions(), db.routes.toArray(), db.visits.toArray() as Promise<Visit[]>, db.photos.toArray()])
    // Even de browser laten ademen zodat "Berekenen…" zichtbaar wordt.
    await new Promise((r) => setTimeout(r, 0))
    const routes = new Map(routeRows.map((r) => [r.tripId, r.source === 'google' ? cleanFlat(r.coords) : r.coords]))
    // Ritten die over echte wegen zijn gelegd: die lijn is nauwkeuriger dan de Google-tussenpunten
    for (const r of await db.roads.where('status').equals('ok').toArray()) routes.set(r.tripId, r.coords!)
    // Treinreizen over het spoor: zo tellen ook de gemeenten waar je doorheen reed.
    const { loadRailNetwork, loadEuropeRailNetwork, needsEuropeRail, railRoutesFor, wantsRail } = await import('../lib/rail')
    if (trips.some(wantsRail)) {
      const net = await loadRailNetwork().catch(() => undefined)
      const europe = trips.some(needsEuropeRail) ? await loadEuropeRailNetwork().catch(() => undefined) : undefined
      // Spoorroute is nauwkeuriger dan de losse Google-punten van een treinreis
      if (net) for (const [id, coords] of railRoutesFor(trips, net, europe)) routes.set(id, coords)
    }
    const points = collectPoints(trips, routes, visits, photos)
    return {
      regionsData,
      regions: summarizeRegions(points, regionsData),
      tiles: computeTiles(trips, routes),
      extremes: extremes(points, visits, await db.maps.where('kind').equals('label').toArray()),
      points,
    }
  })()
  cache = { key, promise }
  promise.catch(() => { if (cache?.promise === promise) cache = null })
  return promise
}

/** Laadt grenzen en berekent bezochte gebieden, tegels en uiterste punten voor álle verplaatsingen. */
export function useAchievementData(allTrips: Trip[], dataVersion: number, enabled = true) {
  const [state, setState] = useState<{ data?: AchievementData; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const key = `${dataVersion}:${allTrips.length}`
    compute(allTrips, key)
      .then((data) => { if (!cancelled) setState({ data, loading: false }) })
      .catch((e) => { if (!cancelled) setState({ error: e instanceof Error ? e.message : String(e), loading: false }) })
    return () => { cancelled = true }
  }, [allTrips, dataVersion, enabled])
  return state
}

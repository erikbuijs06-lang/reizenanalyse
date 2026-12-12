import { useEffect, useState } from 'react'
import type { Trip } from '../types'
import { loadRegions, type Regions } from './regions'
import type { AchievementSummary } from './computeData'
import type { KnowledgeData } from '../knowledge/computeKnowledge'
import type { RoadCoverageResult } from '../knowledge/motorways'
import type { RegionPageData } from '../knowledge/regionPage'
import type { PeaksData } from '../knowledge/computePeaks'

export interface AchievementData extends AchievementSummary {
  /** De grenzen zelf, om de gebiedenlaag te tekenen en plaatsnamen te tonen. */
  regionsData: Regions
}

// Eén keer berekenen per dataset; kaart en achievements gebruiken hetzelfde resultaat.
let cache: { key: string; promise: Promise<AchievementData> } | null = null
let worker: Worker | null = null
let nextId = 1
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const waiting = new Map<number, { resolve: (r: any) => void; reject: (e: Error) => void }>()

type Home = { lat: number; lng: number } | undefined
type Kind = 'summary' | 'knowledge' | 'roads' | 'region' | 'peaks'
function local(kind: Kind, trips: Trip[], home: Home, region?: string): Promise<unknown> {
  if (kind === 'peaks') return import('../knowledge/computePeaks').then((m) => m.computePeaksData(trips))
  if (kind === 'region') return import('../knowledge/regionPage').then((m) => m.computeRegionPage(trips, region!))
  if (kind === 'roads') return import('../knowledge/computeRoads').then((m) => m.computeRoadsData(trips))
  return kind === 'knowledge'
    ? import('../knowledge/computeKnowledge').then((m) => m.computeKnowledgeData(trips, home))
    : import('./computeData').then((m) => m.computeSummary(trips))
}

function inWorker<T>(trips: Trip[], kind: Kind = 'summary', home?: Home, region?: string): Promise<T> {
  if (typeof Worker === 'undefined') return local(kind, trips, home, region) as Promise<T>
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const w = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      if (e.data.ok) w?.resolve(e.data.result!)
      else w?.reject(new Error(e.data.error))
    }
    worker.onerror = (e) => {
      // Worker kapot (bijv. oude browser): de rest alsnog hier uitrekenen
      e.preventDefault()
      worker = null
      const pending = [...waiting.values()]
      waiting.clear()
      for (const w of pending) w.reject(new Error('worker'))
    }
  }
  const id = nextId++
  const w = worker
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    w.postMessage({ id, trips, kind, home, region })
  }).catch((e: Error) => {
    if (e.message !== 'worker') throw e
    return local(kind, trips, home, region) as Promise<T>
  })
}

function compute(trips: Trip[], key: string): Promise<AchievementData> {
  if (cache?.key === key) return cache.promise
  const promise = Promise.all([loadRegions(), inWorker<AchievementSummary>(trips)]).then(([regionsData, s]) => ({ ...s, regionsData }))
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

// ---------- Gebiedskennis ----------
let kCache: { key: string; promise: Promise<KnowledgeData> } | null = null

/** Gebiedskennis, reizigersprofiel en ontdekte straten (in de worker). `refresh` verhogen = opnieuw rekenen. */
export function useKnowledge(allTrips: Trip[], dataVersion: number, home: Home, enabled = true, refresh = 0) {
  const [state, setState] = useState<{ data?: KnowledgeData; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const key = `${dataVersion}:${allTrips.length}:${home?.lat ?? ''}:${refresh}`
    if (kCache?.key !== key) {
      const promise = inWorker<KnowledgeData>(allTrips, 'knowledge', home)
      kCache = { key, promise }
      promise.catch(() => { if (kCache?.promise === promise) kCache = null })
    }
    kCache.promise
      .then((data) => { if (!cancelled) setState({ data, loading: false }) })
      .catch((e) => { if (!cancelled) setState({ error: e instanceof Error ? e.message : String(e), loading: false }) })
    return () => { cancelled = true }
  }, [allTrips, dataVersion, home, enabled, refresh])
  return state
}

// ---------- Snelwegen en N-wegen ----------
let rCache: { key: string; promise: Promise<RoadCoverageResult> } | null = null

/** Welke snelwegen en N-wegen je reed (in de worker), gedeeld tussen kaart, Kennis en achievements. */
export function useRoadCoverage(allTrips: Trip[], dataVersion: number, enabled = true) {
  const [state, setState] = useState<{ data?: RoadCoverageResult; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const key = `${dataVersion}:${allTrips.length}`
    if (rCache?.key !== key) {
      const promise = inWorker<RoadCoverageResult>(allTrips, 'roads')
      rCache = { key, promise }
      promise.catch(() => { if (rCache?.promise === promise) rCache = null })
    }
    rCache.promise
      .then((data) => { if (!cancelled) setState({ data, loading: false }) })
      .catch((e) => { if (!cancelled) setState({ error: e instanceof Error ? e.message : String(e), loading: false }) })
    return () => { cancelled = true }
  }, [allTrips, dataVersion, enabled])
  return state
}

// ---------- Gebiedspagina ----------
export function useRegionPage(allTrips: Trip[], dataVersion: number, id: string | null) {
  const [state, setState] = useState<{ data?: RegionPageData; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    if (!id) return
    let cancelled = false
    inWorker<RegionPageData>(allTrips, 'region', undefined, id)
      .then((data) => { if (!cancelled) setState({ data, loading: false }) })
      .catch((e) => { if (!cancelled) setState({ error: e instanceof Error ? e.message : String(e), loading: false }) })
    return () => { cancelled = true }
  }, [allTrips, dataVersion, id])
  return state
}

// ---------- Beklommen toppen ----------
let pCache: { key: string; promise: Promise<PeaksData> } | null = null
export function usePeaks(allTrips: Trip[], dataVersion: number, enabled = true, refresh = 0) {
  const [state, setState] = useState<{ data?: PeaksData; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const key = `${dataVersion}:${allTrips.length}:${refresh}`
    if (pCache?.key !== key) {
      const promise = inWorker<PeaksData>(allTrips, 'peaks')
      pCache = { key, promise }
      promise.catch(() => { if (pCache?.promise === promise) pCache = null })
    }
    pCache.promise
      .then((data) => { if (!cancelled) setState({ data, loading: false }) })
      .catch((e) => { if (!cancelled) setState({ error: e instanceof Error ? e.message : String(e), loading: false }) })
    return () => { cancelled = true }
  }, [allTrips, dataVersion, enabled, refresh])
  return state
}

import { useEffect, useState } from 'react'
import type { Trip } from '../types'
import { loadRegions, type Regions } from './regions'
import type { AchievementSummary } from './computeData'

export interface AchievementData extends AchievementSummary {
  /** De grenzen zelf, om de gebiedenlaag te tekenen en plaatsnamen te tonen. */
  regionsData: Regions
}

// Eén keer berekenen per dataset; kaart en achievements gebruiken hetzelfde resultaat.
let cache: { key: string; promise: Promise<AchievementData> } | null = null
let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (r: AchievementSummary) => void; reject: (e: Error) => void }>()

function inWorker(trips: Trip[]): Promise<AchievementSummary> {
  if (typeof Worker === 'undefined') return import('./computeData').then((m) => m.computeSummary(trips))
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: AchievementSummary; error?: string }>) => {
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
  return new Promise<AchievementSummary>((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    w.postMessage({ id, trips })
  }).catch((e: Error) => {
    if (e.message !== 'worker') throw e
    return import('./computeData').then((m) => m.computeSummary(trips))
  })
}

function compute(trips: Trip[], key: string): Promise<AchievementData> {
  if (cache?.key === key) return cache.promise
  const promise = Promise.all([loadRegions(), inWorker(trips)]).then(([regionsData, s]) => ({ ...s, regionsData }))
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

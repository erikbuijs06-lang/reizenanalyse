/// <reference lib="webworker" />
import type { Trip } from '../types'
import { computeSummary } from './computeData'

type Req = { id: number; kind?: 'summary' | 'knowledge' | 'roads'; trips: Trip[]; home?: { lat: number; lng: number } }

// Web Worker: rekent gebieden, tegels en gebiedskennis uit buiten de hoofd-thread.
self.onmessage = async (e: MessageEvent<Req>) => {
  const { id, trips, kind = 'summary', home } = e.data
  try {
    const result = kind === 'knowledge'
      ? await (await import('../knowledge/computeKnowledge')).computeKnowledgeData(trips, home)
      : kind === 'roads'
        ? await (await import('../knowledge/computeRoads')).computeRoadsData(trips)
        : await computeSummary(trips)
    self.postMessage({ id, ok: true, result })
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}

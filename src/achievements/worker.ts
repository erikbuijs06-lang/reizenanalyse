/// <reference lib="webworker" />
import type { Trip } from '../types'
import { computeSummary } from './computeData'

// Web Worker: rekent de gebieden en tegels uit buiten de hoofd-thread.
self.onmessage = async (e: MessageEvent<{ id: number; trips: Trip[] }>) => {
  const { id, trips } = e.data
  try {
    self.postMessage({ id, ok: true, result: await computeSummary(trips) })
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}

import { db } from '../db'
import type { Trip } from '../types'
import { loadBestRoutes } from '../achievements/computeData'
import { findSummits, tilesFor, type Summit } from './peaks'

export interface PeaksData { summits: Summit[]; missingTiles: string[]; tiles: number }

const HUMAN = new Set(['walking', 'running', 'cycling'])

/** Beklommen toppen uit de opgehaalde vakken, en welke vakken nog ontbreken. Draait in de Web Worker. */
export async function computePeaksData(trips: Trip[]): Promise<PeaksData> {
  const routes = await loadBestRoutes(trips)
  const tracks = trips.filter((t) => !t.virtual && HUMAN.has(t.mode))
    .map((t) => ({ c: routes.get(t.id) ?? [], t: t.start, mode: t.mode }))
    .filter((x) => x.c.length >= 4)
  const needed = tilesFor(tracks)
  const cached = await db.peakTiles.bulkGet([...needed])
  const peaks = cached.flatMap((c) => c?.peaks ?? [])
  return { summits: findSummits(tracks, peaks), missingTiles: [...needed].filter((_, i) => !cached[i]), tiles: needed.size }
}

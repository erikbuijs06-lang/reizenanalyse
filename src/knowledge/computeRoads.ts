import { dataUrl } from '../lib/dataUrl'
import type { Trip } from '../types'
import { loadBestRoutes } from '../achievements/computeData'
import { decodeRoads, roadCoverage, type RoadCoverageResult, type RoadNet } from './motorways'

let net: Promise<RoadNet> | null = null
function loadNet(): Promise<RoadNet> {
  if (!net) {
    net = fetch(dataUrl(`roads/nl-wegen.json`)).then((r) => { if (!r.ok) throw new Error('Kon het wegennet niet laden'); return r.json() }).then(decodeRoads)
    net.catch(() => { net = null })
  }
  return net
}

/** Gemotoriseerd over de weg (geen trein, vliegtuig of boot; fietsen en lopen tellen niet als "gereden") */
const ROAD_MODES = new Set(['car', 'transit', 'other'])

/** Welke snelwegen en N-wegen je reed. Draait in de Web Worker. */
export async function computeRoadsData(trips: Trip[]): Promise<RoadCoverageResult> {
  const [routes, n] = await Promise.all([loadBestRoutes(trips), loadNet()])
  const tracks = trips.filter((t) => !t.virtual && ROAD_MODES.has(t.mode))
    .map((t) => ({ c: routes.get(t.id), t: t.start }))
    .filter((x): x is { c: number[]; t: number } => !!x.c && x.c.length >= 4)
  return roadCoverage(n, tracks)
}

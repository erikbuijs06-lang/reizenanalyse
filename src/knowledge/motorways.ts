/**
 * Snelwegen en N-wegen: welk deel van elke weg heb je al gereden?
 * Het wegennet (public/roads/nl-wegen.json) komt uit het Nationaal Wegenbestand (zie scripts/build-motorways.py).
 * Elke weg wordt in stukjes van ±50 m verdeeld; een stukje telt als gereden als een van je ritten met de auto, bus of
 * iets anders gemotoriseerds er binnen ±60 m langs kwam.
 */

export interface RoadNet { roads: { n: string; lines: number[][] }[] }

/** Zet het compacte bestand (gehele getallen, als verschillen) om naar gewone coördinaten. */
export function decodeRoads(raw: { roads: { n: string; l: number[][] }[] }): RoadNet {
  return {
    roads: raw.roads.map((r) => ({
      n: r.n,
      lines: r.l.map((d) => {
        const out: number[] = []
        let x = 0, y = 0
        for (let i = 0; i + 1 < d.length; i += 2) { x += d[i]; y += d[i + 1]; out.push(x / 1e5, y / 1e5) }
        return out
      }),
    })),
  }
}

export interface RoadCoverage { n: string; kind: 'A' | 'N'; totalM: number; seenM: number; first?: number }
export interface RoadCoverageResult {
  roads: RoadCoverage[]
  totals: Record<'A' | 'N', { totalM: number; seenM: number; roads: number; complete: number }>
  /** Lijnen om te tekenen: per weg de gereden en niet-gereden stukken (platte coördinaten) */
  lines: { n: string; seen: boolean; c: number[] }[]
}

const M_PER_DEG = 111_320
const STEP = 50
const NEAR = 60
const CELL = 0.002

/** Hoeveel van elke weg je hebt gereden. `tracks`: platte lijnen van je ritten met hun datum. */
export function roadCoverage(net: RoadNet, tracks: { c: number[]; t: number }[]): RoadCoverageResult {
  // 1. Stukjes van ±50 m langs alle wegen, in een raster om snel te zoeken
  const sx: number[] = [], sy: number[] = [], sLen: number[] = [], sRoad: number[] = []
  const seen: number[] = [] // 0 = niet gereden, anders de eerste datum
  const grid = new Map<number, number[]>()
  const key = (x: number, y: number) => Math.floor(x / CELL) * 100000 + Math.floor(y / CELL)
  const lineSamples: { road: number; idx: number[] }[] = []
  net.roads.forEach((r, ri) => {
    for (const l of r.lines) {
      const idx: number[] = []
      for (let i = 0; i + 3 < l.length; i += 2) {
        const [x0, y0, x1, y1] = [l[i], l[i + 1], l[i + 2], l[i + 3]]
        const k = Math.cos((y0 * Math.PI) / 180)
        const len = Math.hypot((x1 - x0) * k, y1 - y0) * M_PER_DEG
        const n = Math.max(1, Math.round(len / STEP))
        for (let j = 0; j < n; j++) {
          const f = (j + 0.5) / n
          const x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f
          const s = sx.length
          sx.push(x); sy.push(y); sLen.push(len / n); sRoad.push(ri); seen.push(0)
          const gk = key(x, y)
          const cell = grid.get(gk)
          if (cell) cell.push(s); else grid.set(gk, [s])
          idx.push(s)
        }
      }
      lineSamples.push({ road: ri, idx })
    }
  })

  // 2. Langs je ritten (elke ±40 m) kijken welke stukjes dichtbij liggen
  const near2 = (NEAR / M_PER_DEG) ** 2
  const visit = (x: number, y: number, t: number) => {
    const k = Math.cos((y * Math.PI) / 180)
    const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL)
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const cell = grid.get((gx + dx) * 100000 + gy + dy)
      if (!cell) continue
      for (const s of cell) {
        const ddx = (sx[s] - x) * k, ddy = sy[s] - y
        if (ddx * ddx + ddy * ddy <= near2 && (!seen[s] || t < seen[s])) seen[s] = t || 1
      }
    }
  }
  for (const { c, t } of tracks) {
    for (let i = 0; i + 3 < c.length; i += 2) {
      const [x0, y0, x1, y1] = [c[i], c[i + 1], c[i + 2], c[i + 3]]
      // Buiten Nederland (ruim) hoeven we niet te zoeken
      if ((x0 < 3 || x0 > 7.5 || y0 < 50.6 || y0 > 53.7) && (x1 < 3 || x1 > 7.5 || y1 < 50.6 || y1 > 53.7)) continue
      const k = Math.cos((y0 * Math.PI) / 180)
      const len = Math.hypot((x1 - x0) * k, y1 - y0) * M_PER_DEG
      const n = Math.min(5000, Math.max(1, Math.ceil(len / 40)))
      for (let j = 0; j <= n; j++) visit(x0 + ((x1 - x0) * j) / n, y0 + ((y1 - y0) * j) / n, t)
    }
  }

  // 3. Optellen per weg, en de lijnen opknippen in gereden en niet-gereden stukken
  const roads: RoadCoverage[] = net.roads.map((r) => ({ n: r.n, kind: r.n[0] === 'A' ? 'A' : 'N', totalM: 0, seenM: 0 }))
  for (let s = 0; s < sx.length; s++) {
    const r = roads[sRoad[s]]
    r.totalM += sLen[s]
    if (seen[s]) { r.seenM += sLen[s]; if (!r.first || seen[s] < r.first) r.first = seen[s] }
  }
  const lines: RoadCoverageResult['lines'] = []
  for (const { road, idx } of lineSamples) {
    let run: number[] = [], runSeen = false
    for (const s of idx) {
      const v = !!seen[s]
      if (run.length && v !== runSeen) { run.push(sx[s], sy[s]); if (run.length >= 4) lines.push({ n: net.roads[road].n, seen: runSeen, c: run }); run = [] }
      runSeen = v
      run.push(sx[s], sy[s])
    }
    if (run.length >= 4) lines.push({ n: net.roads[road].n, seen: runSeen, c: run })
  }
  const totals = { A: { totalM: 0, seenM: 0, roads: 0, complete: 0 }, N: { totalM: 0, seenM: 0, roads: 0, complete: 0 } }
  for (const r of roads) {
    const t = totals[r.kind]
    t.totalM += r.totalM; t.seenM += r.seenM; t.roads++
    if (r.totalM && r.seenM / r.totalM >= 0.9) t.complete++
  }
  return { roads, totals, lines }
}

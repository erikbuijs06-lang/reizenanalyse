import { dataUrl } from './dataUrl'
import { cleanPath, removeLoops } from './pathclean'

/**
 * Routeplanner over het spoor: zoekt de kortste weg tussen twee stations in het spoornetwerk
 * (public/rail/spoornet.json, gemaakt uit OpenStreetMap met scripts/build-rail.py).
 */

interface RailFile {
  nodes: number[] // x,y,x,y,… (× 100.000)
  edges: [number, number, number, number[]][] // van, naar, lengte (m), tussenpunten als verschillen
  stations: Record<string, number>
}

export interface RailNetwork {
  route(fromCode: string, toCode: string): { coords: [number, number][]; meters: number } | undefined
  hasStation(code: string): boolean
  /** Dichtstbijzijnde station (code) binnen `maxM` meter, of undefined. */
  nearestStation(lng: number, lat: number, maxM?: number): string | undefined
  /**
   * Route tussen twee willekeurige punten: beide worden gekoppeld aan het dichtstbijzijnde punt op het spoor
   * (ook halverwege een stuk lijn), binnen `maxSnapM` meter.
   */
  routeBetween(from: [number, number], to: [number, number], maxSnapM?: number): { coords: [number, number][]; meters: number } | undefined
}

/** Kleine binaire heap voor Dijkstra. */
class Heap {
  private items: [number, number][] = []
  get size() { return this.items.length }
  push(node: number, prio: number) {
    const a = this.items
    a.push([prio, node])
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p][0] <= a[i][0]) break
      ;[a[p], a[i]] = [a[i], a[p]]
      i = p
    }
  }
  pop(): [number, number] {
    const a = this.items
    const top = a[0], last = a.pop()!
    if (a.length) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1
        let m = i
        if (l < a.length && a[l][0] < a[m][0]) m = l
        if (r < a.length && a[r][0] < a[m][0]) m = r
        if (m === i) break
        ;[a[m], a[i]] = [a[i], a[m]]
        i = m
      }
    }
    return top
  }
}

export function buildRailNetwork(file: RailFile): RailNetwork {
  const n = file.nodes.length / 2
  const adj: { to: number; edge: number }[][] = Array.from({ length: n }, () => [])
  file.edges.forEach(([a, b], i) => { adj[a].push({ to: b, edge: i }); adj[b].push({ to: a, edge: i }) })
  const cache = new Map<string, ReturnType<RailNetwork['route']>>()

  const edgeCoords = (i: number, forward: boolean): [number, number][] => {
    const [a, b, , deltas] = file.edges[i]
    const pts: [number, number][] = [[file.nodes[a * 2], file.nodes[a * 2 + 1]]]
    let x = pts[0][0], y = pts[0][1]
    for (let k = 0; k < deltas.length; k += 2) { x += deltas[k]; y += deltas[k + 1]; pts.push([x, y]) }
    pts.push([file.nodes[b * 2], file.nodes[b * 2 + 1]])
    const out = pts.map(([px, py]) => [px / 1e5, py / 1e5] as [number, number])
    return forward ? out : out.reverse()
  }

  // ---- koppelen aan een willekeurig punt op het spoor ----
  const toM = (a: [number, number], b: [number, number]) => {
    const kx = 111320 * Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180)
    return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 110540)
  }
  let grid: Map<string, [number, number][]> | null = null // cel → [stuk, puntindex]
  const geom = new Map<number, [number, number][]>()
  const geomOf = (e: number) => { let g = geom.get(e); if (!g) { g = edgeCoords(e, true); geom.set(e, g) } return g }
  const CELL = 0.02
  const buildGrid = () => {
    grid = new Map()
    file.edges.forEach((_, e) => {
      const g = geomOf(e)
      // ook tussenpunten op lange rechte stukken, zodat je overal dicht bij een punt zit
      const add = (x: number, y: number, k: number) => {
        const key = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`
        const list = grid!.get(key)
        if (list) list.push([e, k]); else grid!.set(key, [[e, k]])
      }
      g.forEach(([x, y], k) => {
        add(x, y, k)
        if (k + 1 < g.length) {
          const [nx, ny] = g[k + 1]
          const steps = Math.floor(Math.hypot(nx - x, ny - y) / (CELL / 2))
          for (let s2 = 1; s2 <= steps; s2++) add(x + ((nx - x) * s2) / (steps + 1), y + ((ny - y) * s2) / (steps + 1), k + s2 / (steps + 1))
        }
      })
    })
  }
  /** Dichtstbijzijnde plek op het spoor: stuk, positie (puntindex, mag een breuk zijn) en het punt zelf. */
  const snap = (p: [number, number], maxM: number) => {
    if (!grid) buildGrid()
    const r = Math.ceil(maxM / 1500) + 1
    const cx = Math.floor(p[0] / CELL), cy = Math.floor(p[1] / CELL)
    let best: { e: number; k: number; pt: [number, number]; d: number } | undefined
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      for (const [e, k] of grid!.get(`${cx + dx},${cy + dy}`) ?? []) {
        const g = geomOf(e)
        const i = Math.floor(k), f = k - i
        const pt: [number, number] = f && i + 1 < g.length ? [g[i][0] + (g[i + 1][0] - g[i][0]) * f, g[i][1] + (g[i + 1][1] - g[i][1]) * f] : g[i]
        const d = toM(p, pt)
        if (d <= maxM && (!best || d < best.d)) best = { e, k, pt, d }
      }
    }
    return best
  }
  /** Stuk lijn van positie k tot het begin (naar vertex a) of het eind (naar vertex b), plus de lengte. */
  const partial = (e: number, k: number, pt: [number, number], toStart: boolean) => {
    const g = geomOf(e)
    const i = Math.floor(k)
    const pts: [number, number][] = toStart ? [pt, ...g.slice(0, i + 1).reverse()] : [pt, ...g.slice(i + 1)]
    let m = 0
    for (let j = 1; j < pts.length; j++) m += toM(pts[j - 1], pts[j])
    return { pts, m }
  }

  const stationList = Object.entries(file.stations).map(([code, i]) => ({ code, lng: file.nodes[i * 2] / 1e5, lat: file.nodes[i * 2 + 1] / 1e5 }))

  return {
    routeBetween(from, to, maxSnapM = 3000) {
      const A = snap(from, maxSnapM), B = snap(to, maxSnapM)
      if (!A || !B) return undefined
      if (A.e === B.e) {
        // Op hetzelfde stuk lijn: gewoon het stuk ertussen
        const g = geomOf(A.e)
        const [lo, hi] = A.k <= B.k ? [A, B] : [B, A]
        const pts: [number, number][] = [lo.pt, ...g.slice(Math.floor(lo.k) + 1, Math.floor(hi.k) + 1), hi.pt]
        const coords = A.k <= B.k ? pts : pts.reverse()
        let m = 0
        for (let j = 1; j < coords.length; j++) m += toM(coords[j - 1], coords[j])
        return { coords, meters: m }
      }
      const [aStart, aEnd] = [file.edges[A.e][0], file.edges[A.e][1]]
      const [bStart, bEnd] = [file.edges[B.e][0], file.edges[B.e][1]]
      const fromA = { [aStart]: partial(A.e, A.k, A.pt, true), [aEnd]: partial(A.e, A.k, A.pt, false) }
      const toB = { [bStart]: partial(B.e, B.k, B.pt, true), [bEnd]: partial(B.e, B.k, B.pt, false) }
      // Dijkstra met twee mogelijke vertrekpunten (beide uiteinden van het eerste stuk)
      const distTo = new Float64Array(n).fill(Infinity)
      const via = new Int32Array(n).fill(-1)
      const heap = new Heap()
      for (const v of [aStart, aEnd]) { distTo[v] = Math.min(distTo[v], fromA[v].m); heap.push(v, distTo[v]) }
      const targets = new Set([bStart, bEnd])
      let settled = 0
      while (heap.size) {
        const [d, u] = heap.pop()
        if (d > distTo[u]) continue
        if (targets.has(u) && ++settled === targets.size) break
        for (const { to: w, edge } of adj[u]) {
          if (edge === A.e || edge === B.e) continue
          const nd = d + file.edges[edge][2]
          if (nd < distTo[w]) { distTo[w] = nd; via[w] = edge; heap.push(w, nd) }
        }
      }
      let end = -1, total = Infinity
      for (const v of [bStart, bEnd]) if (distTo[v] + toB[v].m < total) { total = distTo[v] + toB[v].m; end = v }
      if (end < 0 || total === Infinity) return undefined
      const parts: [number, number][][] = []
      let v = end
      while (via[v] !== -1) {
        const e = via[v]
        const [a, b] = file.edges[e]
        const prev = a === v ? b : a
        parts.push(edgeCoords(e, a === prev))
        v = prev
      }
      const head = fromA[v].pts // van het vertrekpunt (op het spoor) naar vertex v
      const middle = parts.reverse().flatMap((p, i) => (i ? p.slice(1) : p))
      const tail = toB[end].pts.slice().reverse() // van vertex `end` naar het eindpunt
      const coords = [...head, ...middle.slice(middle.length ? 1 : 0), ...tail.slice(1)]
      return { coords, meters: total }
    },
    hasStation: (code) => code in file.stations,
    nearestStation(lng, lat, maxM = 3000) {
      let best: string | undefined, bestD = maxM
      const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110540
      for (const s of stationList) {
        const dx = (s.lng - lng) * kx, dy = (s.lat - lat) * ky
        if (Math.abs(dx) > bestD || Math.abs(dy) > bestD) continue
        const d = Math.hypot(dx, dy)
        if (d < bestD) { bestD = d; best = s.code }
      }
      return best
    },
    route(fromCode, toCode) {
      const key = fromCode < toCode ? `${fromCode}|${toCode}` : `${toCode}|${fromCode}`
      if (cache.has(key)) {
        const r = cache.get(key)
        // Opgeslagen in één richting: zo nodig omdraaien.
        return r && fromCode > toCode ? { coords: [...r.coords].reverse(), meters: r.meters } : r
      }
      const [s, t] = fromCode < toCode ? [file.stations[fromCode], file.stations[toCode]] : [file.stations[toCode], file.stations[fromCode]]
      let result: ReturnType<RailNetwork['route']>
      if (s !== undefined && t !== undefined && s !== t) {
        const distTo = new Float64Array(n).fill(Infinity)
        const via = new Int32Array(n).fill(-1) // edge waarmee we hier kwamen
        distTo[s] = 0
        const heap = new Heap()
        heap.push(s, 0)
        while (heap.size) {
          const [d, u] = heap.pop()
          if (d > distTo[u]) continue
          if (u === t) break
          for (const { to, edge } of adj[u]) {
            const nd = d + file.edges[edge][2]
            if (nd < distTo[to]) { distTo[to] = nd; via[to] = edge; heap.push(to, nd) }
          }
        }
        if (distTo[t] < Infinity) {
          const parts: [number, number][][] = []
          for (let v = t; v !== s;) {
            const e = via[v]
            const [a, b] = file.edges[e]
            const from = a === v ? b : a
            parts.push(edgeCoords(e, a === from))
            v = from
          }
          const coords = parts.reverse().flatMap((p, i) => (i ? p.slice(1) : p))
          result = { coords, meters: distTo[t] }
        }
      }
      cache.set(key, result)
      return result && fromCode > toCode ? { coords: [...result.coords].reverse(), meters: result.meters } : result
    },
  }
}

let cached: Promise<RailNetwork> | null = null
export function loadRailNetwork(): Promise<RailNetwork> {
  if (!cached) {
    cached = fetch(dataUrl(`rail/spoornet.json`))
      .then((r) => { if (!r.ok) throw new Error('Spoornet niet gevonden'); return r.json() as Promise<RailFile> })
      .then(buildRailNetwork)
    cached.catch(() => { cached = null })
  }
  return cached
}

interface RailTrip {
  id: string
  mode: string
  /** Zelf ingetekend of aangevinkt: dan is de lijn al bepaald (met jouw tussenpunten) */
  source?: string
  distanceM: number
  startLat?: number; startLng?: number; endLat?: number; endLng?: number
  ov?: { fromCode?: string; toCode?: string; missedCheckout?: boolean }
}

/** Gebied van het gedetailleerde Nederlandse spoornet (met stations). */
const NL_BOX = { s: 50.6, w: 3.2, n: 53.75, e: 7.4 }
const inNl = (lat?: number, lng?: number) => lat != null && lng != null && lat >= NL_BOX.s && lat <= NL_BOX.n && lng >= NL_BOX.w && lng <= NL_BOX.e

/** Heeft deze reis het Europese spoornet nodig (begin of eind buiten het Nederlandse netwerk)? */
export const needsEuropeRail = (t: RailTrip) => wantsRail(t) && (!inNl(t.startLat, t.startLng) || !inNl(t.endLat, t.endLng))

/** Heeft deze reis een spoorroute nodig? NS-reizen met stations, en treinreizen uit Google Tijdlijn. */
export const wantsRail = (t: RailTrip) => t.source !== 'manual' && t.source !== 'maps' && (!!(t.ov?.fromCode && t.ov.toCode) || (t.mode === 'train' && !t.ov && t.startLat != null && t.endLat != null))

/**
 * Spoorroutes (plat: lng,lat,lng,lat,…) voor:
 *  - OV-reizen met bekende begin- en eindstations (NS-export);
 *  - treinreizen uit Google Tijdlijn: via het dichtstbijzijnde station bij begin en eind (binnen 3 km).
 *    Alleen als de spoorroute ongeveer zo lang is als wat Google mat, anders klopt de koppeling niet.
 */
export function railRoutesFor(trips: RailTrip[], net: RailNetwork, europe?: RailNetwork): Map<string, number[]> {
  const out = new Map<string, number[]>()
  // Kleine haakjes (heen en terug over een zijspoor of parallel spoor bij een station) gladstrijken
  const tidy = (coords: [number, number][]) => cleanPath(removeLoops(coords)).flat()
  const fits = (meters: number, t: RailTrip) => !(t.distanceM > 0 && (meters / t.distanceM > 1.6 || meters / t.distanceM < 0.6))
  /** Via het Europese netwerk (hoofdlijnen), van punt naar punt. */
  const viaEurope = (t: RailTrip) => {
    if (!europe || t.startLat == null || t.endLat == null) return undefined
    const r = europe.routeBetween([t.startLng!, t.startLat], [t.endLng!, t.endLat!], 5000)
    return r && fits(r.meters, t) ? r : undefined
  }
  for (const t of trips) {
    if (t.ov) {
      if (!t.ov.fromCode || !t.ov.toCode || t.ov.missedCheckout) continue
      const r = net.route(t.ov.fromCode, t.ov.toCode) ?? viaEurope(t)
      if (r) out.set(t.id, tidy(r.coords))
    } else if (wantsRail(t)) {
      let r: { coords: [number, number][]; meters: number } | undefined
      if (inNl(t.startLat, t.startLng) && inNl(t.endLat, t.endLng)) {
        const a = net.nearestStation(t.startLng!, t.startLat!), b = net.nearestStation(t.endLng!, t.endLat!)
        if (a && b && a !== b) {
          const nl = net.route(a, b)
          if (nl && fits(nl.meters, t)) r = nl
        }
      }
      r ??= viaEurope(t)
      if (r) out.set(t.id, tidy(r.coords))
    }
  }
  return out
}

let cachedEurope: Promise<RailNetwork> | null = null
/** Het Europese spoornet (hoofdlijnen); alleen geladen als er treinreizen buiten Nederland zijn. */
export function loadEuropeRailNetwork(): Promise<RailNetwork> {
  if (!cachedEurope) {
    cachedEurope = fetch(dataUrl(`rail/spoornet-europa.json`))
      .then((r) => { if (!r.ok) throw new Error('Europees spoornet niet gevonden'); return r.json() as Promise<RailFile> })
      .then(buildRailNetwork)
    cachedEurope.catch(() => { cachedEurope = null })
  }
  return cachedEurope
}

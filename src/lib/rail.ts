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

  const stationList = Object.entries(file.stations).map(([code, i]) => ({ code, lng: file.nodes[i * 2] / 1e5, lat: file.nodes[i * 2 + 1] / 1e5 }))

  return {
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
    cached = fetch(`${import.meta.env.BASE_URL}rail/spoornet.json`)
      .then((r) => { if (!r.ok) throw new Error('Spoornet niet gevonden'); return r.json() as Promise<RailFile> })
      .then(buildRailNetwork)
    cached.catch(() => { cached = null })
  }
  return cached
}

interface RailTrip {
  id: string
  mode: string
  distanceM: number
  startLat?: number; startLng?: number; endLat?: number; endLng?: number
  ov?: { fromCode?: string; toCode?: string; missedCheckout?: boolean }
}

/** Heeft deze reis een spoorroute nodig? NS-reizen met stations, en treinreizen uit Google Tijdlijn. */
export const wantsRail = (t: RailTrip) => !!(t.ov?.fromCode && t.ov.toCode) || (t.mode === 'train' && !t.ov && t.startLat != null && t.endLat != null)

/**
 * Spoorroutes (plat: lng,lat,lng,lat,…) voor:
 *  - OV-reizen met bekende begin- en eindstations (NS-export);
 *  - treinreizen uit Google Tijdlijn: via het dichtstbijzijnde station bij begin en eind (binnen 3 km).
 *    Alleen als de spoorroute ongeveer zo lang is als wat Google mat, anders klopt de koppeling niet.
 */
export function railRoutesFor(trips: RailTrip[], net: RailNetwork): Map<string, number[]> {
  const out = new Map<string, number[]>()
  for (const t of trips) {
    if (t.ov) {
      if (!t.ov.fromCode || !t.ov.toCode || t.ov.missedCheckout) continue
      const r = net.route(t.ov.fromCode, t.ov.toCode)
      if (r) out.set(t.id, r.coords.flat())
    } else if (wantsRail(t)) {
      const a = net.nearestStation(t.startLng!, t.startLat!), b = net.nearestStation(t.endLng!, t.endLat!)
      if (!a || !b || a === b) continue
      const r = net.route(a, b)
      if (!r) continue
      if (t.distanceM > 0 && (r.meters / t.distanceM > 1.6 || r.meters / t.distanceM < 0.6)) continue
      out.set(t.id, r.coords.flat())
    }
  }
  return out
}

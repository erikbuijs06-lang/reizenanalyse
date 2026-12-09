import { dataUrl } from './dataUrl'
import { haversineM } from './geo'

type P = [number, number]

/**
 * Bootritten over het water.
 *  1. Eerst over een echte veerbootlijn (OpenStreetMap, public/water/veerboten.json), zoals Google Maps die tekent.
 *  2. Anders de kortste weg over zee op een raster van land en water (public/water/zee.json, ±2,5 km per vakje),
 *     daarna strakgetrokken tot rechte stukken.
 */

export interface SeaMask { w0: number; s0: number; n0: number; res: number; W: number; H: number; land: Uint8Array; comp?: Int32Array; ocean?: number }

export function decodeSeaMask(raw: { bbox: [number, number, number, number]; res: number; w: number; h: number; rows: number[][] }): SeaMask {
  const { w: W, h: H, res } = raw
  const land = new Uint8Array(W * H)
  raw.rows.forEach((runs, y) => {
    let x = 0, v = 0
    for (const n of runs) { if (v) land.fill(1, y * W + x, y * W + x + n); x += n; v ^= 1 }
  })
  return { w0: raw.bbox[0], s0: raw.bbox[1], n0: raw.bbox[3], res, W, H, land }
}

let maskP: Promise<SeaMask> | null = null
export function loadSeaMask(): Promise<SeaMask> {
  if (!maskP) {
    maskP = fetch(dataUrl('water/zee.json')).then((r) => { if (!r.ok) throw new Error('Zeekaart niet gevonden'); return r.json() }).then(decodeSeaMask)
    maskP.catch(() => { maskP = null })
  }
  return maskP
}

/** Kleine binaire heap op prioriteit. */
class Heap {
  private k: number[] = []; private p: number[] = []
  get size() { return this.k.length }
  push(key: number, pri: number) {
    const { k, p } = this
    let i = k.length; k.push(key); p.push(pri)
    while (i > 0) { const j = (i - 1) >> 1; if (p[j] <= pri) break; k[i] = k[j]; p[i] = p[j]; i = j }
    k[i] = key; p[i] = pri
  }
  pop(): number {
    const { k, p } = this
    const top = k[0], lk = k.pop()!, lp = p.pop()!
    if (k.length) {
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= k.length) break
        if (c + 1 < k.length && p[c + 1] < p[c]) c++
        if (p[c] >= lp) break
        k[i] = k[c]; p[i] = p[c]; i = c
      }
      k[i] = lk; p[i] = lp
    }
    return top
  }
}

/** Samenhangende stukken water nummeren (eenmalig); het grootste is de open zee. */
function components(m: SeaMask) {
  if (m.comp) return
  const comp = new Int32Array(m.W * m.H).fill(-1)
  const sizes: number[] = []
  const stack = new Int32Array(m.W * m.H)
  for (let i = 0; i < comp.length; i++) {
    if (m.land[i] || comp[i] >= 0) continue
    const id = sizes.length
    let top = 0, size = 0
    stack[top++] = i; comp[i] = id
    while (top) {
      const c = stack[--top]; size++
      const x = c % m.W, y = (c - x) / m.W
      if (x > 0 && !m.land[c - 1] && comp[c - 1] < 0) { comp[c - 1] = id; stack[top++] = c - 1 }
      if (x < m.W - 1 && !m.land[c + 1] && comp[c + 1] < 0) { comp[c + 1] = id; stack[top++] = c + 1 }
      if (y > 0 && !m.land[c - m.W] && comp[c - m.W] < 0) { comp[c - m.W] = id; stack[top++] = c - m.W }
      if (y < m.H - 1 && !m.land[c + m.W] && comp[c + m.W] < 0) { comp[c + m.W] = id; stack[top++] = c + m.W }
    }
    sizes.push(size)
  }
  m.comp = comp
  m.ocean = sizes.indexOf(Math.max(...sizes))
}

/** Kortste route over het water tussen twee punten, of undefined (buiten de kaart, of geen verbinding over water). */
export function seaRouteOn(m: SeaMask, a: P, b: P, maxExpand = 4_000_000): P[] | undefined {
  const toCell = (p: P) => [Math.floor((p[0] - m.w0) / m.res), Math.floor((m.n0 - p[1]) / m.res)] as const
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < m.W && y < m.H
  const water = (x: number, y: number) => inside(x, y) && !m.land[y * m.W + x]
  components(m)
  // Havens liggen vaak net "op land" in het raster: dichtstbijzijnde watervakje zoeken (eventueel alleen in stuk `want`)
  const snap = (p: P, maxR: number, want?: number): number | undefined => {
    const [cx, cy] = toCell(p)
    for (let r = 0; r <= maxR; r++)
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && water(cx + dx, cy + dy) && (want === undefined || m.comp![(cy + dy) * m.W + cx + dx] === want))
          return (cy + dy) * m.W + cx + dx
    return undefined
  }
  let start = snap(a, 10), goal = snap(b, 10)
  // In verschillende stukken water (bijv. een haven achter eilanden, die op dit raster dicht zit): via open zee
  if (start !== undefined && goal !== undefined && m.comp![start] !== m.comp![goal]) {
    if (m.comp![start] !== m.ocean) start = snap(a, 24, m.ocean)
    if (m.comp![goal!] !== m.ocean) goal = snap(b, 24, m.ocean)
  }
  if (start === undefined || goal === undefined || m.comp![start] !== m.comp![goal]) return undefined
  const gx = goal % m.W, gy = Math.floor(goal / m.W)
  const kx = (y: number) => Math.cos(((m.n0 - (y + 0.5) * m.res) * Math.PI) / 180)
  const h = (x: number, y: number) => { const dx = Math.abs(x - gx) * kx(y), dy = Math.abs(y - gy); return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy) }
  const g = new Map<number, number>([[start, 0]])
  const from = new Map<number, number>()
  const open = new Heap()
  open.push(start, h(start % m.W, Math.floor(start / m.W)))
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
  let n = 0, found = false
  while (open.size) {
    const cur = open.pop()
    if (cur === goal) { found = true; break }
    if (++n > maxExpand) break
    const x = cur % m.W, y = Math.floor(cur / m.W), gc = g.get(cur)!
    const k = kx(y)
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy
      if (!water(nx, ny)) continue
      // Niet schuin "tussen" twee landvakjes door glippen
      if (dx && dy && !water(x + dx, y) && !water(x, y + dy)) continue
      const nk = ny * m.W + nx
      const cost = gc + Math.hypot(dx * k, dy)
      if (cost < (g.get(nk) ?? Infinity)) { g.set(nk, cost); from.set(nk, cur); open.push(nk, cost + h(nx, ny) * 1.05) }
    }
  }
  if (!found) return undefined
  const cells: number[] = [goal]
  while (cells[cells.length - 1] !== start) cells.push(from.get(cells[cells.length - 1])!)
  cells.reverse()
  // Strak trekken: steeds zo ver mogelijk in een rechte lijn over water
  const clear = (c1: number, c2: number) => {
    let x0 = c1 % m.W, y0 = Math.floor(c1 / m.W)
    const x1 = c2 % m.W, y1 = Math.floor(c2 / m.W)
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    for (;;) {
      if (!water(x0, y0)) return false
      if (x0 === x1 && y0 === y1) return true
      const e2 = 2 * err
      if (e2 >= dy) { err += dy; x0 += sx }
      if (e2 <= dx) { err += dx; y0 += sy }
    }
  }
  const keep = [cells[0]]
  let i = 0
  while (i < cells.length - 1) {
    let j = cells.length - 1
    while (j > i + 1 && !clear(cells[i], cells[j])) j--
    keep.push(cells[j]); i = j
  }
  const center = (c: number): P => [m.w0 + ((c % m.W) + 0.5) * m.res, m.n0 - (Math.floor(c / m.W) + 0.5) * m.res]
  return [a, ...keep.map(center), b]
}

let ferryP: Promise<import('./rail').RailNetwork | undefined> | null = null
function loadFerries() {
  if (!ferryP) {
    ferryP = Promise.all([import('./rail'), fetch(dataUrl('water/veerboten.json'))])
      .then(async ([rail, r]) => (r.ok ? rail.buildRailNetwork(await r.json()) : undefined))
      .catch(() => undefined)
  }
  return ferryP
}

const lengthM = (c: P[]) => c.reduce((s, p, i) => (i ? s + haversineM(c[i - 1][1], c[i - 1][0], p[1], p[0]) : 0), 0)

/** Bootrit van a naar b: over een veerbootlijn als die er is, anders over zee. Undefined als beide niet lukken. */
export async function waterRoute(a: P, b: P): Promise<P[] | undefined> {
  const direct = haversineM(a[1], a[0], b[1], b[0])
  const ferries = await loadFerries()
  const f = ferries?.routeBetween(a, b, 8000)
  // Alleen als het ongeveer de goede kant op gaat (niet via een omweg langs andere lijnen)
  if (f && f.coords.length > 1 && f.meters < direct * 2 + 20000) {
    const near = (p: P, q: P) => haversineM(p[1], p[0], q[1], q[0]) < 200
    return [...(near(a, f.coords[0]) ? [] : [a]), ...f.coords, ...(near(b, f.coords[f.coords.length - 1]) ? [] : [b])]
  }
  const sea = seaRouteOn(await loadSeaMask(), a, b)
  return sea && lengthM(sea) < direct * 4 ? sea : undefined
}

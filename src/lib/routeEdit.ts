import { haversineM } from './geo'

type P = [number, number]
const d = (a: P, b: P) => haversineM(a[1], a[0], b[1], b[0])

/** Afstand (m) van punt p tot het lijnstuk a-b (plat benaderd, prima voor korte stukken). */
function segDist(p: P, a: P, b: P) {
  const k = Math.cos((p[1] * Math.PI) / 180)
  const ax = a[0] * k, ay = a[1], bx = b[0] * k, by = b[1], px = p[0] * k, py = p[1]
  const dx = bx - ax, dy = by - ay
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0
  return d(p, [(ax + t * dx) / k, ay + t * dy])
}

/**
 * Een handvol punten uit een lange route om mee te slepen: de belangrijkste bochten (Douglas-Peucker),
 * met begin en eind. Geeft de indexen in de lijn terug, zodat de stukken ertussen ongewijzigd blijven.
 */
export function pickWaypoints(line: P[], max = 12): number[] {
  if (line.length <= 2) return line.map((_, i) => i)
  const keep = new Set([0, line.length - 1])
  // Telkens het punt dat het verst van de huidige vereenvoudiging ligt erbij, tot het maximum
  while (keep.size < Math.min(max, line.length)) {
    const idx = [...keep].sort((a, b) => a - b)
    let best = -1, bestD = 0
    for (let s = 0; s + 1 < idx.length; s++) {
      const a = idx[s], b = idx[s + 1]
      for (let i = a + 1; i < b; i++) { const dd = segDist(line[i], line[a], line[b]); if (dd > bestD) { bestD = dd; best = i } }
    }
    if (best < 0 || bestD < 25) break // verder is het al recht genoeg
    keep.add(best)
  }
  return [...keep].sort((a, b) => a - b)
}

/** Waar een nieuw tussenpunt hoort: tussen de twee punten waarbij de omweg het kleinst is. */
export function insertIndex(points: P[], p: P): number {
  if (points.length < 2) return points.length
  let best = 1, bestExtra = Infinity
  for (let i = 1; i < points.length; i++) {
    const extra = d(points[i - 1], p) + d(p, points[i]) - d(points[i - 1], points[i])
    if (extra < bestExtra) { bestExtra = extra; best = i }
  }
  // Ligt het punt voorbij het begin of eind (en niet ertussen)? Dan ervoor of erachter
  const toStart = d(p, points[0]), toEnd = d(p, points[points.length - 1])
  if (bestExtra > Math.min(toStart, toEnd) * 1.5) return toStart < toEnd ? 0 : points.length
  return best
}

/** De lijn opdelen in stukken tussen de gekozen punten (stuk i loopt van punt i-1 naar punt i). */
export function splitAt(line: P[], idx: number[]): P[][] {
  const out: P[][] = [[line[idx[0]]]]
  for (let s = 1; s < idx.length; s++) out.push(line.slice(idx[s - 1], idx[s] + 1))
  return out
}

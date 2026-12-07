import { flatten, haversineM, unflatten } from './geo'

type P = [number, number]
const d = (a: P, b: P) => haversineM(a[1], a[0], b[1], b[0])

/**
 * Haalt uitschieters uit een reeks GPS-punten (Google Tijdlijn heeft er soms een paar).
 * Een punt is een uitschieter als het ver van beide buren ligt, terwijl die buren zelf dicht bij elkaar
 * liggen: één verdwaald punt. (Bij een echte rondrit liggen de punten rond het keerpunt verder uit elkaar.)
 */
export function cleanPath(points: P[]): P[] {
  let pts = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1])
  for (let pass = 0; pass < 6 && pts.length > 2; pass++) {
    const out: P[] = [pts[0]]
    let removed = false
    for (let i = 1; i < pts.length - 1; i++) {
      const a = out[out.length - 1], b = pts[i], c = pts[i + 1]
      const ab = d(a, b), bc = d(b, c), ac = d(a, c)
      if (ab > 800 && bc > 800 && ac < 0.25 * Math.min(ab, bc)) { removed = true; continue }
      out.push(b)
    }
    out.push(pts[pts.length - 1])
    pts = out
    if (!removed) break
  }
  return pts
}

export const cleanFlat = (flat: number[]) => flatten(cleanPath(unflatten(flat)))

export function pathLengthM(points: P[]): number {
  let s = 0
  for (let i = 1; i < points.length; i++) s += d(points[i - 1], points[i])
  return s
}

/**
 * Knipt kleine heen-en-terug-lusjes uit een route: komt de lijn binnen `gapM` meter terug bij een eerder punt,
 * na een omweg van meer dan `minLoopM`, dan wordt het stuk ertussen weggelaten.
 * (Bijv. een spoorroute die bij een knooppunt even een zijlijn of parallel spoor op en weer terug gaat.)
 */
export function removeLoops(points: P[], gapM = 150, minLoopM = 500, window = 80): P[] {
  if (points.length < 4) return points
  const cum = [0]
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + d(points[i - 1], points[i]))
  const out: P[] = []
  let i = 0
  while (i < points.length) {
    out.push(points[i])
    let jump = -1
    for (let j = Math.min(points.length - 1, i + window); j >= i + 2; j--) {
      if (cum[j] - cum[i] > minLoopM && d(points[i], points[j]) < gapM) { jump = j; break }
    }
    i = jump > 0 ? jump : i + 1
  }
  return out
}

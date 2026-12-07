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

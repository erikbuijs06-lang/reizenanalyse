/** Een route als platte lijst: [lng, lat, lng, lat, …] – compact om op te slaan. */
export type FlatCoords = number[]

const R = 6371008.8 // straal van de aarde in meters

export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const toRad = Math.PI / 180
  const dLat = (lat2 - lat1) * toRad
  const dLng = (lng2 - lng1) * toRad
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

/**
 * Douglas-Peucker: haalt punten weg die nauwelijks van de lijn afwijken.
 * `toleranceDeg` ≈ 0,0001° is ongeveer 10 meter – onzichtbaar op de kaart, maar veel kleiner.
 */
export function simplify(coords: [number, number][], toleranceDeg = 0.0001): [number, number][] {
  if (coords.length <= 2) return coords
  const keep = new Uint8Array(coords.length)
  keep[0] = keep[coords.length - 1] = 1
  const stack: [number, number][] = [[0, coords.length - 1]]
  const tol2 = toleranceDeg * toleranceDeg
  while (stack.length) {
    const [a, b] = stack.pop()!
    const [ax, ay] = coords[a], [bx, by] = coords[b]
    const dx = bx - ax, dy = by - ay
    const len2 = dx * dx + dy * dy
    let maxD = -1, idx = -1
    for (let i = a + 1; i < b; i++) {
      const [px, py] = coords[i]
      let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0
      t = Math.max(0, Math.min(1, t))
      const ex = ax + t * dx - px, ey = ay + t * dy - py
      const d = ex * ex + ey * ey
      if (d > maxD) { maxD = d; idx = i }
    }
    if (maxD > tol2) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  return coords.filter((_, i) => keep[i])
}

export const flatten = (coords: [number, number][]): FlatCoords => coords.flat()

export function unflatten(flat: FlatCoords): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]])
  return out
}

/**
 * Grootcirkel tussen twee punten (de route die een vliegtuig ongeveer vliegt), als vloeiende boog.
 * Lengtegraden lopen door voorbij ±180 zodat de lijn niet over de hele kaart terugspringt.
 */
export function greatCircle(lng1: number, lat1: number, lng2: number, lat2: number, steps = 64): [number, number][] {
  const toRad = Math.PI / 180, toDeg = 180 / Math.PI
  const φ1 = lat1 * toRad, λ1 = lng1 * toRad, φ2 = lat2 * toRad, λ2 = lng2 * toRad
  const d = 2 * Math.asin(Math.sqrt(Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2))
  if (d < 1e-9) return [[lng1, lat1], [lng2, lat2]]
  const out: [number, number][] = []
  let prevLng = lng1
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const A = Math.sin((1 - f) * d) / Math.sin(d)
    const B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2)
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2)
    const z = A * Math.sin(φ1) + B * Math.sin(φ2)
    let lng = Math.atan2(y, x) * toDeg
    const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * toDeg
    while (lng - prevLng > 180) lng -= 360
    while (lng - prevLng < -180) lng += 360
    prevLng = lng
    out.push([lng, lat])
  }
  return out
}

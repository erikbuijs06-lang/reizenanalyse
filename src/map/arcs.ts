import type { Feature, FeatureCollection, LineString, Polygon } from 'geojson'
import { greatCircle, haversineM } from '../lib/geo'

/**
 * Vluchten als zwevende 3D-bogen. MapLibre kan geen lijnen in de lucht tekenen, wel blokjes met een
 * onder- en bovenkant (fill-extrusion). Langs de grootcirkel leggen we daarom smalle blokjes die op
 * steeds grotere hoogte zweven: samen vormen ze een boog.
 */
export function flightArcs(lines: Feature<LineString>[], steps = 120): FeatureCollection<Polygon> {
  const features: Feature<Polygon>[] = []
  for (const f of lines) {
    const c = f.geometry.coordinates as [number, number][]
    if (c.length < 2) continue
    const [a, b] = [c[0], c[c.length - 1]]
    const dist = haversineM(a[1], a[0], b[1], b[0])
    if (dist < 20_000) continue
    const peak = Math.min(700_000, Math.max(20_000, dist * 0.12))
    const widthM = Math.min(12_000, Math.max(1_500, dist * 0.0035))
    // Dik genoeg dat opeenvolgende blokjes elkaar overlappen: dan zie je een gladde boog in plaats van een trap
    const thick = Math.max(widthM * 0.8, ((peak * Math.PI) / steps) * 1.3)
    const pts = greatCircle(a[0], a[1], b[0], b[1], steps)
    for (let i = 0; i < steps; i++) {
      const [p, q] = [pts[i], pts[i + 1]]
      if (Math.abs(q[0] - p[0]) > 180) continue // over de datumgrens: dit stukje overslaan
      const midLat = (p[1] + q[1]) / 2
      const k = Math.cos((midLat * Math.PI) / 180) || 1e-6
      let dx = (q[0] - p[0]) * k, dy = q[1] - p[1]
      const len = Math.hypot(dx, dy) || 1
      dx /= len; dy /= len
      const w = widthM / 2 / 111_320
      const off = (pt: [number, number], s: number): [number, number] => [pt[0] - (dy * w * s) / k, pt[1] + dx * w * s]
      const h = (t: number) => peak * Math.sin(Math.PI * t)
      const mid = h((i + 0.5) / steps)
      const base = Math.max(0, mid - thick / 2)
      features.push({
        type: 'Feature',
        properties: { id: f.properties?.id, t: f.properties?.t, color: f.properties?.color, base, top: mid + thick / 2 },
        geometry: { type: 'Polygon', coordinates: [[off(p, 1), off(q, 1), off(q, -1), off(p, -1), off(p, 1)]] },
      })
    }
  }
  return { type: 'FeatureCollection', features }
}

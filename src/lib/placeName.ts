import type { Regions } from '../achievements/regions'

/** Korte plaatsnaam voor een punt: gemeente, anders provincie/staat en land. */
export function placeName(p: { lat: number; lng: number }, r: Regions) {
  const g = r.gemeenten.lookupNear(p.lng, p.lat, 0.02)
  if (g) return g.properties.name
  const a = r.admin1.lookupNear(p.lng, p.lat, 0.05)
  const c = r.countries.lookupNear(p.lng, p.lat)
  if (a && c) return `${a.properties.name}, ${c.properties.name}`
  return c?.properties.name ?? 'onbekend'
}

/**
 * Naam voor een reis: de plek waar je de meeste dagen eindigde (waar je sliep), niet het verste punt.
 * Heen- en terugreisdag tellen niet mee. Eigen namen (Polarsteps) gaan voor.
 */
export function journeyTitle(j: { name?: string; farthest: { lat: number; lng: number }; days: { far?: { lat: number; lng: number }; trips: { start: number; endLat?: number; endLng?: number }[] }[] }, r: Regions): string {
  if (j.name) return j.name
  const days = j.days.length > 2 ? j.days.slice(1, -1) : j.days
  const count = new Map<string, number>()
  for (const d of days) {
    const last = [...d.trips].filter((t) => t.endLat != null && t.endLng != null).sort((a, b) => b.start - a.start)[0]
    const at = last ? { lat: last.endLat!, lng: last.endLng! } : d.far
    if (!at) continue
    const name = placeName(at, r)
    if (name !== 'onbekend') count.set(name, (count.get(name) ?? 0) + 1)
  }
  const best = [...count].sort((a, b) => b[1] - a[1])[0]
  return best ? best[0] : placeName(j.farthest, r)
}

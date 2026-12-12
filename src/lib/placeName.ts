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

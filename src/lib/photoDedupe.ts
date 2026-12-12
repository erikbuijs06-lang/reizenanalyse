import type { Photo } from '../types'

const base = (n: string) => n.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[-_ ](\d+|copy|kopie)$/, '')

/**
 * Foto's die je al hebt (bijv. dezelfde foto via Google Foto's én uit een map): zelfde moment (±2 s) en
 * dezelfde naam, of zelfde moment en vrijwel dezelfde plek (±50 m). Geeft alleen de echt nieuwe terug.
 */
export function newPhotos(incoming: Photo[], existing: Photo[]): Photo[] {
  const bySecond = new Map<number, Photo[]>()
  for (const p of existing) { const k = Math.round(p.takenAt / 1000); (bySecond.get(k) ?? bySecond.set(k, []).get(k)!).push(p) }
  return incoming.filter((p) => {
    const k = Math.round(p.takenAt / 1000)
    for (let d = -2; d <= 2; d++) for (const q of bySecond.get(k + d) ?? []) {
      if (q.id === p.id) return true // dezelfde foto opnieuw: gewoon bijwerken
      if (base(q.name) === base(p.name)) return false
      if (Math.abs(q.lat - p.lat) < 0.0005 && Math.abs(q.lng - p.lng) < 0.0007) return false
    }
    return true
  })
}

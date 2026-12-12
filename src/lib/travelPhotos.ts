import { haversineM } from './geo'

/**
 * Welke foto's zijn reisfoto's? Alles wat ver van de plek ligt waar de meeste foto's gemaakt zijn (meestal thuis).
 * Die krijgen een versie in hoge kwaliteit; de duizenden foto's van thuis niet, dat scheelt veel opslag.
 */
export function travelPhotoIds(photos: { id: string; lat: number; lng: number }[], minKm = 50): Set<string> {
  const cells = new Map<string, { n: number; lat: number; lng: number }>()
  for (const p of photos) {
    const k = `${Math.round(p.lat * 5)},${Math.round(p.lng * 5)}`
    const c = cells.get(k)
    if (c) c.n++
    else cells.set(k, { n: 1, lat: p.lat, lng: p.lng })
  }
  let home: { n: number; lat: number; lng: number } | undefined
  for (const c of cells.values()) if (!home || c.n > home.n) home = c
  // Te weinig foto's om "thuis" te herkennen: alles in hoge kwaliteit
  if (!home || photos.length < 30 || home.n < photos.length * 0.15) return new Set(photos.map((p) => p.id))
  return new Set(photos.filter((p) => haversineM(p.lat, p.lng, home.lat, home.lng) > minKm * 1000).map((p) => p.id))
}

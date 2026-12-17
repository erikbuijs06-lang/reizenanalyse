import { haversineM } from '../lib/geo'

type P = { lat: number; lng: number }

/** Afstand in km tussen gok en echte plek. */
export const distanceKm = (a: P, b: P) => haversineM(a.lat, a.lng, b.lat, b.lng) / 1000

/**
 * Hoe streng er geteld wordt: afhankelijk van hoe groot het speelgebied is. Een reis door één regio is
 * strenger dan al je reizen door Europa. Ongeveer een kwart van de diagonaal van het gebied.
 */
export function scaleKm(points: P[]): number {
  if (points.length < 2) return 5
  let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity
  for (const p of points) { s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lng); e = Math.max(e, p.lng) }
  const diag = distanceKm({ lat: s, lng: w }, { lat: n, lng: e })
  return Math.min(2500, Math.max(1, diag / 4))
}

/** Punten voor één ronde: 5000 als je er pal op zit, steeds minder hoe verder je ernaast zit. */
export function score(dKm: number, scale: number): number {
  if (dKm < scale * 0.005) return 5000
  return Math.round(5000 * Math.exp(-dKm / scale))
}

/** Afstand netjes: meters onder de kilometer. */
export const formatDistance = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : km < 10 ? `${km.toFixed(1).replace('.', ',')} km` : `${Math.round(km).toLocaleString('nl-NL')} km`)

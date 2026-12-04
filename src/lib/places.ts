import type { Visit } from '../types'

export interface Place {
  key: string
  lat: number
  lng: number
  count: number
  hours: number
  first: number
  last: number
  type?: string
}

/** Groepeert bezoeken per plek (Google place ID, of anders afgeronde coördinaten). */
export function aggregatePlaces(visits: Visit[]): Place[] {
  const m = new Map<string, Place>()
  for (const v of visits) {
    const key = v.placeId ?? `${v.lat.toFixed(4)},${v.lng.toFixed(4)}`
    const p = m.get(key) ?? { key, lat: v.lat, lng: v.lng, count: 0, hours: 0, first: v.start, last: v.start }
    p.count++
    p.hours += (v.end - v.start) / 3600000
    p.first = Math.min(p.first, v.start)
    p.last = Math.max(p.last, v.start)
    if (v.semanticType && v.semanticType !== 'UNKNOWN') p.type = v.semanticType
    m.set(key, p)
  }
  return [...m.values()]
}

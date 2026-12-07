import { describe, expect, it } from 'vitest'
import { detectJourneys } from './journeys'
import type { Trip } from './types'

const home = { lat: 52.09, lng: 5.12 } // Utrecht
const T = (d: number, lat: number, lng: number, km = 10, mode: Trip['mode'] = 'car'): Trip => ({
  id: `t${d}-${lat}`, source: 'google', mode, subtype: '', start: new Date(2025, 6, d, 10).getTime(), durationS: 600, elapsedS: 600,
  distanceM: km * 1000, startLat: lat, startLng: lng, endLat: lat, endLng: lng,
} as Trip)

describe('detectJourneys', () => {
  it('vindt een meerdaagse reis ver van huis', () => {
    const trips = [T(1, 52.1, 5.1), T(3, 50.85, 4.35, 180), T(4, 50.85, 4.36), T(5, 50.84, 4.35, 180, 'train'), T(7, 52.1, 5.1)]
    const js = detectJourneys(trips, [], home)
    expect(js).toHaveLength(1)
    expect(js[0].days.map((d) => d.key)).toEqual(['2025-07-03', '2025-07-04', '2025-07-05'])
    expect(js[0].km).toBeCloseTo(370)
    expect(js[0].modes.get('train')).toBe(180)
    expect(js[0].farthest.km).toBeGreaterThan(100)
  })
  it('telt een losse dagtocht niet als reis', () => {
    expect(detectJourneys([T(3, 50.85, 4.35)], [], home)).toHaveLength(0)
  })
  it('zonder thuis geen reizen', () => {
    expect(detectJourneys([T(3, 50.85, 4.35), T(4, 50.85, 4.35)], [], undefined)).toHaveLength(0)
  })
})

describe('guessHome', async () => {
  const { guessHome } = await import('./journeys')
  it('kiest de plek waar de meeste ritten beginnen of eindigen', () => {
    const trips = Array.from({ length: 6 }, (_, i) => T(i + 1, 52.09, 5.12)).concat([T(9, 50.85, 4.35)])
    const h = guessHome(trips)!
    expect(h.lat).toBeCloseTo(52.09, 2)
  })
})

describe('rustdagen', () => {
  it('dagen zonder gegevens breken een reis niet op', () => {
    const js = detectJourneys([T(3, 50.85, 4.35), T(6, 50.85, 4.35), T(7, 50.85, 4.35)], [], home)
    expect(js).toHaveLength(1)
    expect(js[0].days).toHaveLength(5)
  })
})

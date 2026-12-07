import { describe, expect, it } from 'vitest'
import { yearReview } from './wrapped'
import type { Trip } from './types'

const T = (y: number, m: number, d: number, h: number, km: number, mode: Trip['mode'] = 'cycling'): Trip => ({
  id: `${y}${m}${d}${h}${km}`, source: 'strava', mode, subtype: '', start: new Date(y, m, d, h).getTime(), durationS: 3600, elapsedS: 3600, distanceM: km * 1000,
} as Trip)

describe('yearReview', () => {
  const trips = [T(2024, 0, 1, 10, 50), T(2025, 2, 3, 9, 20), T(2025, 2, 3, 17, 30, 'car'), T(2025, 5, 10, 6, 100), T(2025, 5, 11, 12, 5, 'walking')]
  const r = yearReview(trips, 2025)
  it('telt het jaar op', () => {
    expect(r.trips).toBe(4)
    expect(r.km).toBe(155)
    expect(r.activeDays).toBe(3)
    expect(r.modes[0]).toEqual(['cycling', 120])
  })
  it('vindt hoogtepunten', () => {
    expect(r.longest?.distanceM).toBe(100000)
    expect(r.bestDay?.km).toBe(100)
    expect(r.busiestMonth?.month).toBe(5)
    expect(new Date(r.earliest!.start).getHours()).toBe(6)
  })
  it('vergelijkt met vorig jaar', () => {
    expect(r.vsLastYear).toBeCloseTo(210)
  })
})

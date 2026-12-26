import { describe, expect, it } from 'vitest'
import { computeAchievements } from './compute'
import { groupSeries } from './tiers'
import { howFor } from './howto'
import type { Trip } from '../types'

describe('uitleg bij prestaties', () => {
  it('elke reeks heeft uitleg', () => {
    const t = (id: string, mode: Trip['mode'], km: number): Trip => ({ id, source: 'strava', sourceId: id, mode, subtype: '', start: Date.UTC(2025, 0, 1 + Number(id)), durationS: 3600, elapsedS: 3600, distanceM: km * 1000, startLat: 52, startLng: 5, endLat: 52.1, endLng: 5.1 }) as Trip
    const trips = [t('1', 'cycling', 30), t('2', 'walking', 10), t('3', 'running', 8), t('4', 'train', 80), t('5', 'flight', 900), t('6', 'car', 60)]
    const series = groupSeries(computeAchievements({ trips }))
    const missing = series.filter((s) => !howFor(s.key)).map((s) => s.key)
    expect(missing).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { applyEdits, nextTrip } from './edits'
import type { Trip } from '../types'

const T = (id: string, start: number, km: number, extra: Partial<Trip> = {}): Trip => ({
  id, source: 'google', mode: 'car', subtype: 'Auto', start, durationS: 600, elapsedS: 600, distanceM: km * 1000,
  startLat: 52, startLng: 5, endLat: 52.1, endLng: 5.1, ...extra,
} as Trip)

const day = Date.UTC(2025, 5, 1, 9)

describe('applyEdits', () => {
  it('laat ritten ongemoeid zonder aanpassingen', () => {
    const trips = [T('a', day, 10)]
    expect(applyEdits(trips, [])).toBe(trips)
  })
  it('past vervoer en naam aan en markeert als bewerkt', () => {
    const [r] = applyEdits([T('a', day, 10)], [{ tripId: 'a', mode: 'train', name: 'Naar oma', at: 1 }])
    expect(r.mode).toBe('train')
    expect(r.name).toBe('Naar oma')
    expect(r.edited).toBe(true)
  })
  it('verbergt ritten', () => {
    expect(applyEdits([T('a', day, 10), T('b', day + 1, 5)], [{ tripId: 'a', hidden: true, at: 1 }]).map((t) => t.id)).toEqual(['b'])
  })
  it('telt samengevoegde ritten op bij de doelrit', () => {
    const a = T('a', day, 10)
    const b = T('b', day + 900_000, 5, { endLat: 53, endLng: 6 })
    const [r, ...rest] = applyEdits([a, b], [{ tripId: 'b', mergedInto: 'a', at: 1 }])
    expect(rest).toHaveLength(0)
    expect(r.distanceM).toBe(15000)
    expect(r.durationS).toBe(1200)
    expect(r.elapsedS).toBe(1500)
    expect([r.endLat, r.endLng]).toEqual([53, 6])
  })
})

describe('nextTrip', () => {
  it('vindt de eerstvolgende rit op dezelfde dag', () => {
    const a = T('a', day, 10), b = T('b', day + 3600_000, 1), c = T('c', day + 1800_000, 1)
    expect(nextTrip(a, [a, b, c])?.id).toBe('c')
    expect(nextTrip(a, [a, T('d', day + 5 * 3600_000, 1)])).toBeUndefined()
  })
})

describe('datum en route aanpassen', () => {
  it('verschuift het begin en legt een eigen route eroverheen', () => {
    const t = { id: 'a', source: 'google', sourceId: 'a', mode: 'car', subtype: 'Auto', start: 1000, durationS: 60, elapsedS: 60, distanceM: 5000 } as Trip
    const [r] = applyEdits([t], [{ tripId: 'a', start: 5000, route: [5, 52, 5.1, 52.1], distanceM: 9000, at: 1 }])
    expect(r.start).toBe(5000)
    expect(r.editedRoute).toEqual([5, 52, 5.1, 52.1])
    expect(r).toMatchObject({ distanceM: 9000, startLng: 5, endLat: 52.1, edited: true })
  })
})

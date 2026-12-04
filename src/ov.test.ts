import { describe, expect, it } from 'vitest'
import type { Trip } from './types'
import { isPeak, ovByMonth, ovRecords, ovTotals, stationStats, topRoutes } from './ov'
import { computeAchievements } from './achievements/compute'

const ns = (id: number, local: string, from: string, to: string | undefined, fromCode: string | undefined, toCode: string | undefined, eur: number, km: number, min: number, extra: Partial<Trip['ov']> = {}, mode: Trip['mode'] = 'train'): Trip => ({
  id: `ns:${id}`, source: 'ns', sourceId: String(id), mode, subtype: 'Trein', start: new Date(local).getTime(),
  durationS: min * 60, elapsedS: min * 60, distanceM: km * 1000,
  ov: { from, to, fromCode, toCode, fromCountry: fromCode ? 'NL' : undefined, toCountry: toCode ? 'NL' : undefined, costEur: eur, travelClass: '2', tariffDistance: true, ...extra },
})

const trips = [
  ns(1, '2024-01-08T08:12:00', 'Utrecht Centraal', 'Amsterdam Centraal', 'UT', 'ASD', 7.5, 39, 33),   // ma spits
  ns(2, '2024-01-08T17:30:00', 'Amsterdam Centraal', 'Utrecht Centraal', 'ASD', 'UT', 10.7, 39, 32),  // ma spits
  ns(3, '2024-01-13T05:40:00', 'Utrecht Centraal', 'Maastricht', 'UT', 'MT', 28.4, 197, 130, { travelClass: '1' }), // za, vroeg
  ns(4, '2024-02-02T23:50:00', 'Maastricht', 'Utrecht Centraal', 'MT', 'UT', 30.1, 197, 140),
  ns(5, '2024-02-03T12:00:00', 'Utrecht, Centraal Station', 'Utrecht, Neude', undefined, undefined, 1.4, 0, 12, {}, 'transit'),
  ns(6, '2024-02-04T09:00:00', 'Utrecht Centraal', undefined, 'UT', undefined, 20, 0, 0, { missedCheckout: true }),
]

describe('OV-berekeningen', () => {
  it('spits', () => {
    expect(isPeak(new Date('2024-01-08T08:12:00').getTime())).toBe(true)
    expect(isPeak(new Date('2024-01-08T12:00:00').getTime())).toBe(false)
    expect(isPeak(new Date('2024-01-13T08:00:00').getTime())).toBe(false) // zaterdag
  })
  it('totalen', () => {
    const t = ovTotals(trips)
    expect(t.trainCount).toBe(4)
    expect(t.transitCount).toBe(1)
    expect(t.trainKm).toBe(472)
    expect(t.totalCost).toBeCloseTo(98.1)
    expect(t.missedCount).toBe(1)
    expect(t.missedCost).toBe(20)
    expect(t.peakShare).toBe(0.5)
    expect(t.firstClassShare).toBe(0.25)
    expect(t.costPerKm).toBeCloseTo(76.7 / 472)
  })
  it('trajecten heen en terug samen', () => {
    const r = topRoutes(trips)
    expect(r).toHaveLength(3) // incl. de busrit
    // Gelijk aantal: het meest recent gereden traject eerst
    expect(r[0]).toMatchObject({ a: 'Maastricht', b: 'Utrecht Centraal', count: 2 })
    expect(r[1]).toMatchObject({ a: 'Amsterdam Centraal', b: 'Utrecht Centraal', count: 2 })
    expect(r[1].costEur).toBeCloseTo(18.2)
  })
  it('stations', () => {
    const s = stationStats(trips)
    expect(s[0]).toMatchObject({ name: 'Utrecht Centraal', code: 'UT', count: 5 })
  })
  it('records: vroegste en laatste check-in', () => {
    const r = ovRecords(trips)
    expect(r.earliest?.id).toBe('ns:3')
    expect(r.latest?.id).toBe('ns:4')
    expect(r.priciest?.id).toBe('ns:4')
  })
  it('per maand', () => {
    const m = ovByMonth(trips, 'count')
    expect(m.months).toEqual(['2024-01', '2024-02'])
    expect(m.train).toEqual([3, 1]) // vergeten uitcheck telt niet als rit
    expect(m.transit).toEqual([0, 1])
  })
  it('achievements', () => {
    const a = computeAchievements({ trips })
    const get = (id: string) => a.find((x) => x.id === id)!
    expect(get('stations-10').progress.current).toBe(3)
    expect(get('ov-capitals').progress.current).toBe(2) // Utrecht en Maastricht
    expect(get('ov-early').achieved).toBe(true)
    expect(get('ov-foreign').achieved).toBe(false)
    expect(get('ov-checkout').achieved).toBe(false)
  })
  it('geen OV-data: geen OV-badges', () => {
    expect(computeAchievements({ trips: [] }).some((x) => x.category === 'OV')).toBe(false)
  })
})

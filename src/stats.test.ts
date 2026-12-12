import { describe, expect, it } from 'vitest'
import type { Trip } from './types'
import { applyFilters, byMode, byPeriod, highlights, records, totals } from './stats'
import { MODE_ORDER } from './modes'

const t = (id: number, iso: string, mode: Trip['mode'], km: number, min: number, extra: Partial<Trip> = {}): Trip => ({
  id: `x:${id}`, source: 'demo', sourceId: String(id), mode, subtype: mode, start: new Date(iso).getTime(),
  durationS: min * 60, elapsedS: min * 60, distanceM: km * 1000, ...extra,
})

const trips = [
  t(1, '2023-05-01T10:00:00', 'cycling', 20, 60, { elevationGainM: 100 }),
  t(2, '2023-05-02T10:00:00', 'cycling', 50, 120, { elevationGainM: 500 }),
  t(3, '2023-05-03T10:00:00', 'running', 10, 50),
  t(4, '2024-01-15T10:00:00', 'walking', 8, 100),
  t(5, '2024-01-20T10:00:00', 'cycling', 30, 70, { virtual: true }),
]

describe('stats', () => {
  it('telt totalen op', () => {
    const r = totals(trips)
    expect(r.count).toBe(5)
    expect(r.distanceKm).toBe(118)
    expect(r.elevationM).toBe(600)
    expect(r.activeDays).toBe(5)
    // virtuele rit bespaart geen CO₂: (20+50+10+8) * 0.17
    expect(r.co2SavedKg).toBeCloseTo(88 * 0.17)
  })
  it('filtert op jaar, vervoersmiddel en virtueel', () => {
    const all = new Set(MODE_ORDER)
    expect(applyFilters(trips, { year: 2023, modes: all, includeVirtual: true })).toHaveLength(3)
    expect(applyFilters(trips, { year: null, modes: all, includeVirtual: false })).toHaveLength(4)
    expect(applyFilters(trips, { year: null, modes: new Set(['running']), includeVirtual: true })).toHaveLength(1)
  })
  it('groepeert per vervoersmiddel in vaste volgorde', () => {
    expect(byMode(trips).map((m) => [m.mode, m.distanceKm])).toEqual([['cycling', 100], ['walking', 8], ['running', 10]])
  })
  it('vult lege maanden op', () => {
    const { periods, series } = byPeriod(trips, 'month')
    expect(periods[0]).toBe('2023-05')
    expect(periods.at(-1)).toBe('2024-01')
    expect(periods).toHaveLength(9)
    expect(series.get('cycling')![0]).toBe(70)
    expect(byPeriod(trips, 'year').periods).toEqual(['2023', '2024'])
  })
  it('vindt records en reeksen', () => {
    const cyc = records(trips).find((r) => r.mode === 'cycling')!
    expect(cyc.longest?.id).toBe('x:2')
    expect(cyc.mostClimbing?.id).toBe('x:2')
    expect(cyc.fastestAvg?.id).toBe('x:5') // 30 km in 70 min
    const h = highlights(trips)
    expect(h.longestStreak).toBe(3)
    expect(h.busiest?.km).toBe(50)
  })
})

import { dedupe } from './stats'

describe('dedupe', () => {
  const strava = t(10, '2025-05-01T10:00:00Z', 'cycling', 30, 60, { source: 'strava', id: 'strava:1' })
  const googleSame = t(11, '2025-05-01T10:05:00Z', 'car', 29, 50, { source: 'google', id: 'google:1' })
  const googleOther = t(12, '2025-05-01T12:00:00Z', 'car', 20, 30, { source: 'google', id: 'google:2' })
  const googleEdge = t(13, '2025-05-01T10:55:00Z', 'walking', 1, 20, { source: 'google', id: 'google:3' })

  it('haalt Google-segmenten weg die met Strava overlappen', () => {
    const r = dedupe([strava, googleSame, googleOther, googleEdge])
    expect(r.trips.map((x) => x.id)).toEqual(['strava:1', 'google:2', 'google:3'])
    expect(r.removed).toBe(1)
  })
  it('laat alles staan zonder Strava', () => {
    expect(dedupe([googleSame, googleOther]).removed).toBe(0)
  })
  it('negeert virtuele Strava-ritten', () => {
    expect(dedupe([{ ...strava, virtual: true }, googleSame]).removed).toBe(0)
  })
})

describe('ontdubbelen met eigen ritten', async () => {
  const { dedupe } = await import('./stats')
  it('een zelf ingetekende rit gaat voor een overlappende Google-rit', () => {
    const base = { mode: 'car', subtype: '', durationS: 3600, elapsedS: 3600, distanceM: 50000 }
    const g = { ...base, id: 'g', source: 'google', start: 1_000_000 } as never
    const m = { ...base, id: 'm', source: 'manual', start: 1_000_000 + 300_000 } as never
    expect(dedupe([g, m]).trips.map((t) => t.id)).toEqual(['m'])
  })
})

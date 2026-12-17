import { describe, expect, it } from 'vitest'
import { applyJourneyEdits, detectJourneys, guessHome, journeyForRange, type Journey } from './journeys'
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

describe('reizen aanpassen', () => {
  const d = (m: number, day: number, h = 10) => new Date(2025, m, day, h).getTime()
  const trip = (id: string, t: number, km = 500): Trip => ({ id, source: 'google', sourceId: id, mode: 'car', subtype: 'Auto', start: t, durationS: 3600, elapsedS: 3600, distanceM: km * 1000, startLat: 52, startLng: 5, endLat: 45, endLng: 6 }) as Trip
  const base = (): Journey => journeyForRange('2025-07-01', d(6, 1, 0), d(6, 5, 23), [trip('heen', d(6, 1))], [], { lat: 52, lng: 5 })

  it('verlengt een reis tot de echte terugreis, twee weken later', () => {
    const trips = [trip('heen', d(6, 1)), trip('terug', d(6, 19))]
    const [r] = applyJourneyEdits([base()], [{ id: '2025-07-01', to: d(6, 19, 23), at: 1 }], trips)
    expect(r.days.length).toBe(19)
    expect(r.trips.map((t) => t.id)).toEqual(['heen', 'terug'])
    expect(r.edited).toBe(true)
  })
  it('hernoemt, verbergt en voegt eigen reizen toe', () => {
    const later = journeyForRange('2025-09-01', d(8, 1, 0), d(8, 3, 23), [], [], undefined)
    const out = applyJourneyEdits([base(), later], [
      { id: '2025-07-01', name: 'Zomer in Frankrijk', at: 1 },
      { id: '2025-09-01', hidden: true, at: 1 },
      { id: 'eigen:1', manual: true, name: 'Weekend Ardennen', from: d(9, 10, 0), to: d(9, 12, 23), at: 1 },
    ], [])
    expect(out.map((j) => j.name)).toEqual(['Weekend Ardennen', 'Zomer in Frankrijk'])
  })
  it('een herkende reis binnen een verlengde reis gaat erin op', () => {
    const ret = journeyForRange('2025-07-17', d(6, 17, 0), d(6, 19, 23), [], [], undefined)
    const out = applyJourneyEdits([ret, base()], [{ id: '2025-07-01', to: d(6, 19, 23), at: 1 }], [])
    expect(out.map((j) => j.id)).toEqual(['2025-07-01'])
  })
})

describe('guessHome', () => {
  it('valt terug op punten langs de routes als maar een paar ritten een begin- en eindpunt hebben', () => {
    const one = { id: 'x', source: 'manual', sourceId: 'x', mode: 'car', subtype: '', start: 0, durationS: 1, elapsedS: 1, distanceM: 1, startLat: 48, startLng: 2, endLat: 48.1, endLng: 2.1 } as Trip
    const pts = Array.from({ length: 20 }, () => ({ lat: 52.09, lng: 5.12 }))
    expect(guessHome([one], pts)?.lat).toBeCloseTo(52.09, 1)
  })
})

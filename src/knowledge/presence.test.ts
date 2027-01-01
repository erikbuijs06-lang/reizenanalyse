import { describe, expect, it } from 'vitest'
import { gapsBetween, presenceDays, presenceHours, type Sample } from './score'

const D = (d: number, h = 12) => new Date(2026, 6, d, h).getTime()
const base = { lng: 5, lat: 52, w: 1, human: false }

describe('dagen in een gebied', () => {
  it('een verblijf van een week telt elke dag', () => {
    const s: Sample[] = [{ ...base, mode: 'visit', t: D(1, 16), end: D(8, 10), hours: 162 }]
    expect(presenceDays(s).size).toBe(8)
  })
  it('erdoorheen rijden telt pas vanaf 2 uur, begin/eind van een rit altijd', () => {
    const car = (h: number, edge = false): Sample => ({ ...base, mode: 'car', t: D(3), hours: h, w: 0.35, ...(edge ? { edge: true } : {}) })
    expect(presenceDays([car(0.5), car(0.5)]).size).toBe(0)
    expect(presenceDays([car(1.2), car(1.0)]).size).toBe(1)
    expect(presenceDays([car(0.1, true)]).size).toBe(1)
    expect(presenceDays([{ ...base, mode: 'train', t: D(4), hours: 3, w: 0.15 }]).size).toBe(0)
  })
  it('uren tellen niet dubbel bij overlap', () => {
    const s: Sample[] = [
      { ...base, mode: 'visit', t: D(1, 10), end: D(1, 14), hours: 4 },
      { ...base, mode: 'walking', human: true, t: D(1, 11), hours: 1 },
      { ...base, mode: 'walking', human: true, t: D(1, 15), hours: 1 },
    ]
    expect(presenceHours(s)).toBeCloseTo(5)
  })
})

describe('gaten zonder gegevens', () => {
  const at = (t: number, mode: Sample['mode'], trip: string, lat = 52): Sample => ({ ...base, lat, mode, t, hours: 0.5, trip, edge: true })
  it('twee weken vakantie tussen twee vluchten telt helemaal mee', () => {
    const s = [at(D(1, 10), 'flight', 'heen'), at(D(15, 10), 'flight', 'terug')]
    const all = s.concat(gapsBetween(s).map((g) => g.stay))
    expect(presenceDays(all).size).toBe(15)
    expect(presenceHours(all) / 24).toBeCloseTo(14, 1)
  })
  it('vult dagelijkse wandelingen aan, maar geen twee losse weekenden', () => {
    const daily = Array.from({ length: 14 }, (_, i) => at(D(i + 1), 'walking', `w${i}`))
    const all = daily.concat(gapsBetween(daily).map((g) => g.stay))
    expect(presenceHours(all) / 24).toBeCloseTo(13, 1)
    expect(gapsBetween([at(D(1), 'cycling', 'a'), at(D(8), 'cycling', 'b')])).toHaveLength(0)
  })
  it('een stop elders knipt het gat, en binnen één rit is er geen gat', () => {
    const g = gapsBetween([at(D(1), 'car', 'a'), at(D(2), 'car', 'b', 48), at(D(3), 'car', 'c')])
    expect(g.every((x) => x.a.lat !== x.b.lat)).toBe(true)
    expect(gapsBetween([at(D(1, 10), 'train', 'a'), at(D(1, 14), 'train', 'a')])).toHaveLength(0)
  })
  it('een lang verblijf met een wandeling erin geeft geen gat', () => {
    const s: Sample[] = [{ ...base, mode: 'visit', t: D(1), end: D(5), hours: 96 }, at(D(2), 'walking', 'w'), at(D(5), 'car', 'c')]
    expect(gapsBetween(s)).toHaveLength(0)
  })
})

import { describe, expect, it } from 'vitest'
import { presenceDays, presenceHours, type Sample } from './score'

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

import { describe, expect, it } from 'vitest'
import type { Mode, Trip } from '../types'
import { findInsights } from './insights'

let n = 0
const trip = (d: Date, mode: Mode, km: number, extra: Partial<Trip> = {}): Trip =>
  ({ id: `t${n++}`, source: 'strava', sourceId: '', mode, subtype: '', start: d.getTime(), durationS: 3600, elapsedS: 3600, distanceM: km * 1000, ...extra }) as Trip
const now = new Date(2026, 6, 1).getTime()

describe('findInsights', () => {
  it('ziet dat je meer fietst dan vorig jaar', () => {
    const ts: Trip[] = []
    for (let i = 0; i < 25; i++) ts.push(trip(new Date(2025, 0, 5 + i * 6), 'cycling', 10))
    for (let i = 0; i < 25; i++) ts.push(trip(new Date(2026, 0, 5 + i * 6), 'cycling', 20))
    const out = findInsights(ts, now)
    expect(out.find((i) => i.key === 'trend-cycling')?.text).toMatch(/^Dit jaar fietste je 100% meer/)
  })
  it('vindt vaste ritten met een naam', () => {
    const ts: Trip[] = []
    for (let i = 0; i < 40; i++) ts.push(trip(new Date(2026, 3, 1 + (i % 28), 8), 'cycling', 8, { name: 'Naar werk', startLat: 52.09, startLng: 5.12, endLat: 52.15, endLng: 5.38 }))
    const r = findInsights(ts, now).find((i) => i.key === 'routine')
    expect(r?.text).toMatch(/Naar werk/)
  })
  it('zegt niets bij te weinig gegevens', () => {
    expect(findInsights([trip(new Date(2026, 1, 1), 'cycling', 5)], now)).toEqual([])
  })
})

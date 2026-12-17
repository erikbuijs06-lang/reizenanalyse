import { describe, expect, it } from 'vitest'
import { insertIndex, pickWaypoints, splitAt } from './routeEdit'

type P = [number, number]
// Een L-vormige route: eerst naar het oosten, dan naar het noorden
const line: P[] = [...Array.from({ length: 50 }, (_, i) => [5 + i * 0.002, 52] as P), ...Array.from({ length: 50 }, (_, i) => [5.1, 52 + (i + 1) * 0.002] as P)]

describe('route bewerken', () => {
  it('kiest begin, eind en de bocht', () => {
    const idx = pickWaypoints(line, 12)
    expect(idx[0]).toBe(0); expect(idx[idx.length - 1]).toBe(99)
    expect(idx.some((i) => Math.abs(i - 49) <= 1)).toBe(true)
    expect(idx.length).toBeLessThan(6) // rechte stukken krijgen geen extra punten
  })
  it('stukken sluiten op elkaar aan', () => {
    const idx = pickWaypoints(line, 12)
    const parts = splitAt(line, idx)
    expect(parts.length).toBe(idx.length)
    expect(parts.slice(1).reduce((n, p) => n + p.length - 1, 1)).toBe(line.length)
  })
  it('voegt een tussenpunt op de goede plek in', () => {
    const pts: P[] = [[5, 52], [5.1, 52], [5.1, 52.1]]
    expect(insertIndex(pts, [5.05, 52.001])).toBe(1)
    expect(insertIndex(pts, [5.1, 52.05])).toBe(2)
    expect(insertIndex(pts, [5.1, 52.3])).toBe(3)
  })
})

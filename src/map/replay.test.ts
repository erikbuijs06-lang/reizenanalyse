import { describe, expect, it } from 'vitest'
import { cumulative, pointAt } from './replay'

describe('replay', () => {
  const line: [number, number][] = [[5, 52], [5, 52.01], [5, 52.02]]
  const cum = cumulative(line)
  it('meet de afstand langs de lijn', () => {
    expect(cum[0]).toBe(0)
    expect(cum[2]).toBeGreaterThan(2200)
    expect(cum[2]).toBeLessThan(2250)
  })
  it('vindt het punt halverwege', () => {
    const { at, index } = pointAt(line, cum, cum[2] * 0.75)
    expect(index).toBe(1)
    expect(at[1]).toBeCloseTo(52.015, 4)
  })
  it('blijft binnen begin en eind', () => {
    expect(pointAt(line, cum, -5).at).toEqual(line[0])
    expect(pointAt(line, cum, 1e9).at).toEqual(line[2])
  })
})

import { describe, expect, it } from 'vitest'
import { flightArcs } from './arcs'

describe('flightArcs', () => {
  const flight = { type: 'Feature' as const, properties: { id: 'f', color: '#00f' }, geometry: { type: 'LineString' as const, coordinates: [[4.76, 52.31], [2.55, 49.01]] } }
  it('bouwt een boog die in het midden het hoogst is', () => {
    const fc = flightArcs([flight], 20)
    expect(fc.features).toHaveLength(20)
    const tops = fc.features.map((f) => f.properties!.top as number)
    expect(tops[10]).toBeGreaterThan(tops[0])
    expect(tops[9]).toBeGreaterThan(tops[19])
    expect(fc.features.every((f) => (f.properties!.base as number) >= 0)).toBe(true)
  })
  it('slaat heel korte vluchten over', () => {
    expect(flightArcs([{ ...flight, geometry: { ...flight.geometry, coordinates: [[5, 52], [5.01, 52]] } }]).features).toHaveLength(0)
  })
})

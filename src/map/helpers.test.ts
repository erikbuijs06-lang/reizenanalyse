import { describe, expect, it } from 'vitest'
import { fogPolygon, yearColorExpression } from './helpers'
import { pointInMultiPolygon } from '../achievements/regions'

describe('kraskaart', () => {
  const fog = fogPolygon([{ lng: 5.12, lat: 52.09 }, { lng: 5.125, lat: 52.09 }, { lng: 5.16, lat: 52.09 }, { lng: 2.35, lat: 48.86 }])
  const rings = fog.geometry.coordinates
  it('is een wereldvlak met gaten', () => {
    expect(rings[0][0]).toEqual([-180, -85])
    expect(rings.length).toBeGreaterThanOrEqual(3) // naast elkaar liggende tegels → één strook
  })
  it('mist ligt niet waar je was, wel ernaast', () => {
    const inFog = (lng: number, lat: number) => pointInMultiPolygon(lng, lat, [rings as [number, number][][]])
    expect(inFog(5.12, 52.09)).toBe(false)
    expect(inFog(2.35, 48.86)).toBe(false)
    expect(inFog(6.5, 52.5)).toBe(true)
  })
})

describe('jaarkleuren', () => {
  it('loopt van oudste naar nieuwste jaar', () => {
    const e = yearColorExpression(2020, 2026, false) as unknown[]
    expect(e[0]).toBe('interpolate')
    expect(e[3]).toBe(2020)
    expect(e.at(-2)).toBe(2026)
  })
  it('één jaar: één kleur', () => expect(typeof yearColorExpression(2024, 2024, true)).toBe('string'))
})

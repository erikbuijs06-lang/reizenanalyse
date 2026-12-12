import { describe, expect, it } from 'vitest'
import { findSummits, tileKey, tilesFor } from './peaks'

const peaks = [
  { id: 1, name: 'Puigmal', ele: 2910, lat: 42.3833, lng: 2.1167 },
  { id: 2, name: 'Ver weg', ele: 1000, lat: 42.5, lng: 2.5 },
]
describe('toppen', () => {
  it('een tocht over de top telt, een tocht ernaast niet', () => {
    const over = { c: [2.11, 42.38, 2.1167, 42.3834, 2.125, 42.39], t: 1000, mode: 'walking' }
    const s = findSummits([over, { ...over, t: 500 }], peaks)
    expect(s).toHaveLength(1)
    expect(s[0]).toMatchObject({ name: 'Puigmal', count: 2, first: 500 })
    expect(findSummits([{ c: [2.11, 42.37, 2.12, 42.372], t: 1, mode: 'walking' }], peaks)).toHaveLength(0)
  })
  it('vakken van een kwart graad', () => {
    expect(tileKey(2.1167, 42.3833)).toBe('8,169')
    expect(tilesFor([{ c: [2.11, 42.38, 2.6, 42.38] }]).size).toBe(2)
  })
})

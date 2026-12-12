import { describe, expect, it } from 'vitest'
import { suggestions, visitedAt } from './wishlist'

const pts = [{ lat: 52.09, lng: 5.12, t: 2000 }, { lat: 52.0905, lng: 5.121, t: 1000 }]
describe('verlanglijst', () => {
  it('ziet wanneer je er (binnen 1 km) was', () => {
    expect(visitedAt({ lat: 52.091, lng: 5.12 }, pts)).toBe(1000)
    expect(visitedAt({ lat: 45.97, lng: 7.66 }, pts)).toBeUndefined()
  })
  it('stelt opgezochte maar nooit bezochte plekken voor', () => {
    const items = [
      { id: '1', kind: 'search', time: 5, text: 'Lofoten', lat: 68.2, lng: 14.5, exact: true },
      { id: '2', kind: 'search', time: 6, text: 'Lofoten', lat: 68.2, lng: 14.5, exact: true },
      { id: '3', kind: 'place', time: 7, text: 'Domtoren', lat: 52.0907, lng: 5.1214, exact: true },
      { id: '4', kind: 'search', time: 8, text: 'vaag', lat: 50, lng: 5 },
    ] as never
    const s = suggestions(items, pts, [])
    expect(s.map((x) => x.name)).toEqual(['Lofoten'])
    expect(s[0].count).toBe(2)
  })
})

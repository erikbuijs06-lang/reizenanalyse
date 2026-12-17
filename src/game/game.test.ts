import { describe, expect, it } from 'vitest'
import { distanceKm, formatDistance, scaleKm, score } from './score'
import { pickPhotos, pointsAlongRoutes, streetImageNear } from './sources'
import type { Photo } from '../types'

const seeded = (s = 1) => () => { s = (s * 16807) % 2147483647; return s / 2147483647 }

describe('score', () => {
  it('pal erop: 5000, ver weg: bijna niets', () => {
    expect(score(0, 50)).toBe(5000)
    expect(score(50, 50)).toBe(Math.round(5000 / Math.E))
    expect(score(1000, 50)).toBe(0)
  })
  it('een groot gebied telt milder dan een klein', () => {
    const regio = scaleKm([{ lat: 41.9, lng: 2.7 }, { lat: 42.1, lng: 3.0 }])
    const europa = scaleKm([{ lat: 41.9, lng: 2.7 }, { lat: 60.4, lng: 5.3 }])
    expect(europa).toBeGreaterThan(regio * 10)
  })
  it('afstand en weergave', () => {
    expect(distanceKm({ lat: 52, lng: 5 }, { lat: 52, lng: 5 })).toBe(0)
    expect(formatDistance(0.4)).toBe('400 m')
    expect(formatDistance(2.25)).toBe('2,3 km')
  })
})

describe('bronnen', () => {
  it('kiest foto’s op verschillende plekken', () => {
    const ph = (id: string, lat: number): Photo => ({ id, lat, lng: 5, takenAt: 0, hasThumb: true, name: id, source: 'photos' }) as unknown as Photo
    const out = pickPhotos([ph('a', 52), ph('b', 52.0001), ph('c', 53), ph('d', 54)], 3, seeded(3))
    expect(new Set(out.map((p) => Math.round(p.lat))).size).toBe(3)
  })
  it('punten liggen op de route', () => {
    const pts = pointsAlongRoutes([{ tripId: 'r', start: 1, flat: [5, 52, 5.1, 52] }], 20, seeded(7))
    expect(pts).toHaveLength(20)
    for (const p of pts) { expect(p.lat).toBeCloseTo(52, 6); expect(p.lng).toBeGreaterThanOrEqual(5); expect(p.lng).toBeLessThanOrEqual(5.1) }
  })
  it('leest een Panoramax-antwoord', async () => {
    const fake = (async () => new Response(JSON.stringify({ features: [
      { id: 'ver', geometry: { coordinates: [5.2, 52.2] }, assets: { sd: { href: 'v.jpg' } }, properties: {} },
      { id: 'dichtbij', geometry: { coordinates: [5.1001, 52.1] }, assets: { hd: { href: 'h.jpg' }, sd: { href: 's.jpg' }, thumb: { href: 't.jpg' } },
        properties: { 'pers:interior_orientation': { field_of_view: 360 }, 'view:azimuth': 90, datetime: '2025-07-01T10:00:00Z' } },
    ] }))) as unknown as typeof fetch
    const img = await streetImageNear(5.1, 52.1, 120, fake)
    expect(img).toMatchObject({ id: 'dichtbij', url: 's.jpg', pano: true, heading: 90 })
  })
})

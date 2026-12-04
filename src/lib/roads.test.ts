import { describe, expect, it } from 'vitest'
import type { Trip } from '../types'
import { needsRoad, plausible, RateLimited, roadFor, routeUrl, waypoints } from './roads'

const trip = (extra: Partial<Trip> = {}): Trip => ({
  id: 'google:1', source: 'google', sourceId: '1', mode: 'car', subtype: 'Auto', start: 0, durationS: 1800, elapsedS: 1800,
  distanceM: 40000, startLat: 52.09, startLng: 5.12, endLat: 52.37, endLng: 4.90, ...extra,
})

const fakeFetch = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('welke ritten', () => {
  it('auto, fiets en lopen uit Google, niet te kort', () => {
    expect(needsRoad(trip())).toBe(true)
    expect(needsRoad(trip({ mode: 'cycling' }))).toBe(true)
    expect(needsRoad(trip({ mode: 'train' }))).toBe(false)
    expect(needsRoad(trip({ source: 'strava' }))).toBe(false) // die heeft al GPS
    expect(needsRoad(trip({ distanceM: 200 }))).toBe(false)
    expect(needsRoad(trip({ endLat: undefined }))).toBe(false)
  })
})

describe('tussenpunten', () => {
  it('begin, tussenpunten en eind; dicht bij elkaar wordt overgeslagen', () => {
    const w = waypoints(trip(), [5.12, 52.0901, 5.05, 52.2, 5.0, 52.3])
    expect(w[0]).toEqual([5.12, 52.09])
    expect(w.at(-1)).toEqual([4.90, 52.37])
    expect(w).toHaveLength(4) // 5.12/52.0901 ligt te dicht bij het begin
  })
  it('hoogstens 20 punten', () => {
    const many = Array.from({ length: 200 }, (_, i) => [5.12 - i * 0.001, 52.09 + i * 0.0014]).flat()
    const w = waypoints(trip(), many)
    expect(w).toHaveLength(20)
    expect(w[0]).toEqual([5.12, 52.09])
    expect(w.at(-1)).toEqual([4.90, 52.37])
  })
  it('url met het juiste profiel', () => {
    expect(routeUrl('routed-bike', [[5.1, 52.1], [5.2, 52.2]])).toBe('https://routing.openstreetmap.de/routed-bike/route/v1/driving/5.10000,52.10000;5.20000,52.20000?overview=full&geometries=geojson&continue_straight=false')
  })
})

describe('resultaat', () => {
  it('geloofwaardigheid t.o.v. de gemeten afstand', () => {
    expect(plausible(45000, 40000)).toBe(true)
    expect(plausible(90000, 40000)).toBe(false)
    expect(plausible(10000, 40000)).toBe(false)
    expect(plausible(5000, 0)).toBe(true)
  })
  it('bewaart de weg als het klopt', async () => {
    const coords = Array.from({ length: 50 }, (_, i) => [5.12 - i * 0.0045, 52.09 + i * 0.0057])
    const r = await roadFor(trip(), undefined, fakeFetch({ code: 'Ok', routes: [{ distance: 46000, geometry: { coordinates: coords } }] }))
    expect(r.status).toBe('ok')
    expect(r.profile).toBe('routed-car')
    expect(r.distanceM).toBe(46000)
    expect(r.coords!.length).toBeGreaterThanOrEqual(4)
  })
  it('weigert een onzinnige weg', async () => {
    const r = await roadFor(trip(), undefined, fakeFetch({ code: 'Ok', routes: [{ distance: 150000, geometry: { coordinates: [[5, 52], [4, 51]] } }] }))
    expect(r.status).toBe('failed')
  })
  it('geen weg gevonden', async () => {
    expect((await roadFor(trip(), undefined, fakeFetch({ code: 'NoRoute' }))).status).toBe('failed')
  })
  it('te druk: opnieuw proberen in plaats van opgeven', async () => {
    await expect(roadFor(trip(), undefined, fakeFetch({}, 429))).rejects.toBeInstanceOf(RateLimited)
  })
})

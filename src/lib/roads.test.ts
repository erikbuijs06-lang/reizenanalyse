import { describe, expect, it } from 'vitest'
import type { Trip } from '../types'
import { needsRoad, plausible, plausibleRelaxed, profileBySpeed, RateLimited, roadFor, routeUrl, waypoints, ROAD_VERSION } from './roads'

const trip = (extra: Partial<Trip> = {}): Trip => ({
  id: 'google:1', source: 'google', sourceId: '1', mode: 'car', subtype: 'Auto', start: 0, durationS: 1800, elapsedS: 1800,
  distanceM: 40000, startLat: 52.09, startLng: 5.12, endLat: 52.37, endLng: 4.90, ...extra,
})

const fakeFetch = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('welke ritten', () => {
  it('alles over land uit Google, niet te kort', () => {
    expect(needsRoad(trip())).toBe(true)
    expect(needsRoad(trip({ mode: 'cycling' }))).toBe(true)
    expect(needsRoad(trip({ mode: 'transit' }))).toBe(true)
    expect(needsRoad(trip({ mode: 'other' }))).toBe(true)
    expect(needsRoad(trip({ mode: 'train' }))).toBe(false)
    expect(needsRoad(trip({ mode: 'flight' }))).toBe(false)
    expect(needsRoad(trip({ mode: 'water' }))).toBe(false)
    expect(needsRoad(trip({ source: 'strava' }))).toBe(false) // die heeft al GPS
    expect(needsRoad(trip({ distanceM: 200 }))).toBe(true)
    // Google meldt geen afstand (0): dan telt hemelsbreed
    expect(needsRoad(trip({ distanceM: 0 }))).toBe(true)
    expect(needsRoad(trip({ distanceM: 0, endLat: 52.0905, endLng: 5.1205 }))).toBe(false) // nog geen 100 m
    // Rondrit: begin en eind op dezelfde plek, geen afstand, maar de GPS-punten gaan 20 km weg
    const round = trip({ distanceM: 0, endLat: 52.09, endLng: 5.12 })
    expect(needsRoad(round, [5.2, 52.15, 5.3, 52.0])).toBe(true)
    expect(needsRoad(trip({ endLat: undefined }))).toBe(false)
  })
  it('profiel op basis van snelheid', () => {
    const near = { endLat: 52.12, endLng: 5.15 } // ±4 km hemelsbreed
    expect(profileBySpeed(trip({ ...near, distanceM: 4000, durationS: 3600 }))).toBe('routed-foot')
    expect(profileBySpeed(trip({ ...near, distanceM: 15000, durationS: 3600 }))).toBe('routed-bike')
    expect(profileBySpeed(trip({ distanceM: 60000, durationS: 3600 }))).toBe('routed-car')
    // Google zegt 4 km, maar begin en eind liggen 36 km uit elkaar: dan klopt Google niet en telt de lijn
    expect(profileBySpeed(trip({ distanceM: 4000, durationS: 3600 }))).toBe('routed-car')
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
    expect(plausible(60000, 40000)).toBe(false)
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
  it('weigert een onzinnige weg, ook na alle pogingen', async () => {
    const r = await roadFor(trip(), undefined, fakeFetch({ code: 'Ok', routes: [{ distance: 150000, geometry: { coordinates: [[5, 52], [4, 51]] } }] }))
    expect(r.status).toBe('failed')
    expect(r.v).toBe(ROAD_VERSION)
  })
  it('geen weg gevonden', async () => {
    expect((await roadFor(trip(), undefined, fakeFetch({ code: 'NoRoute' }))).status).toBe('failed')
  })
  it('ruimere controle', () => {
    const t = trip() // hemelsbreed ±36 km, Google zegt 40 km
    expect(plausibleRelaxed(85000, t)).toBe(true) // Google kan flink mis zitten
    expect(plausibleRelaxed(120000, t)).toBe(false) // meer dan 3× hemelsbreed: onzin
    expect(plausibleRelaxed(12000, t)).toBe(false) // korter dan hemelsbreed kan niet
  })
  it('tussenpunt ver van de weg: door naar begin-eind', async () => {
    const asked: string[] = []
    const line = { coordinates: Array.from({ length: 20 }, (_, i) => [5.12 - i * 0.011, 52.09 + i * 0.0147]) }
    const fetcher = (async (url: string) => {
      asked.push(url)
      const viaPoint = url.split('/driving/')[1].split('?')[0].split(';').length > 2
      return new Response(JSON.stringify({ code: 'Ok', routes: [{ distance: 41000, geometry: line }], waypoints: viaPoint ? [{ distance: 5 }, { distance: 2600 }, { distance: 8 }] : [{ distance: 5 }, { distance: 8 }] }))
    }) as unknown as typeof fetch
    // Tussenpunt 2,6 km van de weg: beide tussenpunt-pogingen afgekeurd, begin-eind lukt
    const r = await roadFor(trip(), [5.02, 52.24], fetcher)
    expect(asked).toHaveLength(3)
    expect(r.method).toBe('begin-eind')
  })
  it('een duidelijke uitschieter wordt vooraf weggehaald', async () => {
    const asked: string[] = []
    const line = { coordinates: Array.from({ length: 20 }, (_, i) => [5.12 - i * 0.011, 52.09 + i * 0.0147]) }
    const fetcher = (async (url: string) => { asked.push(url); return new Response(JSON.stringify({ code: 'Ok', routes: [{ distance: 41000, geometry: line }] })) }) as unknown as typeof fetch
    const r = await roadFor(trip(), [5.0, 52.2, 6.5, 53.2, 4.95, 52.3], fetcher)
    expect(asked[0]).not.toContain('6.50000')
    expect(r.status).toBe('ok')
  })
  it('valt terug op begin-eind en daarna op een ander profiel', async () => {
    const asked: string[] = []
    const line = { coordinates: Array.from({ length: 20 }, (_, i) => [5.12 - i * 0.011, 52.09 + i * 0.0147]) }
    // Langs de tussenpunten: steeds een enorme omweg; begin-eind met de auto: geen route; begin-eind met de fiets: goed
    const fetcher = (async (url: string) => {
      asked.push(url)
      const viaPoints = url.split('/driving/')[1].split('?')[0].split(';').length > 2
      if (viaPoints) return new Response(JSON.stringify({ code: 'Ok', routes: [{ distance: 200000, geometry: line }] }))
      if (url.includes('routed-car')) return new Response(JSON.stringify({ code: 'NoRoute' }))
      return new Response(JSON.stringify({ code: 'Ok', routes: [{ distance: 41000, geometry: line }] }))
    }) as unknown as typeof fetch
    let pauses = 0
    // 40 km in 2 uur = 20 km/u: eigenlijk fietsen, ook al zegt Google "auto"
    const r = await roadFor(trip({ durationS: 7200 }), [5.0, 52.2, 4.95, 52.3], fetcher, undefined, async () => { pauses++ })
    expect(asked.map((u) => u.split('/')[3])).toEqual(['routed-car', 'routed-car', 'routed-bike', 'routed-car', 'routed-bike'])
    expect(asked[3].split(';')).toHaveLength(2) // alleen begin en eind
    expect(pauses).toBe(4) // tussen alle pogingen netjes gewacht
    expect(r).toMatchObject({ status: 'ok', profile: 'routed-bike', method: 'ander profiel' })
  })
  it('rondrit: alleen langs de punten, niet begin-eind', async () => {
    const asked: string[] = []
    const fetcher = (async (url: string) => { asked.push(url); return new Response(JSON.stringify({ code: 'NoRoute' })) }) as unknown as typeof fetch
    await roadFor(trip({ distanceM: 0, endLat: 52.0901, endLng: 5.1201 }), [5.2, 52.15, 5.3, 52.0], fetcher)
    expect(asked.every((u) => u.split('/driving/')[1].split('?')[0].split(';').length > 2)).toBe(true)
  })
  it('te druk: opnieuw proberen in plaats van opgeven', async () => {
    await expect(roadFor(trip(), undefined, fakeFetch({}, 429))).rejects.toBeInstanceOf(RateLimited)
  })
})

import { longestSegmentM, roadGeometry, roadStillGood } from './roads'

describe('waterdicht: op basis van de lijn zelf', () => {
  it('rit zonder begin/eind-coördinaten maar met punten doet ook mee', () => {
    const t = trip({ startLat: undefined, startLng: undefined, endLat: undefined, endLng: undefined, distanceM: 0 })
    const path = [5.12, 52.09, 5.2, 52.2, 5.3, 52.3]
    expect(roadGeometry(t, path)).toHaveLength(3)
    expect(needsRoad(t, path)).toBe(true)
    expect(needsRoad(t)).toBe(false) // zonder enige lijn niet
  })
  it('Google-afstand die veel korter is dan de lijn wordt niet vertrouwd', () => {
    expect(needsRoad(trip({ distanceM: 50 }))).toBe(true) // 50 m volgens Google, maar 36 km hemelsbreed
  })
  it('ook andere bronnen zonder GPS-lijn, maar nooit Strava of demo', () => {
    expect(needsRoad(trip({ source: 'ns', mode: 'transit' }))).toBe(true)
    expect(needsRoad(trip({ source: 'demo' }))).toBe(false)
  })
  it('langste recht stuk', () => {
    expect(longestSegmentM([[5.0, 52.0], [5.0, 52.01], [5.0, 52.2]]) / 1000).toBeCloseTo(21, 0)
  })
  it('eerder gevonden weg: alleen een enorme omweg wordt opnieuw gezocht, een lange rechte weg niet', () => {
    const t = trip()
    const dense = Array.from({ length: 100 }, (_, i) => [5.12 - i * 0.0022, 52.09 + i * 0.0028]).flat()
    expect(roadStillGood({ tripId: t.id, status: 'ok', coords: dense, distanceM: 42000, at: 0 }, t)).toBe(true)
    // Rechte weg (zoals de Afsluitdijk): na vereenvoudigen twee punten ver uit elkaar, maar wel een echte weg
    expect(roadStillGood({ tripId: t.id, status: 'ok', coords: [5.12, 52.09, 5.0, 52.2, 4.9, 52.37], distanceM: 42000, at: 0 }, t)).toBe(true)
    expect(roadStillGood({ tripId: t.id, status: 'ok', coords: dense, distanceM: 140000, at: 0 }, t)).toBe(false) // enorme omweg
  })
})

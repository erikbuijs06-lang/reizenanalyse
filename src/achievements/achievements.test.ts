import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildRegions, type Admin1Props, type RegionCollection, type CountryProps, type GemeenteProps, type ProvincieProps } from './regions'
import { collectPoints, computeTiles, lngLatToTile, maxSquare, tileToLngLat } from './points'
import { computeAchievements, extremes, summarizeRegions } from './compute'
import type { Trip } from '../types'

const load = <T,>(f: string) => JSON.parse(readFileSync(new URL(`../../public/regions/${f}`, import.meta.url), 'utf8')) as T
const regions = buildRegions(
  load<RegionCollection<CountryProps>>('landen.json'),
  load<RegionCollection<GemeenteProps>>('nl-gemeenten.json'),
  load<RegionCollection<ProvincieProps>>('nl-provincies.json'),
  load<RegionCollection<Admin1Props>>('regios-europa.json'),
)

describe('gebieden opzoeken', () => {
  it.each([
    [4.8952, 52.3702, 'Amsterdam'], [5.6909, 50.8514, 'Maastricht'], [5.1214, 52.0907, 'Utrecht'],
    [6.5665, 53.2194, 'Groningen'], [4.7950, 53.0560, 'Texel'], [5.9, 51.98, 'Arnhem'],
  ])('%f,%f ligt in gemeente %s', (lng, lat, name) => {
    expect(regions.gemeenten.lookup(lng, lat)?.properties.name).toBe(name)
  })
  it.each([
    [2.3522, 48.8566, 'FR'], [13.405, 52.52, 'DE'], [4.3517, 50.8503, 'BE'], [-74.006, 40.7128, 'US'],
    [139.69, 35.69, 'JP'], [10.75, 59.91, 'NO'], [151.21, -33.87, 'AU'],
  ])('%f,%f ligt in land %s', (lng, lat, code) => {
    expect(regions.countries.lookupNear(lng, lat)?.properties.code).toBe(code)
  })
  it('midden op de Noordzee ligt nergens', () => {
    expect(regions.countries.lookupNear(3.0, 54.5)).toBeUndefined()
  })
  it('strand van Scheveningen telt als Den Haag', () => {
    expect(regions.gemeenten.lookupNear(4.2655, 52.1125, 0.01)?.properties.name).toBe("'s-Gravenhage")
  })
})

const trip = (id: number, iso: string, mode: Trip['mode'], km: number, extra: Partial<Trip> = {}): Trip => ({
  id: `t:${id}`, source: 'strava', sourceId: String(id), mode, subtype: mode, start: Date.parse(iso),
  durationS: 3600, elapsedS: 3600, distanceM: km * 1000, ...extra,
})

describe('bezochte gebieden samenvatten', () => {
  const trips = [
    trip(1, '2024-01-01T10:00:00Z', 'cycling', 40), // Utrecht → Amsterdam (route)
    trip(2, '2024-06-01T10:00:00Z', 'flight', 1100, { startLat: 52.31, startLng: 4.76, endLat: 41.3, endLng: 2.08 }), // Schiphol → Barcelona
    trip(3, '2023-05-01T10:00:00Z', 'train', 500, { startLat: 52.37, startLng: 4.9, endLat: 48.86, endLng: 2.35 }), // Amsterdam → Parijs
  ]
  const routes = new Map([['t:1', [5.1214, 52.0907, 4.8952, 52.3702]]])
  const visits = [{ id: 'v1', source: 'google' as const, start: Date.parse('2022-08-01T10:00:00Z'), end: Date.parse('2022-08-01T12:00:00Z'), lat: 50.8514, lng: 5.6909, semanticType: 'HOME' }]
  const points = collectPoints(trips, routes, visits)
  const s = summarizeRegions(points, regions)

  it('telt gemeenten langs de route mee', () => {
    expect(s.gemeenten.has('GM0344')).toBe(true) // Utrecht
    expect(s.gemeenten.has('GM0363')).toBe(true) // Amsterdam
    expect(s.gemeenten.size).toBeGreaterThanOrEqual(4) // en wat ertussen ligt
    expect(s.gemeenten.get('GM0344')!.modes.has('cycling')).toBe(true)
  })
  it('vliegt niet "door" Frankrijk heen: alleen begin en eind tellen', () => {
    expect(s.countries.has('ES')).toBe(true)
    expect(s.countries.get('FR')!.modes.has('flight')).toBe(false)
    expect(s.countries.get('FR')!.modes.has('train')).toBe(true)
  })
  it('onthoudt de eerste keer', () => {
    expect(s.countries.get('NL')!.first).toBe(Date.parse('2022-08-01T10:00:00Z')) // Maastricht-bezoek
    expect(s.provincies.has('PV31')).toBe(true) // Limburg
    expect(s.continents.size).toBe(1)
  })
  it('vlucht zonder losse coördinaten gebruikt begin en eind van de route', () => {
    const p = collectPoints([trip(9, '2024-07-01T10:00:00Z', 'flight', 1100)], new Map([['t:9', [4.76, 52.31, 3.0, 47.0, 2.08, 41.3]]]), [])
    expect(p).toHaveLength(2)
    expect(summarizeRegions(p, regions).countries.has('ES')).toBe(true)
    expect(summarizeRegions(p, regions).countries.has('FR')).toBe(false)
  })
  it('uiterste punten en verst van huis', () => {
    const e = extremes(points, visits)
    expect(e.south!.lat).toBeCloseTo(41.3)
    expect(e.farthest!.km).toBeGreaterThan(1000) // Maastricht → Barcelona ≈ 1.100 km
  })
})

describe('tegels', () => {
  it('rekent heen en terug', () => {
    const [x, y] = lngLatToTile(5.1214, 52.0907)
    const [lng, lat] = tileToLngLat(x, y)
    expect(lng).toBeLessThanOrEqual(5.1214)
    expect(lat).toBeGreaterThanOrEqual(52.0907)
    expect(5.1214 - lng).toBeLessThan(0.03)
  })
  it('vindt het grootste vierkant', () => {
    const tiles = new Map<string, number>()
    for (let x = 10; x < 13; x++) for (let y = 20; y < 23; y++) tiles.set(`${x},${y}`, 0) // 3×3
    tiles.set('13,20', 0); tiles.set('50,50', 0)
    expect(maxSquare(tiles)).toEqual({ size: 3, x: 10, y: 20 })
  })
  it('telt alleen eigen kracht', () => {
    const routes = new Map([['t:1', [5.0, 52.0, 5.1, 52.0]], ['t:2', [6.0, 52.0, 6.5, 52.0]]])
    const r = computeTiles([trip(1, '2024-01-01T10:00:00Z', 'cycling', 7), trip(2, '2024-01-01T12:00:00Z', 'car', 35)], routes)
    expect(r.tiles.size).toBeGreaterThanOrEqual(5) // ~7 km bij ~1,5 km per tegel
    expect(r.tiles.size).toBeLessThan(10)
  })
})

describe('achievements', () => {
  const trips = [
    trip(1, '2024-01-01T10:00:00Z', 'cycling', 60),
    trip(2, '2024-02-01T10:00:00Z', 'cycling', 105, { elevationGainM: 1200 }),
    trip(3, '2024-03-01T05:30:00', 'running', 22),
    trip(4, '2024-03-02T10:00:00Z', 'virtual' as never, 500, { virtual: true }),
  ]
  const list = computeAchievements({ trips })
  const get = (id: string) => list.find((a) => a.id === id)!

  it('Centurion op de dag van de eerste 100 km-rit', () => {
    expect(get('ride-100').achievedAt).toBe(Date.parse('2024-02-01T10:00:00Z'))
    expect(get('ride-200').achieved).toBe(false)
    expect(get('ride-200').progress.current).toBe(105)
  })
  it('100 km fietsen gehaald bij de tweede rit; virtuele ritten tellen niet', () => {
    expect(get('km-cycling-100').achievedAt).toBe(Date.parse('2024-02-01T10:00:00Z'))
    expect(get('km-cycling-1000').progress.current).toBe(165)
  })
  it('halve marathon, vroege vogel en bergop', () => {
    expect(get('run-21').achieved).toBe(true)
    expect(get('early').achieved).toBe(true)
    expect(get('climb-1000').achieved).toBe(true)
    expect(get('run-42').achieved).toBe(false)
  })
  it('zonder grenzen of tegels: geen gebieden- of tegelbadges', () => {
    expect(list.some((a) => a.category === 'Gebieden' || a.category === 'Tegels')).toBe(false)
  })
})

describe('regio\'s in het buitenland', () => {
  it.each([
    [11.58, 48.14, 'DE', 'Beieren'], [7.75, 46.02, 'CH', 'Wallis'], [4.44, 50.41, 'BE', 'Henegouwen'], [4.40, 51.22, 'BE', 'Antwerpen'],
    [6.96, 50.94, 'DE', 'Noordrijn-Westfalen'], [2.35, 48.86, 'FR', 'Parijs'], [13.40, 52.52, 'DE', 'Berlijn'], [16.37, 48.21, 'AT', 'Wenen'],
  ])('%f,%f ligt in %s: %s', (lng, lat, country, name) => {
    const r = regions.admin1.lookupNear(lng, lat, 0.02)
    expect(r?.properties.country).toBe(country)
    expect(r?.properties.name).toContain(name)
  })
  it('telt bezochte regio\'s per land en badges', () => {
    const pts = [
      { lng: 11.58, lat: 48.14, t: 1 }, { lng: 13.40, lat: 52.52, t: 2 }, { lng: 4.44, lat: 50.41, t: 3 }, { lng: 2.35, lat: 48.86, t: 4 },
      { lng: 5.37, lat: 43.30, t: 5 }, // Marseille
    ]
    const s = summarizeRegions(pts, regions)
    expect([...s.admin1.values()].filter((r) => r.country === 'DE')).toHaveLength(2)
    expect(s.admin1Totals.get('DE')?.units).toBe(16)
    expect(s.admin1Totals.get('CH')?.units).toBe(26)
    expect(s.admin1Totals.get('BE')?.units).toBe(11)
    expect(s.admin1Totals.get('FR')?.groups).toBe(13)
    const a = computeAchievements({ trips: [], regions: s })
    expect(a.find((x) => x.id === 'admin1-all-DE')?.progress).toMatchObject({ current: 2, target: 16 })
    expect(a.find((x) => x.id === 'admin1-fr-regions')?.progress.current).toBe(2)
    expect(a.find((x) => x.id === 'admin1-5')?.achieved).toBe(true)
  })
})

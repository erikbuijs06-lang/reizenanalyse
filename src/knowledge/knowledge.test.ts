import { describe, expect, it } from 'vitest'
import { computeKnowledge, levelOf, samplesFrom, scoreParts, tilesInRegion, zoomFor } from './score'
import { computeProfile, PlaceIndex, builtRadiusKm, decodeWater } from './profile'
import { coverage, parseOverpass, trackCells } from './streets'
import { buildRegions } from '../achievements/regions'
import type { Trip, Visit } from '../types'

const sq = (x0: number, y0: number, x1: number, y1: number) => [[[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]] as [number, number][][][]

describe('scoreParts', () => {
  it('thuis is een local, erdoorheen rijden een doorreiziger', () => {
    const home = scoreParts({ tilesSeenWeighted: 40, tilesTotal: 50, hours: 5000, days: 700, seasons: 4, human: true, areaKm2: 100 })
    const through = scoreParts({ tilesSeenWeighted: 10, tilesTotal: 900, hours: 2, days: 1, seasons: 1, human: false, areaKm2: 357000 })
    const holiday = scoreParts({ tilesSeenWeighted: 25, tilesTotal: 900, hours: 80, days: 8, seasons: 1, human: true, areaKm2: 357000 })
    expect(home.score).toBeGreaterThanOrEqual(85)
    expect(through.score).toBeLessThan(10)
    expect(holiday.score).toBeGreaterThan(through.score)
    expect(holiday.score).toBeLessThan(40)
    expect(levelOf(home.score).title).toBe('Local')
    expect(levelOf(through.score).title).toBe('Doorreiziger')
  })
})

describe('dagen in de score', () => {
  const days = (d: number, areaKm2 = 100) => scoreParts({ tilesSeenWeighted: 1, tilesTotal: 100, hours: 1, days: d, seasons: 1, human: true, areaKm2 }).parts.days
  it('is haalbaar: een gemeente vol na 2 maanden, een groot land na een half jaar', () => {
    expect(days(0)).toBe(0)
    expect(days(14)).toBeGreaterThan(0.5)
    expect(days(14)).toBeLessThan(0.65)
    expect(days(60)).toBeCloseTo(1)
    expect(days(500)).toBe(1)
    const fr = 550000
    expect(days(14, fr)).toBeGreaterThan(0.25)
    expect(days(100, fr)).toBeLessThan(0.9)
    expect(days(183, fr)).toBe(1)
  })
})

describe('computeKnowledge', () => {
  const regions = buildRegions(
    { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { code: 'XA', name: 'Aland', continent: 'Europa' }, geometry: { type: 'MultiPolygon', coordinates: sq(10, 40, 12, 42) } }] },
    { type: 'FeatureCollection', features: [] }, { type: 'FeatureCollection', features: [] },
  )
  const trip = (id: string, mode: Trip['mode'], day: number): Trip => ({ id, source: 'strava', mode, subtype: '', start: new Date(2025, day % 12, 1 + (day % 27)).getTime(), durationS: 7200, elapsedS: 7200, distanceM: 20000 } as Trip)
  it('lopen en terugkomen telt zwaarder dan één keer erdoorheen rijden', () => {
    const walkRoutes = new Map<string, number[]>()
    const walks: Trip[] = []
    for (let d = 0; d < 30; d++) { walks.push(trip(`w${d}`, 'walking', d)); walkRoutes.set(`w${d}`, [10.5 + d * 0.01, 40.5, 10.6 + d * 0.01, 40.6]) }
    const drive = [trip('c', 'car', 1)]
    const driveRoute = new Map([['c', [10, 41, 12, 41]]])
    const k1 = computeKnowledge(samplesFrom(walks, walkRoutes, []), regions, [])
    const k2 = computeKnowledge(samplesFrom(drive, driveRoute, []), regions)
    expect(k1[0].code).toBe('XA')
    expect(k1[0].score).toBeGreaterThan(k2[0].score)
    expect(k1[0].days).toBe(30)
    expect(k2[0].tip).toMatch(/Grootste winst/)
  })
  it('twee weken vakantie met elke dag één wandeling telt als ongeveer twee weken, ook zonder geregistreerd hotel', () => {
    const route = new Map<string, number[]>()
    const walks = Array.from({ length: 14 }, (_, i) => {
      route.set(`v${i}`, [10.5, 40.5, 10.6, 40.6])
      return { ...trip(`v${i}`, 'walking', 1), start: new Date(2025, 6, 1 + i, 12).getTime() }
    })
    const [k] = computeKnowledge(samplesFrom(walks, route, []), regions)
    expect(k.days).toBe(14)
    // Zonder routepunten valt per wandeling tot een uur weg, vandaar iets onder de 13 etmalen
    expect(k.hours / 24).toBeGreaterThan(12.5)
    expect(k.hours - k.hoursGuessed).toBeLessThan(48)
  })
  it('kiest een zoom met hooguit ±1500 vakjes en telt de vakjes in het gebied', () => {
    const z = zoomFor([10, 40, 12, 42])
    const n = tilesInRegion({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: sq(10, 40, 12, 42) } }, z)
    expect(n).toBeGreaterThan(300)
    expect(n).toBeLessThanOrEqual(1500)
  })
})

describe('profiel', () => {
  const places: [number, number, number][] = [[5120, 52090, 360000], [5300, 52000, 3000]]
  it('herkent stad, dorp en natuur', () => {
    const idx = new PlaceIndex(places)
    expect(idx.classify(5.12, 52.09)).toBe('stad')
    expect(idx.classify(5.3, 52.0)).toBe('dorp')
    expect(idx.classify(5.6, 52.3)).toBe('natuur')
    expect(builtRadiusKm(1_000_000)).toBeGreaterThan(builtRadiusKm(10_000))
  })
  it('maakt een persona en cultuur-natuur-balans', () => {
    const v = (lng: number, lat: number, h: number): Visit => ({ id: `${lng}`, source: 'google', start: 0, end: h * 3.6e6, lat, lng })
    const water = decodeWater({ eu: [], world: [] })
    const city = computeProfile(samplesFrom([], new Map(), [v(5.12, 52.09, 100)]), { places, water })
    const nature = computeProfile(samplesFrom([], new Map(), [v(5.6, 52.3, 100)]), { places, water })
    expect(city.persona.title).toBe('De Stedenjager')
    expect(city.cultureNature).toBeLessThan(0)
    expect(nature.cultureNature).toBeGreaterThan(0)
  })
})

describe('straten', () => {
  const poly = sq(5, 52, 5.1, 52.1)
  it('knipt straten af bij de gemeentegrens', () => {
    const ways = parseOverpass({ elements: [{ type: 'way', geometry: [{ lat: 52.05, lon: 4.99 }, { lat: 52.05, lon: 5.02 }, { lat: 52.05, lon: 5.05 }] }] }, poly)
    expect(ways).toEqual([[5.02, 52.05, 5.05, 52.05]])
  })
  it('telt alleen het deel waar je langs kwam', () => {
    const ways = [[5.0, 52.05, 5.02, 52.05], [5.0, 52.07, 5.02, 52.07]]
    const track = trackCells([[5.0, 52.0501, 5.02, 52.0501]], [5, 52, 5.1, 52.1])
    const c = coverage(ways, track)
    expect(c.seenM / c.totalM).toBeGreaterThan(0.45)
    expect(c.seenM / c.totalM).toBeLessThan(0.55)
    expect(c.seenLines.length).toBe(1)
    expect(c.openLines.length).toBe(1)
  })
})

describe('vergelijkcode', async () => {
  const { encodeCompare, decodeCompare } = await import('./compare')
  it('heen en terug, zonder plekken', () => {
    const k = { regions: [{ id: 'land:DE', kind: 'land', name: 'Duitsland', score: 34 }, { id: 'gem:0344', kind: 'gem', name: 'Utrecht', score: 95 }], profile: { persona: { emoji: '🌲', title: 'De Woudloper' }, cultureNature: 40 }, streets: [] }
    const code = encodeCompare(k as never, 'Élise')
    expect(code.startsWith('MR1.')).toBe(true)
    const back = decodeCompare(code)
    expect(back.name).toBe('Élise')
    expect(back.r).toEqual({ 'land:DE': 34 })
    expect(() => decodeCompare('hallo')).toThrow(/MR1/)
  })
})

describe('PDOK en foutmeldingen', async () => {
  const { parsePdok, overpassError } = await import('./streets')
  it('houdt straten en fietspaden, geen snelwegen of opritten', () => {
    const f = (wegbehsrt: string, bstCode: string) => ({ properties: { wegbehsrt, bstCode }, geometry: { type: 'MultiLineString', coordinates: [[[5.1234567, 52.1], [5.2, 52.2]]] } })
    const ways = parsePdok({ features: [f('G', 'RB'), f('G', 'FP'), f('R', 'HR'), f('P', 'OPR')] })
    expect(ways).toHaveLength(2)
    expect(ways[0]).toEqual([5.123457, 52.1, 5.2, 52.2])
  })
  it('haalt de fout uit een Overpass-HTML-antwoord', () => {
    expect(overpassError('<p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 2 No such file</p>')).toMatch(/runtime error/)
    expect(overpassError('<html><head><title>504 Gateway Time-out</title></head></html>')).toBe('504 Gateway Time-out')
  })
})

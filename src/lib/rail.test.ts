import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildRailNetwork, needsEuropeRail, railRoutesFor, wantsRail } from './rail'
import { haversineM } from './geo'

const net = buildRailNetwork(JSON.parse(readFileSync(new URL('../../public/rail/spoornet.json', import.meta.url), 'utf8')))

describe('route over het spoor', () => {
  // Spoorafstanden (afgerond) zoals je ze op een spoorkaart terugvindt.
  it.each([
    ['UT', 'ASD', 39], ['GVC', 'LEDN', 15], ['GVC', 'GV', 1.6], ['UT', 'MT', 179], ['AMF', 'ES', 114], ['ZL', 'GN', 101],
    ['RTD', 'EHV', 103], ['HLM', 'LLS', 72], ['VS', 'RTD', 125], ['LW', 'GN', 55], ['HT', 'NM', 41], ['ASD', 'HDR', 79],
  ])('%s → %s is ongeveer %s km over het spoor', (a, b, km) => {
    const r = net.route(a, b)!
    expect(r.meters / 1000).toBeGreaterThan(km * 0.9)
    expect(r.meters / 1000).toBeLessThan(km * 1.1)
    expect(r.coords.length).toBeGreaterThan(5)
  })
  it('omgekeerde richting is dezelfde lijn andersom', () => {
    const heen = net.route('UT', 'ASD')!, terug = net.route('ASD', 'UT')!
    expect(terug.coords[0]).toEqual(heen.coords.at(-1))
    expect(terug.meters).toBe(heen.meters)
  })
  it('begint bij Utrecht Centraal', () => {
    const [lng, lat] = net.route('UT', 'ASD')!.coords[0]
    expect(haversineM(lat, lng, 52.0889, 5.1103)).toBeLessThan(50)
  })
  it('ook naar Antwerpen, Brussel, Aken en Keulen', () => {
    for (const code of ['ANT', 'BRUSZ', 'AC', 'KOLN']) if (net.hasStation(code)) expect(net.route('UT', code)).toBeDefined()
  })
  it('onbekende stations: geen route', () => expect(net.route('UT', 'XXXX')).toBeUndefined())
})

describe('treinreizen uit Google Tijdlijn', () => {
  const g = (extra: object) => ({ id: 'google:1', mode: 'train', distanceM: 40000, startLat: 52.0893, startLng: 5.1120, endLat: 52.3785, endLng: 4.9000, ...extra })
  it('dichtstbijzijnde station', () => {
    expect(net.nearestStation(5.1120, 52.0893)).toBe('UT')
    expect(net.nearestStation(4.9000, 52.3785)).toBe('ASD')
    expect(net.nearestStation(3.0, 54.5)).toBeUndefined() // Noordzee
  })
  it('legt een Google-treinreis over het spoor', () => {
    expect(wantsRail(g({}))).toBe(true)
    expect(wantsRail(g({ mode: 'car' }))).toBe(false)
    const r = railRoutesFor([g({})], net).get('google:1')!
    expect(r.length).toBeGreaterThan(20)
    expect(Math.abs(r[0] - 5.11)).toBeLessThan(0.01)
  })
  it('niet als de afstand van Google totaal anders is (verkeerd gekoppeld)', () => {
    expect(railRoutesFor([g({ distanceM: 10000 })], net).has('google:1')).toBe(false)
  })
  it('niet als er geen station in de buurt is', () => {
    expect(railRoutesFor([g({ startLat: 52.6, startLng: 5.3 })], net).has('google:1')).toBe(false) // IJsselmeer
  })
})

describe('route tussen willekeurige punten (Europees netwerk zonder stations)', () => {
  // Klein netwerk:  A(5,52) ——e0—— B(6,52) ——e1—— C(7,52)
  //                                   \——e2—— D(6,53)
  const q = (v: number) => Math.round(v * 1e5)
  const mini = buildRailNetwork({
    nodes: [q(5), q(52), q(6), q(52), q(7), q(52), q(6), q(53)],
    edges: [
      [0, 1, 68600, [q(0.5), 0]], // tussenpunt op 5,5
      [1, 2, 68600, []],
      [1, 3, 111000, []],
    ],
    stations: {},
  })
  it('van halverwege het ene stuk naar halverwege een ander stuk', () => {
    const r = mini.routeBetween([5.25, 52.001], [6.0005, 52.5])!
    expect(r).toBeDefined()
    expect(r.coords[0][0]).toBeCloseTo(5.25, 2)
    expect(r.coords.at(-1)![1]).toBeCloseTo(52.5, 2)
    // via knooppunt B
    expect(r.coords.some(([x, y]) => x === 6 && y === 52)).toBe(true)
    expect(r.meters / 1000).toBeGreaterThan(100)
    expect(r.meters / 1000).toBeLessThan(110)
  })
  it('op hetzelfde stuk lijn', () => {
    const r = mini.routeBetween([6.2, 52.0], [6.8, 52.0])!
    expect(r.meters / 1000).toBeCloseTo(41, 0)
    expect(r.coords[0][0]).toBeCloseTo(6.2, 2)
  })
  it('te ver van het spoor: geen route', () => {
    expect(mini.routeBetween([5.5, 51.5], [7, 52])).toBeUndefined()
  })
})

describe('treinreizen buiten Nederland', () => {
  const q = (v: number) => Math.round(v * 1e5)
  // Mini-"Europa": Berlijn (13.37,52.52) — Poznań (16.93,52.40) als één lijn
  const europe = buildRailNetwork({ nodes: [q(13.37), q(52.52), q(16.93), q(52.40)], edges: [[0, 1, 243000, [q(1.5), q(-0.05)]]], stations: {} })
  const trip = (extra: object) => ({ id: 'g', mode: 'train', distanceM: 260000, startLat: 52.521, startLng: 13.371, endLat: 52.401, endLng: 16.929, ...extra })
  it('valt buiten het Nederlandse netwerk, dus het Europese wordt gebruikt', () => {
    expect(needsEuropeRail(trip({}))).toBe(true)
    expect(needsEuropeRail({ id: 'x', mode: 'train', distanceM: 40000, startLat: 52.09, startLng: 5.11, endLat: 52.38, endLng: 4.9 })).toBe(false)
    const r = railRoutesFor([trip({})], net, europe).get('g')!
    expect(r.length).toBeGreaterThan(4)
    expect(r[0]).toBeCloseTo(13.37, 1)
  })
  it('zonder Europees netwerk: geen route (de oude lijn blijft)', () => {
    expect(railRoutesFor([trip({})], net).has('g')).toBe(false)
  })
  it('afstand moet kloppen', () => {
    expect(railRoutesFor([trip({ distanceM: 90000 })], net, europe).has('g')).toBe(false)
  })
})

describe('eigen lijnen blijven staan', async () => {
  const { wantsRail } = await import('./rail')
  it('zelf ingetekende of aangevinkte treinritten krijgen geen automatische spoorroute', () => {
    const t = { id: 'x', mode: 'train', distanceM: 50000, startLat: 52.09, startLng: 5.11, endLat: 52.37, endLng: 4.9 }
    expect(wantsRail(t)).toBe(true)
    expect(wantsRail({ ...t, source: 'manual' })).toBe(false)
    expect(wantsRail({ ...t, source: 'maps' })).toBe(false)
  })
})

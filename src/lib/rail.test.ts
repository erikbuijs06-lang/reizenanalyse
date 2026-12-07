import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildRailNetwork, railRoutesFor, wantsRail } from './rail'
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

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildRailNetwork } from './rail'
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

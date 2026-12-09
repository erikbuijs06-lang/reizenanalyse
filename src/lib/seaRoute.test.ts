import { beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { decodeSeaMask, seaRouteOn, waterRoute } from './seaRoute'
import { haversineM } from './geo'

beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = String(url).replace(/\?.*$/, '').replace(/^.*?\/((water|rail)\/)/, '$1')
    return new Response(readFileSync(new URL(`../../public/${path}`, import.meta.url)))
  })
})

const mask = decodeSeaMask(JSON.parse(readFileSync(new URL('../../public/water/zee.json', import.meta.url), 'utf8')))
const len = (c: [number, number][]) => c.reduce((s, p, i) => (i ? s + haversineM(c[i - 1][1], c[i - 1][0], p[1], p[0]) : 0), 0)
const onLand = (c: [number, number][]) => {
  // Tel tussenpunten (niet begin/eind) die midden op land liggen
  let n = 0
  for (const [x, y] of c.slice(1, -1)) {
    const cx = Math.floor((x - mask.w0) / mask.res), cy = Math.floor((mask.n0 - y) / mask.res)
    if (mask.land[cy * mask.W + cx]) n++
  }
  return n
}

describe('bootritten over water', () => {
  it('Hirtshals naar Bergen gaat over de veerbootlijn', async () => {
    const r = await waterRoute([9.9606, 57.5925], [5.3170, 60.3970])
    expect(r).toBeDefined()
    writeFileSync('/tmp/claude-0/s/613466502471/scratchpad/hirtshals.json', JSON.stringify(r))
    expect(len(r!) / 1000).toBeGreaterThan(400)
    expect(len(r!) / 1000).toBeLessThan(800)
  })
  it('over zee zonder vaste lijn: niet over land', () => {
    // Scheveningen naar Lowestoft (Engeland)
    const r = seaRouteOn(mask, [4.27, 52.10], [1.75, 52.47])
    expect(r).toBeDefined()
    expect(onLand(r!)).toBe(0)
    // Den Helder rond Noord-Holland naar IJmuiden: moet om de kust heen, niet eroverheen
    const r2 = seaRouteOn(mask, [4.78, 52.96], [4.55, 52.46])
    expect(r2).toBeDefined()
    expect(onLand(r2!)).toBe(0)
  })
  it('geen verbinding over water (Zwitserland): undefined', () => {
    expect(seaRouteOn(mask, [8.54, 47.37], [7.45, 46.95])).toBeUndefined()
  })
})

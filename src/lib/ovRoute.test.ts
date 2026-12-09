import { beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { ovRailRoute } from './ovRoute'

// Het spoornet uit public/ serveren zoals de browser dat doet
beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const file = new URL(`../../public/${String(url).replace(/^.*?\/(rail\/)/, '$1')}`, import.meta.url)
    return new Response(readFileSync(file))
  })
})

describe('OV over het spoor', () => {
  it('Utrecht (adres) naar Amsterdam (adres) gaat over het spoor, met korte stukjes naar de stations', async () => {
    const r = await ovRailRoute([[5.1214, 52.0907], [4.8952, 52.3702]])
    expect(r).toBeDefined()
    expect(r!.coords.length).toBeGreaterThan(20)
    expect(r!.coords[0]).toEqual([5.1214, 52.0907])
    expect(r!.meters / 1000).toBeGreaterThan(35)
    expect(r!.meters / 1000).toBeLessThan(55)
  })
  it('ook met een tussenstop', async () => {
    const r = await ovRailRoute([[5.1214, 52.0907], [5.4697, 51.4416], [5.6931, 50.8492]]) // Utrecht → Eindhoven → Maastricht
    expect(r).toBeDefined()
    expect(r!.meters / 1000).toBeGreaterThan(160)
  })
  it('binnen één stad (zelfde station) niet over het spoor', async () => {
    expect(await ovRailRoute([[5.11, 52.09], [5.13, 52.095]])).toBeUndefined()
  })
})

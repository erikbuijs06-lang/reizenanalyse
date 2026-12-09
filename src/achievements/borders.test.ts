import { beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildRegions } from './regions'
import { prepareRegions } from './borders'

const file = (p: string) => readFileSync(new URL(`../../public/${p}`, import.meta.url), 'utf8')
beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = String(url).replace(/\?.*$/, '').replace(/^.*?\/(regions\/)/, '$1')
    try { return new Response(file(path)) } catch { return new Response('', { status: 404 }) }
  })
})
const regions = buildRegions(JSON.parse(file('regions/landen.json')), JSON.parse(file('regions/nl-gemeenten.json')), JSON.parse(file('regions/nl-provincies.json')), JSON.parse(file('regions/regios-europa.json')))

describe('grenzen en regio\'s buiten Europa', () => {
  it('punten in Windsor (Canada) tellen niet als de VS', async () => {
    // Langs de Detroit River aan de Canadese kant, en verder Canada (London, Ontario)
    const windsor = [[-83.03, 42.32], [-83.035, 42.318], [-83.04, 42.316], [-83.05, 42.31], [-83.02, 42.322]].map(([lng, lat]) => ({ lng, lat }))
    const canada = Array.from({ length: 400 }, (_, i) => ({ lng: -81.25 + (i % 20) * 0.01, lat: 42.98 + Math.floor(i / 20) * 0.01 }))
    const pts = [...windsor, ...canada]
    const { keep } = await prepareRegions(pts, regions)
    const usLeft = pts.filter((p) => keep(p.lng, p.lat) && regions.countries.lookupNear(p.lng, p.lat)?.properties.code === 'US')
    expect(usLeft).toHaveLength(0)
  })
  it('een paar punten in een grensrivier tellen niet, een verblijf wel', async () => {
    const river = Array.from({ length: 7 }, (_, i) => ({ lng: -82.9996 + i * 0.002, lat: 42.331 + i * 0.0007, mode: 'car' }))
    expect((await prepareRegions(river, regions)).keep(river[0].lng, river[0].lat)).toBe(false)
    const hotel = [{ lng: -83.045, lat: 42.333 }] // een verblijf in Detroit
    expect((await prepareRegions(hotel, regions)).keep(hotel[0].lng, hotel[0].lat)).toBe(true)
  })
  it('een echte reis in de VS blijft wel staan', async () => {
    const chicago = Array.from({ length: 10 }, (_, i) => ({ lng: -87.63 + i * 0.01, lat: 41.88 }))
    const { keep } = await prepareRegions(chicago, regions)
    expect(chicago.every((p) => keep(p.lng, p.lat))).toBe(true)
  })
  it('landen met een enkele Polygon-grens (bijv. Zwitserland) laten de berekening niet vastlopen', async () => {
    // Bazel ligt vlak bij Frankrijk en Duitsland, dus deze punten worden nauwkeurig gecontroleerd
    const basel = Array.from({ length: 30 }, (_, i) => ({ lng: 7.58 + i * 0.002, lat: 47.55, mode: 'car' }))
    const { keep } = await prepareRegions(basel, regions)
    expect(basel.filter((p) => keep(p.lng, p.lat)).length).toBeGreaterThan(20)
  })
  it('laadt de regio\'s van Kazachstan en Canada', async () => {
    const pts = [{ lng: 76.9, lat: 43.25 }, { lng: -79.38, lat: 43.65 }] // Almaty, Toronto
    const { regions: r } = await prepareRegions(pts, regions)
    expect(r.admin1.lookupNear(76.9, 43.25)?.properties.country).toBe('KZ')
    expect(r.admin1.lookupNear(-79.38, 43.65)?.properties.name).toMatch(/Ontario/)
  })
})

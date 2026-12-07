import { beforeAll, describe, expect, it } from 'vitest'
import type { MapsItem } from '../types'

// localStorage bestaat niet in de testomgeving: eenvoudige vervanging
beforeAll(() => {
  const store = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k),
  }
})

const route = (extra: Partial<MapsItem>): MapsItem => ({ id: 'r1', kind: 'route', time: Date.parse('2023-06-01T10:00:00Z'), text: 'Rijksmuseum', from: '', lat: 52.3, lng: 4.9, exact: false, ...extra })
const home: MapsItem = { id: 'label:0', kind: 'label', time: 0, text: 'Thuis', lat: 52.09, lng: 5.12, exact: true }

describe('begin- en eindpunt van een opgevraagde route', () => {
  it('precieze bestemming uit de link + Thuis als vertrek: niets opzoeken', async () => {
    const { endpoints } = await import('./plannedRoutes')
    let asked = 0
    const fetcher = (async () => { asked++; return new Response('[]') }) as unknown as typeof fetch
    const r = await endpoints(route({ exact: true, lat: 52.36, lng: 4.8852 }), { kind: 'label', label: home }, fetcher)
    expect(r).toEqual({ from: [5.12, 52.09], to: [4.8852, 52.36] })
    expect(asked).toBe(0)
  })
  it('bestemming opzoeken via het adres, met voorkeur voor de buurt van het kaartbeeld; daarna uit de cache', async () => {
    const { endpoints } = await import('./plannedRoutes')
    const urls: string[] = []
    const fetcher = (async (u: string) => { urls.push(u); return new Response(JSON.stringify([{ lat: '52.3600', lon: '4.8852' }])) }) as unknown as typeof fetch
    const item = route({ address: 'Museumstraat 1, Amsterdam' })
    const r = await endpoints(item, { kind: 'label', label: home }, fetcher)
    expect(r.to).toEqual([4.8852, 52.36])
    expect(urls[0]).toContain('nominatim.openstreetmap.org')
    expect(new URL(urls[0]).searchParams.get('q')).toBe('Museumstraat 1, Amsterdam')
    expect(urls[0]).toContain('viewbox=')
    await endpoints(item, { kind: 'label', label: home }, fetcher)
    expect(urls).toHaveLength(1) // tweede keer uit de cache
  })
  it('eigen vertrekpunt uit de link (coördinaten) of opgezocht op naam', async () => {
    const { endpoints } = await import('./plannedRoutes')
    const fetcher = (async (u: string) => new Response(JSON.stringify(u.includes('Amersfoort') ? [{ lat: '52.15', lon: '5.38' }] : []))) as unknown as typeof fetch
    expect((await endpoints(route({ exact: true, fromLat: 51.9, fromLng: 4.5 }), { kind: 'from' }, fetcher)).from).toEqual([4.5, 51.9])
    expect((await endpoints(route({ exact: true, from: 'Amersfoort' }), { kind: 'from' }, fetcher)).from).toEqual([5.38, 52.15])
  }, 10000)
  it('duidelijke fout als de bestemming niet te vinden is', async () => {
    const { endpoints } = await import('./plannedRoutes')
    const fetcher = (async () => new Response('[]')) as unknown as typeof fetch
    await expect(endpoints(route({ text: 'Nergenshuizen 99' }), { kind: 'label', label: home }, fetcher)).rejects.toThrow(/niet gevonden/)
  }, 10000)
})

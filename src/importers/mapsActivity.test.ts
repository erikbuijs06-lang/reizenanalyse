import { describe, expect, it } from 'vitest'
import { looksLikeLabeledPlaces, looksLikeMapsActivity, parseLabeledPlaces, parseMapsActivity } from './mapsActivity'
import { plannedVsDone, topTexts } from '../mapsHistory'
import { extremes } from '../achievements/compute'
import type { Trip } from '../types'

const rec = (title: string, time: string, titleUrl?: string, description?: string) => ({ header: 'Maps', title, time, titleUrl, description, products: ['Maps'], activityControls: ['Web- en app-activiteit'] })
const DATA = [
  rec('Je hebt gezocht naar pizza', '2024-05-01T18:00:00Z', 'https://www.google.nl/maps/search/pizza/@52.0907,5.1214,14z'),
  rec('Je hebt gezocht naar Rijksmuseum', '2024-05-02T10:00:00Z', 'https://www.google.nl/maps/place/Rijksmuseum/@52.3600,4.8852,17z/data=!3m1'),
  rec('Route naar Station Utrecht Centraal', '2024-05-03T08:00:00Z', 'https://www.google.nl/maps/dir//Station+Utrecht+Centraal/@52.08,5.11,13z/data=!4m8!4m7!1m0!1m5!1m1!1s0x0!2m2!1d5.11!2d52.08!3e1', 'Stationsplein, Utrecht'),
  rec('Route naar 52.3789,4.9003', '2024-05-04T08:00:00Z', 'https://www.google.nl/maps/dir/Utrecht/52.3789,4.9003/@52.2,5.0,10z/data=!3e0'),
  rec('Gebied rond Utrecht', '2024-05-05T12:00:00Z', 'https://www.google.com/maps/@52.09,5.12,12z'),
  rec('Gebruikt Maps', '2024-05-05T12:01:00Z'),
  rec('Gebruikt Maps', '2024-05-05T12:01:00Z'),
  rec('Café de Zaak', '2024-05-06T20:00:00Z', 'http://maps.google.com/maps?ftid=0x47c66f'),
  rec('Searched for coffee', '2024-06-01T09:00:00Z', 'https://www.google.com/maps/search/coffee/@48.85,2.35,15z'),
  rec('Directions to Eiffel Tower', '2024-06-01T10:00:00Z', 'https://www.google.com/maps/dir//Eiffel+Tower/@48.85,2.29,14z/data=!3e2'),
  { header: 'Zoeken', title: 'Iets anders', time: '2024-06-01T10:00:00Z', products: ['Zoeken'] },
]

describe('Google Maps-geschiedenis', () => {
  const items = parseMapsActivity(DATA)
  const kind = (k: string) => items.filter((i) => i.kind === k)
  it('herkent het bestand', () => {
    expect(looksLikeMapsActivity(DATA)).toBe(true)
    expect(looksLikeMapsActivity({ semanticSegments: [] })).toBe(false)
  })
  it('soorten, in het Nederlands en Engels; andere Google-producten niet', () => {
    expect(kind('search').map((i) => i.text)).toEqual(['pizza', 'Rijksmuseum', 'coffee'])
    expect(kind('route').map((i) => i.text)).toEqual(['Station Utrecht Centraal', '52.3789,4.9003', 'Eiffel Tower'])
    expect(kind('area')).toHaveLength(1)
    expect(kind('use')).toHaveLength(2)
    expect(kind('place').map((i) => i.text)).toEqual(['Café de Zaak'])
    expect(items).toHaveLength(10)
    expect(new Set(items.map((i) => i.id)).size).toBe(10) // dubbele "Gebruikt Maps" op hetzelfde moment blijven allebei
  })
  it('plekken: kaartbeeld of precies', () => {
    expect(kind('search')[0]).toMatchObject({ lat: 52.0907, lng: 5.1214, exact: false })
    expect(kind('search')[1]).toMatchObject({ lat: 52.36, exact: true }) // zoekopdracht die op een plek uitkwam
  })
  it('routes: vertrekpunt, bestemming, adres en vervoer', () => {
    const [a, b, c] = kind('route')
    expect(a).toMatchObject({ from: '', address: 'Stationsplein, Utrecht', mode: 'cycling', exact: false })
    expect(b).toMatchObject({ from: 'Utrecht', mode: 'car', lat: 52.3789, lng: 4.9003, exact: true })
    expect(c.mode).toBe('walking')
  })
  it('gelabelde plaatsen en thuis', () => {
    const fc = { type: 'FeatureCollection', features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [5.1, 52.1] }, properties: { name: 'Thuis', address: 'Straat 1' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [4.9, 52.37] }, properties: { name: 'Werk', address: 'Plein 2' } },
    ] }
    expect(looksLikeLabeledPlaces(fc)).toBe(true)
    const labels = parseLabeledPlaces(fc)
    expect(labels.map((l) => l.text)).toEqual(['Thuis', 'Werk'])
    const e = extremes([{ lng: 2.35, lat: 48.85, t: 1 }], [], labels)
    expect(e.home).toEqual({ lat: 52.1, lng: 5.1 })
    expect(e.farthest!.km).toBeGreaterThan(400)
  })
  it('toplijsten tellen hoofdletterongevoelig', () => {
    const t = topTexts([...kind('search'), { ...kind('search')[0], id: 'x', text: 'Pizza' }])
    expect(t[0]).toMatchObject({ text: 'pizza', count: 2 })
  })
  it('gepland en gedaan', () => {
    const trip: Trip = { id: 't', source: 'google', sourceId: 't', mode: 'car', subtype: 'Auto', start: Date.parse('2024-05-05T09:00:00Z'), durationS: 2400, elapsedS: 2400, distanceM: 40000, startLat: 52.09, startLng: 5.12, endLat: 52.3790, endLng: 4.9005 }
    const r = plannedVsDone(kind('route'), [trip], [])
    expect(r.checked).toBe(1) // alleen de route met een precieze bestemming (en na de eerste rit)
    expect(r.done).toBe(1)
    expect(plannedVsDone(kind('route'), [{ ...trip, start: Date.parse('2024-06-20T09:00:00Z') }], []).done).toBe(0) // pas na een week
  })
})

import { parseRouteDescription, withRouteDetails } from './mapsActivity'

describe('beschrijving van een route (één regel per punt)', () => {
  it('huidige locatie → tussenstop → bestemming', () => {
    const d = parseRouteDescription('Huidige locatie\nGarage X, Steenweg 1, 2382 Ravels, België\nDorpsstraat 13, Tilburg')
    expect(d.from).toBeUndefined()
    expect(d.via).toEqual(['Garage X, Steenweg 1, 2382 Ravels, België'])
    expect(d.to?.address).toBe('Dorpsstraat 13, Tilburg')
  })
  it('vertrek vanaf Thuis met adres', () => {
    const d = parseRouteDescription('Thuis (Straat 1, 1234 AB Plaats, Nederland)\nStationsplein, Utrecht')
    expect(d.from).toEqual({ name: 'Thuis', address: 'Straat 1, 1234 AB Plaats, Nederland' })
    expect(d.to?.address).toBe('Stationsplein, Utrecht')
  })
  it('naar Thuis', () => {
    expect(parseRouteDescription('Huidige locatie\nThuis (Straat 1, Plaats, Nederland)').to).toEqual({ name: 'Thuis', address: 'Straat 1, Plaats, Nederland' })
  })
  it('werkt ook op eerder opgeslagen routes (beschrijving in het adresveld)', () => {
    const r = withRouteDetails({ id: 'x', kind: 'route', time: 1, text: 'Tilburg', from: '', address: 'Thuis (Straat 1, Plaats)\nWinkel, Breda\nDorpsstraat 13, Tilburg' })
    expect(r).toMatchObject({ from: 'Thuis', fromAddress: 'Straat 1, Plaats', via: ['Winkel, Breda'], address: 'Dorpsstraat 13, Tilburg' })
  })
})

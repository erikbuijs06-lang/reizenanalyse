import type { MapsItem } from '../types'

/**
 * Google Maps-geschiedenis uit Google Takeout:
 *  - "Mijn activiteit" → Maps → MyActivity.json (zoekopdrachten, opgevraagde routes, bekeken plekken, …)
 *  - "Maps" → Mijn gelabelde plaatsen → Gelabelde plaatsen.json (thuis, werk, …)
 * Titels zijn Nederlands of Engels, afhankelijk van de taal van je Google-account.
 */

interface ActivityRecord { header?: string; title?: string; titleUrl?: string; time?: string; description?: string; products?: string[] }

const coord = (s: string) => {
  const m = decodeURIComponent(s).match(/^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/)
  if (!m) return undefined
  const lat = +m[1], lng = +m[2]
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined
}
const decode = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')) } catch { return s } }

/** Het kaartbeeld in een Maps-link: …/@52.09,5.12,14z/… */
function viewport(url: string) {
  const m = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)(?:,(\d+(?:\.\d+)?)z)?/)
  return m ? { lat: +m[1], lng: +m[2] } : undefined
}

/** Vervoer in een routelink: !3e0 auto, !3e1 fiets, !3e2 lopen, !3e3 OV (de laatste telt). */
function routeMode(url: string): MapsItem['mode'] {
  const all = [...url.matchAll(/!3e(\d)/g)]
  const v = all.length ? all[all.length - 1][1] : undefined
  return v === '0' ? 'car' : v === '1' ? 'cycling' : v === '2' ? 'walking' : v === '3' ? 'transit' : v === '8' ? 'car' : undefined
}

const PREFIXES: [MapsItem['kind'], RegExp][] = [
  ['use', /^(Gebruikt Maps|Used Maps)\b/],
  ['search', /^(?:Je hebt gezocht naar|Gezocht naar|Searched for)\s+(.+)$/],
  ['route', /^(?:Route naar|Routebeschrijving naar|Directions to)\s+(.+)$/],
  ['area', /^(?:Gebied rond|Gebied bekeken in|Viewed area around|Viewed area in)\s+(.+)$/],
  ['explore', /^(Verkend op Google Maps|Explored on Google Maps)/],
  ['mymaps', /^(?:My Maps-kaart geopend:|Opened My Maps map:?)\s*(.+)$/],
  ['report', /\b(melding|meldingen|report)\b/i],
  ['place', /^(?:Bekeken|Viewed)\s+(.+)$/],
]

export function parseMapsActivity(data: unknown): MapsItem[] {
  if (!Array.isArray(data)) throw new Error('Dit is geen Mijn activiteit-bestand van Google.')
  const out: MapsItem[] = []
  const seen = new Map<string, number>()
  for (const r of data as ActivityRecord[]) {
    const title = r.title?.trim()
    const time = Date.parse(r.time ?? '')
    if (!title || Number.isNaN(time)) continue
    if (r.products && !r.products.includes('Maps') && r.header !== 'Maps') continue
    const url = r.titleUrl ?? ''
    let kind: MapsItem['kind'] = 'other'
    let text = title
    for (const [k, re] of PREFIXES) {
      const m = title.match(re)
      if (m) { kind = k; text = m[1] && m[1] !== m[0] && k !== 'use' && k !== 'explore' ? m[1] : title; break }
    }
    // Plekken: link naar een plaats (…/maps/place/…) of een "ftid"-link, en de titel is de naam
    if (kind === 'other' && (/\/maps\/place\//.test(url) || /[?&](ftid|cid)=/.test(url))) kind = 'place'
    // Unieke sleutel; dezelfde actie op hetzelfde moment (komt voor) krijgt een volgnummer
    const base = `${time}:${kind}:${text.slice(0, 40)}`
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    const item: MapsItem = { id: n ? `${base}#${n}` : base, kind, time, text }
    const vp = viewport(url)
    if (kind === 'route') {
      const parts = url.match(/\/maps\/dir\/(.*?)(?:\/@|\/data=|\?|$)/)?.[1]?.split('/') ?? []
      const [from, to] = [parts[0] ?? '', parts[parts.length - 1] ?? '']
      const toCoord = coord(to)
      // Vertrekpunt staat in de link (leeg = je locatie op dat moment); de beschrijving is het adres van de bestemming
      const fromCoord = coord(from)
      item.from = from ? (fromCoord ? 'een gekozen punt' : decode(from)) : ''
      if (fromCoord) { item.fromLat = fromCoord.lat; item.fromLng = fromCoord.lng }
      if (r.description?.trim()) item.address = r.description.trim()
      Object.assign(item, withRouteDetails(item))
      item.mode = routeMode(url)
      if (toCoord) Object.assign(item, toCoord, { exact: true })
      else if (vp) Object.assign(item, vp, { exact: false })
    } else if (kind === 'place') {
      const q = url.match(/[?&]q=([^&]+)/)?.[1]
      const qc = q ? coord(q) : undefined
      if (qc) Object.assign(item, qc, { exact: true })
      else if (vp) Object.assign(item, vp, { exact: true }) // bij een plaatslink staat het kaartbeeld op de plek
    } else if (vp) Object.assign(item, vp, { exact: kind === 'search' && /\/maps\/place\//.test(url) }) // zoekopdracht die op een plek uitkwam
    out.push(item)
  }
  return out
}

const CURRENT_LOCATION = /^(huidige locatie|je locatie|mijn locatie|your location|current location)$/i

/** "Thuis (Straat 1, Plaats)" → { name: "Thuis", address: "Straat 1, Plaats" }; anders alles als adres. */
export function splitNamedAddress(line: string): { name: string; address: string } {
  const m = line.match(/^(.+?)\s*\((.+)\)$/)
  return m ? { name: m[1].trim(), address: m[2].trim() } : { name: line.trim(), address: line.trim() }
}

/**
 * De beschrijving bij een opgevraagde route: één regel per punt (vertrek, tussenstops, bestemming).
 * "Huidige locatie" betekent: vertrek vanaf waar je toen was (adres onbekend).
 */
export function parseRouteDescription(desc: string): { from?: { name: string; address: string }; via: string[]; to?: { name: string; address: string } } {
  const lines = desc.split('\n').map((l) => l.trim()).filter(Boolean)
  if (lines.length === 0) return { via: [] }
  if (lines.length === 1) return { to: splitNamedAddress(lines[0]), via: [] }
  const first = lines[0]
  return {
    from: CURRENT_LOCATION.test(first) ? undefined : splitNamedAddress(first),
    via: lines.slice(1, -1).map((l) => splitNamedAddress(l).address),
    to: splitNamedAddress(lines[lines.length - 1]),
  }
}

/** Vult vertrek, tussenstops en bestemmingsadres in uit de beschrijving (ook voor eerder opgeslagen routes). */
export function withRouteDetails(item: MapsItem): MapsItem {
  if (item.kind !== 'route' || !item.address || !item.address.includes('\n')) return item
  const d = parseRouteDescription(item.address)
  return {
    ...item,
    address: d.to?.address ?? item.address,
    via: d.via.length ? d.via : undefined,
    ...(d.from && !item.fromLat ? { from: d.from.name, fromAddress: d.from.address } : {}),
  }
}

/** Gelabelde plaatsen (GeoJSON): thuis, werk en eigen labels. */
export function parseLabeledPlaces(data: unknown): MapsItem[] {
  const fc = data as { features?: { geometry?: { coordinates?: number[] }; properties?: { name?: string; address?: string } }[] }
  if (!Array.isArray(fc?.features)) throw new Error('Dit is geen bestand met gelabelde plaatsen.')
  return fc.features.flatMap((f, i) => {
    const c = f.geometry?.coordinates
    if (!c || c.length < 2) return []
    return [{ id: `label:${i}:${f.properties?.name ?? ''}`, kind: 'label' as const, time: 0, text: f.properties?.name ?? 'Label', address: f.properties?.address, lng: c[0], lat: c[1], exact: true }]
  })
}

/** Is dit JSON een Mijn activiteit-bestand (Maps)? */
export const looksLikeMapsActivity = (data: unknown) =>
  Array.isArray(data) && data.length > 0 && data.slice(0, 20).some((r) => (r as ActivityRecord)?.header === 'Maps' || (r as ActivityRecord)?.products?.includes('Maps'))

/** Is dit JSON een bestand met gelabelde plaatsen? */
export const looksLikeLabeledPlaces = (data: unknown) =>
  !!data && typeof data === 'object' && Array.isArray((data as { features?: unknown }).features) &&
  (data as { features: { properties?: { address?: unknown } }[] }).features.some((f) => f?.properties && 'address' in f.properties)

import Papa from 'papaparse'
import type { Trip } from '../types'
import { haversineM } from '../lib/geo'

export interface Station { code: string; name: string; medium: string; short: string; country: string; type: string; lat: number; lng: number }
export interface StationData {
  stations: Station[]
  byCode: Map<string, Station>
  /** Genormaliseerde naam → station */
  byName: Map<string, Station>
  tariff: { index: Map<string, number>; te: number[][] }
}

/** Maakt een naam vergelijkbaar: kleine letters, zonder accenten, leestekens en dubbele spaties. */
export function normalizeStation(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/'s-?/g, 's ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function buildStationData(stations: Station[], tariff: { codes: string[]; te: number[][] }): StationData {
  const byName = new Map<string, Station>()
  const add = (name: string, st: Station) => {
    const n = normalizeStation(name)
    if (n && !byName.has(n)) byName.set(n, st)
  }
  // Eerst Nederlandse stations, zodat "Hengelo" niet per ongeluk een Duits station wordt.
  const ordered = [...stations].sort((a, b) => Number(b.country === 'NL') - Number(a.country === 'NL'))
  for (const st of ordered) {
    for (const n of [st.name, st.medium, st.short]) {
      add(n, st)
      // "Utrecht Centraal" ⇄ "Utrecht C" / "Utrecht C."
      add(n.replace(/\bCentraal\b/i, 'C'), st)
      add(n.replace(/\bC\.?$/i, 'Centraal'), st)
    }
  }
  return {
    stations,
    byCode: new Map(stations.map((s) => [s.code, s])),
    byName,
    tariff: { index: new Map(tariff.codes.map((c, i) => [c, i])), te: tariff.te },
  }
}

let cached: Promise<StationData> | null = null
export function loadStationData(): Promise<StationData> {
  if (!cached) {
    const base = import.meta.env.BASE_URL
    cached = Promise.all([
      fetch(`${base}stations/stations.json`).then((r) => r.json() as Promise<Station[]>),
      fetch(`${base}stations/tariefafstanden.json`).then((r) => r.json() as Promise<{ codes: string[]; te: number[][] }>),
    ]).then(([s, t]) => buildStationData(s, t))
    cached.catch(() => { cached = null })
  }
  return cached
}

export function findStation(name: string, data: StationData): Station | undefined {
  // Bus-, tram- en metrohaltes heten in OV-chipkaartexports "Plaats, Halte" (met komma).
  if (name.includes(',')) return undefined
  const n = normalizeStation(name)
  if (!n) return undefined
  return data.byName.get(n) ?? data.byName.get(n.replace(/ (station|ns)$/, ''))
}

/** Spoorafstand in km: uit de tarieftabel, of anders hemelsbreed × 1,25. */
export function railKm(a: Station, b: Station, data: StationData): { km: number; tariff: boolean } {
  const i = data.tariff.index.get(a.code), j = data.tariff.index.get(b.code)
  if (i !== undefined && j !== undefined) {
    const te = data.tariff.te[i][j]
    if (te > 0) return { km: te, tariff: true }
  }
  return { km: (haversineM(a.lat, a.lng, b.lat, b.lng) / 1000) * 1.25, tariff: false }
}

const COLUMNS = {
  date: ['datum', 'date', 'reisdatum', 'transactiedatum'],
  checkin: ['check in', 'check-in', 'checkin', 'incheck', 'incheckt', 'starttijd', 'vertrektijd', 'begintijd', 'tijd check in'],
  from: ['vertrek', 'vertrekstation', 'van', 'departure', 'from', 'opstapplaats', 'opstaphalte', 'beginpunt', 'vertreklocatie'],
  checkout: ['check uit', 'check-uit', 'checkuit', 'uitcheck', 'uitgecheckt', 'eindtijd', 'aankomsttijd', 'check out', 'check-out', 'tijd check uit'],
  to: ['bestemming', 'aankomststation', 'naar', 'destination', 'to', 'uitstapplaats', 'uitstaphalte', 'eindpunt', 'aankomstlocatie'],
  amount: ['bedrag', 'kosten', 'prijs', 'amount', 'ritprijs', 'reiskosten', 'bedrag (eur)', 'bedrag €'],
  transaction: ['transactie', 'transactietype', 'transaction', 'omschrijving', 'soort'],
  class: ['klasse', 'class'],
  product: ['product', 'reisproduct', 'abonnement'],
  remarks: ['opmerkingen', 'opmerking', 'comments', 'remarks'],
}

const norm = (h: string) => h.toLowerCase().replace(/[_]/g, ' ').replace(/\s+/g, ' ').trim()

/** Dag-maand-jaar (of jaar-maand-dag) plus tijd → milliseconden (lokale tijd). */
export function parseNsDateTime(date: string, time?: string): number {
  const d = date.trim()
  let y: number, mo: number, da: number, rest = ''
  let m = d.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(.*)$/)
  if (m) { da = +m[1]; mo = +m[2]; y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; rest = m[4] }
  else if ((m = d.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(.*)$/))) { y = +m[1]; mo = +m[2]; da = +m[3]; rest = m[4] }
  else return NaN
  const t = (time?.trim() || rest.trim()).match(/(\d{1,2})[:.](\d{2})(?::(\d{2}))?/)
  const dt = new Date(y, mo - 1, da, t ? +t[1] : 0, t ? +t[2] : 0, t?.[3] ? +t[3] : 0)
  return dt.getTime()
}

const parseEuro = (s?: string) => {
  if (!s) return undefined
  const clean = s.replace(/[€\s]|eur/gi, '')
  if (!clean) return undefined
  // "1.234,56" → 1234.56 ; "7,50" → 7.5 ; "7.50" → 7.5
  const n = Number(/,\d{1,2}$/.test(clean) ? clean.replace(/\./g, '').replace(',', '.') : clean.replace(/,/g, ''))
  return Number.isFinite(n) ? n : undefined
}

export interface NsImport {
  trips: Trip[]
  skipped: number
  /** Namen die geen treinstation zijn (bus-, tram- of metrohaltes). */
  otherStops: number
}

/** Herkent of een CSV een NS- of OV-chipkaartexport lijkt (en geen Strava). */
export function looksLikeNsCsv(firstLine: string): boolean {
  const h = norm(firstLine)
  return /(vertrek|departure|van)/.test(h) && /(bestemming|destination|naar)/.test(h) && /(datum|date)/.test(h)
}

export function parseNsCsv(text: string, data: StationData): NsImport {
  const rows = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: true }).data
  if (!rows.length) throw new Error('Leeg bestand')
  const header = rows[0].map(norm)
  const col = (key: keyof typeof COLUMNS) => header.findIndex((h) => COLUMNS[key].includes(h))
  const c = Object.fromEntries((Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]).map((k) => [k, col(k)])) as Record<keyof typeof COLUMNS, number>
  if (c.date < 0 || c.from < 0) {
    throw new Error(`Dit herken ik niet als NS- of OV-chipkaartexport. Gevonden kolommen: ${rows[0].join(', ')}. Stuur deze melding naar Claude, dan pas ik de import aan.`)
  }
  const get = (r: string[], k: keyof typeof COLUMNS) => (c[k] >= 0 ? (r[c[k]] ?? '').trim() : '')

  const trips: Trip[] = []
  let skipped = 0, otherStops = 0
  const seen = new Set<string>()
  for (const r of rows.slice(1)) {
    const from = get(r, 'from'), to = get(r, 'to')
    const tx = `${get(r, 'transaction')} ${get(r, 'remarks')}`
    const start = parseNsDateTime(get(r, 'date'), get(r, 'checkin'))
    if (!from || Number.isNaN(start)) { skipped++; continue } // bijv. "Saldo opgeladen"
    const missed = /niet uitgecheckt|vergeten|correctie|instaptarief|boete|not checked out/i.test(tx) || (!to && /check.?in/i.test(tx))
    if (!to && !missed) { skipped++; continue }

    let end = c.checkout >= 0 && get(r, 'checkout') ? parseNsDateTime(get(r, 'date'), get(r, 'checkout')) : NaN
    if (!Number.isNaN(end) && end < start) end += 86400000 // over middernacht
    const a = findStation(from, data)
    const b = to ? findStation(to, data) : undefined
    if (!a || (to && !b)) otherStops++
    const isTrain = !!a && (!to || !!b)
    const dist = a && b ? railKm(a, b, data) : undefined
    const durationS = Number.isNaN(end) ? 0 : Math.round((end - start) / 1000)
    const id = `ns:${start}:${normalizeStation(from)}`
    if (seen.has(id)) continue // dezelfde reis twee keer in het bestand
    seen.add(id)
    const cls = get(r, 'class')
    trips.push({
      id, source: 'ns', sourceId: id.slice(3),
      mode: isTrain ? 'train' : 'transit',
      subtype: isTrain ? `Trein${cls ? ` · ${cls.replace(/^(\d)$/, '$1e')} klas` : ''}` : 'Bus/tram/metro',
      name: to ? `${a?.name ?? from} → ${b?.name ?? to}` : `${a?.name ?? from} (niet uitgecheckt)`,
      start, durationS, elapsedS: durationS,
      distanceM: dist ? Math.round(dist.km * 1000) : 0,
      startLat: a?.lat, startLng: a?.lng, endLat: b?.lat, endLng: b?.lng,
      ov: {
        from: a?.name ?? from, to: to ? (b?.name ?? to) : undefined,
        fromCode: a?.code, toCode: b?.code, fromCountry: a?.country, toCountry: b?.country,
        costEur: parseEuro(get(r, 'amount')), travelClass: cls || undefined, product: get(r, 'product') || undefined,
        missedCheckout: missed || undefined, tariffDistance: dist?.tariff || undefined,
      },
    })
  }
  return { trips, skipped, otherStops }
}

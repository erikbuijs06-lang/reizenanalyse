import Papa from 'papaparse'
import type { Mode, Route, Trip } from '../types'
import { parseTrackFile } from './routes'
import { listZip, type SourceFile } from './files'
import { flatten, simplify } from '../lib/geo'

/** Vertaalt een Strava-activiteitstype (Engels of Nederlands) naar een vervoersmiddel. */
export function stravaTypeToMode(type: string): Mode {
  const t = type.toLowerCase().replace(/[\s_-]/g, '')
  if (/(ride|fiets|rit|velomobile|handcycle|wheelchair)/.test(t)) return 'cycling'
  if (/(run|hardloop|loopsessie)/.test(t)) return 'running'
  if (/(walk|hike|wandel|hiking)/.test(t)) return 'walking'
  if (/(swim|zwem|kayak|kajak|cano|kano|row|roei|paddl|surf|sail|zeil)/.test(t)) return 'water'
  return 'other'
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, mrt: 2, maa: 2, apr: 3, may: 4, mei: 4, jun: 5, jul: 6,
  aug: 7, sep: 8, oct: 9, okt: 9, nov: 10, dec: 11,
}

/**
 * Strava schrijft datums als "Jan 6, 2020, 4:31:24 PM" (Engels) of "6 jan. 2020, 16:31:24"
 * (Nederlands), altijd in UTC. Geeft milliseconden terug, of NaN als het niet lukt.
 */
export function parseStravaDate(s: string): number {
  s = s.trim()
  let m = s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4}),? (\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM)?$/i)
  let month: number | undefined, day: number, year: number, h: number, min: number, sec: number
  if (m) {
    month = MONTHS[m[1].toLowerCase()]
    day = +m[2]; year = +m[3]; h = +m[4]; min = +m[5]; sec = +m[6]
    if (m[7]) h = (h % 12) + (m[7].toUpperCase() === 'PM' ? 12 : 0)
  } else {
    m = s.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.? (\d{4}),? (\d{1,2}):(\d{2}):(\d{2})$/)
    if (!m) {
      const iso = Date.parse(s)
      return iso
    }
    day = +m[1]; month = MONTHS[m[2].toLowerCase()]; year = +m[3]; h = +m[4]; min = +m[5]; sec = +m[6]
  }
  if (month === undefined) return NaN
  return Date.UTC(year, month, day, h, min, sec)
}

/** Kolomnamen in Engelse en Nederlandse exports. */
const COLUMNS = {
  id: ['Activity ID', 'Activiteits-ID', 'Activiteit-ID'],
  date: ['Activity Date', 'Activiteitsdatum', 'Datum van activiteit'],
  name: ['Activity Name', 'Activiteitsnaam', 'Naam activiteit'],
  type: ['Activity Type', 'Activiteitstype', 'Type activiteit'],
  elapsed: ['Elapsed Time', 'Verstreken tijd'],
  moving: ['Moving Time', 'Beweegtijd', 'Bewegingstijd'],
  distance: ['Distance', 'Afstand'],
  maxSpeed: ['Max Speed', 'Max. snelheid', 'Maximale snelheid'],
  elevation: ['Elevation Gain', 'Hoogtewinst', 'Stijging'],
  commute: ['Commute', 'Woon-werkverkeer'],
  filename: ['Filename', 'Bestandsnaam'],
}

function num(v: string | undefined): number {
  if (v === undefined || v.trim() === '') return NaN
  return Number(v.replace(',', '.'))
}

/** Leest Strava's activities.csv en geeft één Trip per activiteit. */
export function parseStravaCsv(text: string): { trips: Trip[]; skipped: number; filenames: Map<string, string> } {
  const rows = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: true }).data
  if (rows.length === 0) throw new Error('Leeg bestand')
  const header = rows[0].map((h) => h.trim())

  // Strava heeft sommige kolommen dubbel (bijv. "Distance" in km én in meters).
  const indexes = (key: keyof typeof COLUMNS) =>
    header.flatMap((h, i) => (COLUMNS[key].some((c) => c.toLowerCase() === h.toLowerCase()) ? [i] : []))

  const col = Object.fromEntries(
    (Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]).map((k) => [k, indexes(k)]),
  ) as Record<keyof typeof COLUMNS, number[]>

  if (!col.id.length || !col.date.length || !col.type.length) {
    throw new Error(
      `Dit lijkt geen Strava activities.csv. Gevonden kolommen: ${header.slice(0, 8).join(', ')}…`,
    )
  }

  const trips: Trip[] = []
  const filenames = new Map<string, string>()
  let skipped = 0
  for (const r of rows.slice(1)) {
    const id = r[col.id[0]]
    const start = parseStravaDate(r[col.date[0]] ?? '')
    if (!id || Number.isNaN(start)) { skipped++; continue }

    // Als "Distance" twee keer voorkomt, is de tweede in meters; anders is het km.
    const distanceM = col.distance.length > 1
      ? num(r[col.distance[col.distance.length - 1]])
      : num(r[col.distance[0]]) * 1000
    const elapsedS = num(r[col.elapsed[0]])
    const movingS = col.moving.length ? num(r[col.moving[0]]) : NaN
    const type = r[col.type[0]] ?? ''
    const file = col.filename.length ? r[col.filename[0]]?.trim() : ''
    if (file) filenames.set(`strava:${id}`, file)

    trips.push({
      id: `strava:${id}`,
      source: 'strava',
      sourceId: id,
      mode: stravaTypeToMode(type),
      subtype: type,
      name: col.name.length ? r[col.name[0]] : undefined,
      start,
      durationS: Number.isNaN(movingS) ? (elapsedS || 0) : movingS,
      elapsedS: elapsedS || 0,
      distanceM: Number.isNaN(distanceM) ? 0 : distanceM,
      elevationGainM: col.elevation.length ? (num(r[col.elevation[0]]) || undefined) : undefined,
      maxSpeedMs: col.maxSpeed.length ? (num(r[col.maxSpeed[col.maxSpeed.length - 1]]) || undefined) : undefined,
      virtual: /virtual|virtueel/i.test(type) || undefined,
      commute: col.commute.length ? r[col.commute[0]]?.toLowerCase() === 'true' : undefined,
    })
  }
  return { trips, skipped, filenames }
}

/** Accepteert de hele Strava-export (zip) of alleen activities.csv. */
export async function importStravaFile(
  file: File,
  onProgress?: (done: number, total: number) => void,
): Promise<{ trips: Trip[]; routes: Route[]; skipped: number }> {
  if (file.name.toLowerCase().endsWith('.csv')) {
    const r = parseStravaCsv(await file.text())
    return { ...r, routes: [] }
  }
  return importStravaSources(await listZip(file), onProgress)
}

/** Leest activities.csv en de bijbehorende routebestanden (GPX/TCX/FIT, eventueel gezipt). */
export async function importStravaSources(
  files: SourceFile[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ trips: Trip[]; routes: Route[]; skipped: number }> {
  const csv = files.find((f) => /(^|\/)activities\.csv$/i.test(f.path))
  if (!csv) throw new Error('Geen activities.csv gevonden in deze zip. Is dit de Strava-export?')
  const { trips, skipped, filenames } = parseStravaCsv(await csv.text())

  const prefix = csv.path.replace(/activities\.csv$/i, '')
  const byPath = new Map(files.map((f) => [f.path, f]))
  const routes: Route[] = []
  const todo = trips.filter((t) => filenames.has(t.id) && !t.virtual)
  let done = 0
  for (const t of todo) {
    const f = byPath.get(prefix + filenames.get(t.id))
    if (f) {
      try {
        const pts = parseTrackFile(f.path, await f.bytes())
        if (pts.length >= 2) {
          routes.push({ tripId: t.id, source: 'strava', coords: flatten(simplify(pts, 0.00005)) })
          const [lng0, lat0] = pts[0], [lng1, lat1] = pts[pts.length - 1]
          Object.assign(t, { startLat: lat0, startLng: lng0, endLat: lat1, endLng: lng1 })
        }
      } catch {
        // Een kapot routebestand mag de rest van de import niet tegenhouden.
      }
    }
    if (++done % 25 === 0) onProgress?.(done, todo.length)
  }
  return { trips, routes, skipped }
}

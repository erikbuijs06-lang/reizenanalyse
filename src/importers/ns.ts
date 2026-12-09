import { dataUrl } from '../lib/dataUrl'
import Papa from 'papaparse'
import type { Trip } from '../types'
import { haversineM } from '../lib/geo'
import type { RailNetwork } from '../lib/rail'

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
    cached = Promise.all([
      fetch(dataUrl(`stations/stations.json`)).then((r) => r.json() as Promise<Station[]>),
      fetch(dataUrl(`stations/tariefafstanden.json`)).then((r) => r.json() as Promise<{ codes: string[]; te: number[][] }>),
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
  checkin: ['check in', 'check-in', 'checkin', 'incheck', 'incheckt', 'starttijd', 'vertrektijd', 'begintijd', 'tijd check in', 'check-in tijd', 'inchecktijd'],
  from: ['vertrek', 'vertrekstation', 'van', 'departure', 'from', 'opstapplaats', 'opstaphalte', 'beginpunt', 'vertreklocatie'],
  checkout: ['check uit', 'check-uit', 'checkuit', 'uitcheck', 'uitgecheckt', 'eindtijd', 'aankomsttijd', 'check out', 'check-out', 'tijd check uit', 'check-uit tijd', 'uitchecktijd'],
  to: ['bestemming', 'aankomststation', 'naar', 'destination', 'to', 'uitstapplaats', 'uitstaphalte', 'eindpunt', 'aankomstlocatie'],
  amount: ['bedrag', 'kosten', 'prijs', 'amount', 'ritprijs', 'reiskosten', 'bedrag (eur)', 'bedrag €'],
  transaction: ['transactie', 'transactietype', 'transaction', 'omschrijving', 'soort'],
  class: ['klasse', 'class'],
  product: ['product', 'reisproduct', 'abonnement'],
  remarks: ['opmerkingen', 'opmerking', 'comments', 'remarks'],
}
type ColKey = keyof typeof COLUMNS

/** Als de exacte naam niet bekend is: herkennen aan woorden in de kolomnaam. */
const FUZZY: Partial<Record<ColKey, (h: string) => boolean>> = {
  date: (h) => /(datum|date)/.test(h) && !/(tijd|time)/.test(h),
  checkin: (h) => /(check.?in|incheck|vertrektijd|starttijd|begintijd)/.test(h) && !/(uit|out)/.test(h),
  checkout: (h) => /(check.?uit|uitcheck|check.?out|aankomsttijd|eindtijd)/.test(h),
  from: (h) => /(vertrek|^van\b|departure|^from|opstap|beginpunt)/.test(h) && !/(tijd|time|datum|date)/.test(h),
  to: (h) => /(bestemming|^naar\b|destination|^to\b|uitstap|aankomst|eindpunt)/.test(h) && !/(tijd|time|datum|date)/.test(h),
  amount: (h) => /(bedrag|kosten|prijs|amount|€)/.test(h),
  transaction: (h) => /(transactie|transaction)/.test(h),
  class: (h) => /(klasse|class)/.test(h),
  remarks: (h) => /(opmerking|comment|remark)/.test(h),
}

const TIME_RE = /^\d{1,2}[:.]\d{2}(:\d{2})?$/
/** Kolommen waarvan (bijna) alle gevulde waarden een tijd zijn, zoals 08:12. */
function timeColumns(rows: string[][], exclude: Set<number>): number[] {
  const n = Math.max(...rows.slice(0, 200).map((r) => r.length))
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    if (exclude.has(i)) continue
    const vals = rows.slice(1, 201).map((r) => (r[i] ?? '').trim()).filter(Boolean)
    if (vals.length >= 3 && vals.filter((v) => TIME_RE.test(v)).length / vals.length > 0.8) out.push(i)
  }
  return out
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
  /** Welke kolom voor wat is gebruikt (voor controle). */
  columns: Partial<Record<string, string>>
  /** Namen die geen treinstation zijn (bus-, tram- of metrohaltes). */
  otherStops: number
}

/** Herkent of een CSV een NS- of OV-chipkaartexport lijkt (en geen Strava). */
export function looksLikeNsCsv(firstLine: string): boolean {
  const h = norm(firstLine)
  return /(vertrek|departure|van)/.test(h) && /(bestemming|destination|naar)/.test(h) && /(datum|date)/.test(h)
}

export function parseNsCsv(text: string, data: StationData, rail?: RailNetwork): NsImport {
  const rows = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: true }).data
  if (!rows.length) throw new Error('Leeg bestand')
  const header = rows[0].map(norm)
  const keys = Object.keys(COLUMNS) as ColKey[]
  const c = {} as Record<ColKey, number>
  const used = new Set<number>()
  // 1. exacte namen, 2. woorden in de naam, 3. (tijden) herkennen aan de inhoud
  for (const k of keys) { c[k] = header.findIndex((h, i) => !used.has(i) && COLUMNS[k].includes(h)); if (c[k] >= 0) used.add(c[k]) }
  for (const k of keys) {
    if (c[k] >= 0 || !FUZZY[k]) continue
    c[k] = header.findIndex((h, i) => !used.has(i) && FUZZY[k]!(h))
    if (c[k] >= 0) used.add(c[k])
  }
  if (c.checkin < 0 || c.checkout < 0) {
    const times = timeColumns(rows, used)
    if (c.checkin < 0 && times.length) { c.checkin = times.shift()!; used.add(c.checkin) }
    if (c.checkout < 0 && times.length) { c.checkout = times.shift()!; used.add(c.checkout) }
  }
  if (c.date < 0 || c.from < 0) {
    throw new Error(`Dit herken ik niet als NS- of OV-chipkaartexport. Gevonden kolommen: ${rows[0].join(', ')}. Stuur deze melding naar Claude, dan pas ik de import aan.`)
  }
  const get = (r: string[], k: ColKey) => (c[k] >= 0 ? (r[c[k]] ?? '').trim() : '')

  const trips: Trip[] = []
  const checkinsOnly: { start: number; from: string; missed: boolean; row: string[] }[] = []
  let skipped = 0, otherStops = 0
  const seen = new Set<string>()

  /** Reizen waarvan we alleen de uitchecktijd kennen: inchecktijd zoeken we straks in een losse check-inregel. */
  const needsStart = new Map<string, number>() // trip-id → uitchecktijd
  const makeTrip = (r: string[], from: string, to: string | undefined, start: number, end: number, missed: boolean, startUnknown = false) => {
    const a = findStation(from, data)
    const b = to ? findStation(to, data) : undefined
    if (!a || (to && !b)) otherStops++
    const isTrain = !!a && (!to || !!b)
    const tariffDist = a && b ? railKm(a, b, data) : undefined
    const onRail = a && b && rail ? rail.route(a.code, b.code) : undefined
    const dist = onRail ? { km: onRail.meters / 1000, tariff: false } : tariffDist
    // Reistijd alleen als die klopt: zonder in- of uitchecktijd, of langer dan 12 uur, weten we hem niet.
    let durationS = !Number.isNaN(end) && !Number.isNaN(start) ? Math.round((end - start) / 1000) : 0
    if (durationS < 0 || durationS > 12 * 3600) durationS = 0
    const id = `ns:${start}:${normalizeStation(from)}`
    if (seen.has(id)) return
    seen.add(id)
    if (startUnknown) needsStart.set(id, end)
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
        missedCheckout: missed || undefined, tariffDistance: dist?.tariff || undefined, railDistance: onRail ? true : undefined,
      },
    })
  }

  for (const r of rows.slice(1)) {
    const from = get(r, 'from'), to = get(r, 'to')
    const tx = `${get(r, 'transaction')} ${get(r, 'remarks')}`
    const date = get(r, 'date'), tin = get(r, 'checkin'), tout = get(r, 'checkout')
    const missed = /niet uitgecheckt|vergeten|correctie|instaptarief|boete|not checked out|missed check/i.test(tx)
    const hasIn = TIME_RE.test(tin) || /\d{1,2}[:.]\d{2}/.test(date)
    const hasOut = TIME_RE.test(tout)
    let start = hasIn ? parseNsDateTime(date, tin) : NaN
    let end = hasOut ? parseNsDateTime(date, tout) : NaN
    if (!Number.isNaN(start) && !Number.isNaN(end) && end < start) end += 86400000 // over middernacht
    // Geen inchecktijd maar wel uitchecktijd: voorlopig op het uitcheckmoment zetten (reistijd nog onbekend).
    const startUnknown = Number.isNaN(start) && !Number.isNaN(end)
    if (startUnknown) start = end
    if (Number.isNaN(start)) start = parseNsDateTime(date)
    if (!from || Number.isNaN(start)) { skipped++; continue } // bijv. "Saldo opgeladen"

    if (!to) {
      // Alleen een check-in: hoort meestal bij een check-uitregel verderop. Later bekijken.
      checkinsOnly.push({ start, from, missed, row: r })
      continue
    }
    makeTrip(r, from, to, start, end, missed, startUnknown)
  }

  // Losse check-ins koppelen aan een reis vanaf hetzelfde station:
  //  a) reis zonder inchecktijd: de laatste check-in in de 6 uur vóór het uitchecken geeft de inchecktijd;
  //  b) reis die binnen 5 minuten van de check-in begon: hoort erbij.
  // Een check-in zonder reis telt alleen als "vergeten uit te checken" als het bestand dat zelf zegt.
  checkinsOnly.sort((a, b) => a.start - b.start)
  const usedCheckin = new Set<number>()
  const station = (n: string) => normalizeStation(findStation(n, data)?.name ?? n)
  for (const t of trips) {
    const end = needsStart.get(t.id)
    if (end === undefined) continue
    let best = -1
    checkinsOnly.forEach((ci, i) => {
      if (!usedCheckin.has(i) && ci.start <= end && end - ci.start <= 6 * 3600000 && station(ci.from) === station(t.ov!.from)) best = i
    })
    if (best >= 0) {
      usedCheckin.add(best)
      t.start = checkinsOnly[best].start
      t.durationS = t.elapsedS = Math.round((end - t.start) / 1000)
    }
  }
  const byFrom = new Map<string, number[]>()
  for (const t of trips) {
    const k = normalizeStation(t.ov!.from)
    byFrom.set(k, [...(byFrom.get(k) ?? []), t.start])
  }
  for (const [i, ci] of checkinsOnly.entries()) {
    if (usedCheckin.has(i)) continue
    const matched = (byFrom.get(station(ci.from)) ?? []).some((s) => Math.abs(s - ci.start) <= 5 * 60000)
    if (matched) continue
    if (ci.missed) makeTrip(ci.row, ci.from, undefined, ci.start, NaN, true)
    else skipped++
  }
  trips.sort((a, b) => a.start - b.start)
  return { trips, skipped, otherStops, columns: Object.fromEntries(keys.filter((k) => c[k] >= 0).map((k) => [k, rows[0][c[k]]])) }
}

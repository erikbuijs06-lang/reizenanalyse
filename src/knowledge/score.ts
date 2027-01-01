import type { Mode, Photo, Trip, Visit } from '../types'
import { unflatten } from '../lib/geo'
import { lngLatToTile } from '../achievements/points'
import { pointInMultiPolygon, type Regions, type RegionFeature } from '../achievements/regions'

/**
 * Gebiedskennis: hoe goed ken je een gemeente, provincie, regio of land?
 *
 * Niet alleen óf je er was, maar hoe. Door Duitsland heen rijden is iets anders dan er een week wandelen.
 * Per gebied tellen vier dingen mee:
 *  - spreiding: welk deel van het gebied je echt hebt gezien (vakjes op de kaart, het fijnste vervoer telt)
 *  - tijd: hoeveel uur je er doorbracht (lopen en verblijven tellen zwaarder dan erdoorheen rijden)
 *  - dagen: op hoeveel verschillende dagen je er was (terugkomen maakt je een kenner)
 *  - veelzijdigheid: in verschillende seizoenen, en ook op eigen kracht
 * Grote gebieden hebben grotere vakjes en meer tijd nodig, zodat een land en een gemeente eerlijk te vergelijken zijn.
 */

/** Hoe zwaar een plek telt, naar hoe je er was. Langzaam en dichtbij = je leert een gebied echt kennen. */
export const MODE_WEIGHT: Record<Mode | 'visit' | 'photo', number> = {
  walking: 1, running: 1, visit: 1, photo: 0.9, cycling: 0.8, water: 0.5, transit: 0.45, other: 0.4, car: 0.35, train: 0.15, flight: 0.1,
}

export interface Sample {
  lng: number; lat: number
  /** Moment op deze plek (bij een rit: geschat langs de route) */
  t: number
  hours: number; w: number; human: boolean; mode: Mode | 'visit' | 'photo'; climb?: number; trip?: string
  /** Begin- of eindpunt van een rit: daar was je echt */
  edge?: boolean
  /** Einde van een verblijf (bezoek) */
  end?: number
}

/** Plekken door de tijd heen, met hoeveel uur en hoe zwaar ze tellen (elke ~500 m langs een route). */
export function samplesFrom(trips: Trip[], routes: Map<string, number[]>, visits: Visit[], photos: Photo[] = []): Sample[] {
  const out: Sample[] = []
  for (const t of trips) {
    if (t.virtual) continue
    const human = t.mode === 'walking' || t.mode === 'running' || t.mode === 'cycling'
    const w = MODE_WEIGHT[t.mode]
    const hoursTotal = Math.max(t.durationS, 60) / 3600
    const climb = t.distanceM > 1000 ? (t.elevationGainM ?? 0) / (t.distanceM / 1000) : 0
    const flat = routes.get(t.id)
    const pts: [number, number][] = []
    if (flat && flat.length >= 4 && t.mode !== 'flight') {
      const c = unflatten(flat)
      let acc = 0
      pts.push(c[0])
      for (let i = 1; i < c.length; i++) {
        acc += Math.hypot(c[i][0] - c[i - 1][0], (c[i][1] - c[i - 1][1]) * 1.6)
        if (acc >= 0.005) { pts.push(c[i]); acc = 0 }
      }
      pts.push(c[c.length - 1])
    } else {
      const n = flat?.length ?? 0
      const s = t.startLng != null && t.startLat != null ? [t.startLng, t.startLat] : n >= 2 ? [flat![0], flat![1]] : undefined
      const e = t.endLng != null && t.endLat != null ? [t.endLng, t.endLat] : n >= 2 ? [flat![n - 2], flat![n - 1]] : undefined
      if (s) pts.push(s as [number, number])
      if (e) pts.push(e as [number, number])
    }
    if (!pts.length) continue
    // Bij een vlucht zit je de reistijd niet op het vliegveld: weinig uren op begin en eind
    const per = t.mode === 'flight' ? 0.5 : hoursTotal / pts.length
    // Tijdstip per punt langs de route, zodat een rit over middernacht ook de volgende dag telt
    const dur = Math.max(t.durationS, t.elapsedS ?? 0) * 1000
    pts.forEach(([lng, lat], i) => out.push({ lng, lat, t: t.start + (pts.length > 1 ? (dur * i) / (pts.length - 1) : 0), hours: per, w, human, mode: t.mode, climb, trip: t.id, ...(i === 0 || i === pts.length - 1 ? { edge: true } : {}) }))
  }
  for (const v of visits) {
    const hours = Math.min(Math.max(0, (v.end - v.start) / 3.6e6), 24 * 21)
    out.push({ lng: v.lng, lat: v.lat, t: v.start, end: v.start + hours * 3.6e6, hours, w: MODE_WEIGHT.visit, human: false, mode: 'visit' })
  }
  for (const p of photos) if (p.takenAt > 0) out.push({ lng: p.lng, lat: p.lat, t: p.takenAt, hours: 0.05, w: MODE_WEIGHT.photo, human: false, mode: 'photo' })
  return out
}

export type RegionKind = 'land' | 'regio' | 'prov' | 'gem'
export const KIND_LABEL: Record<RegionKind, string> = { land: 'Landen', regio: "Regio's", prov: 'Provincies', gem: 'Gemeenten' }

export interface Level { min: number; title: string; emoji: string }
export const LEVELS: Level[] = [
  { min: 0, title: 'Doorreiziger', emoji: '🚄' },
  { min: 10, title: 'Bezoeker', emoji: '🧳' },
  { min: 25, title: 'Verkenner', emoji: '🧭' },
  { min: 45, title: 'Kenner', emoji: '🎓' },
  { min: 65, title: 'Insider', emoji: '🔑' },
  { min: 85, title: 'Local', emoji: '🏡' },
]
export const levelOf = (score: number) => [...LEVELS].reverse().find((l) => score >= l.min)!

export interface KnowledgeRegion {
  id: string
  kind: RegionKind
  code: string
  name: string
  /** Land waar het gebied in ligt (ISO-code) */
  country: string
  score: number
  parts: { spread: number; time: number; days: number; variety: number }
  tilesSeen: number
  tilesTotal: number
  days: number
  /** Het deel van `days` waarop je er alleen doorheen reisde */
  daysThrough: number
  /** Tijd in het gebied, inclusief aangevulde gaten */
  hours: number
  /** Het deel van `hours` dat geschat is (gaten tussen twee momenten in hetzelfde gebied) */
  hoursGuessed: number
  first: number
  tip: string
  /** De getallen waarmee de score is uitgerekend, om de formule te kunnen tonen */
  calc: ScoreCalc
}

export interface ScoreCalc { tiles: number; tilesTotal: number; hours: number; hoursScale: number; days: number; daysFull: number; seasons: number; human: boolean }

interface Acc { tiles: Map<number, number>; samples: Sample[]; gaps: Sample[]; seasons: Set<number>; human: boolean; first: number }

/** Zoomniveau voor de vakjes: zo dat er hooguit ±1500 in de omhullende rechthoek van het gebied passen. */
export function zoomFor(bbox: [number, number, number, number]): number {
  for (let z = 15; z > 3; z--) {
    const [x0, y1] = lngLatToTile(bbox[0], bbox[1], z), [x1, y0] = lngLatToTile(bbox[2], bbox[3], z)
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 1500) return z
  }
  return 4
}

const bboxOf = (f: RegionFeature<unknown>): [number, number, number, number] => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const poly of f.geometry.coordinates) for (const [x, y] of poly[0]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

/** Aantal vakjes (op zoom z) waarvan het midden in het gebied ligt. */
export function tilesInRegion(f: RegionFeature<unknown>, z: number): number {
  const b = bboxOf(f)
  const [x0, y1] = lngLatToTile(b[0], b[1], z), [x1, y0] = lngLatToTile(b[2], b[3], z)
  const n = 2 ** z
  let count = 0
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const lng = ((x + 0.5) / n) * 360 - 180
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI
    if (pointInMultiPolygon(lng, lat, f.geometry.coordinates)) count++
  }
  return Math.max(1, count)
}

const sat = (x: number, k: number) => 1 - Math.exp(-x / k)

/** Hoe zwaar elk onderdeel telt: samen 100 punten */
export const SCORE_MAX = { spread: 42, time: 20, days: 28, variety: 10 } as const

/** De score (0-100) uit de vier onderdelen. Los te testen. */
export function scoreParts(a: { tilesSeenWeighted: number; tilesTotal: number; hours: number; days: number; seasons: number; human: boolean; areaKm2: number }) {
  const spread = Math.min(1, Math.sqrt(a.tilesSeenWeighted / a.tilesTotal))
  const size = Math.max(1, a.areaKm2)
  // Hoe groter het gebied, hoe meer uren en dagen je nodig hebt
  const hoursScale = 6 * Math.sqrt(size) ** 0.8
  // Alle punten voor dagen na ±2 maanden in een gemeente van 100 km², oplopend tot ±een half jaar in een groot land
  const daysFull = Math.round(60 * (size / 100) ** 0.125)
  const time = sat(a.hours, hoursScale)
  // Logaritmisch: de eerste dagen leveren het meeste op, daarna steeds iets minder
  const days = Math.min(1, Math.log(1 + (20 * a.days) / daysFull) / Math.log(21))
  const variety = Math.min(1, (a.seasons / 4) * 0.7 + (a.human ? 0.3 : 0))
  const score = Math.round(SCORE_MAX.spread * spread + SCORE_MAX.time * time + SCORE_MAX.days * days + SCORE_MAX.variety * variety)
  return { score: Math.min(100, score), parts: { spread, time, days, variety }, hoursScale, daysFull }
}

function tipFor(r: { parts: KnowledgeRegion['parts']; kind: RegionKind; score: number }): string {
  if (r.score >= 85) return 'Je kent dit gebied als je broekzak. Echt een local.'
  const { spread, time, days, variety } = r.parts
  const weakest = [['spread', spread * 0.42], ['time', time * 0.2], ['days', days * 0.28], ['variety', variety * 0.1 + 0.05]] as const
  const [k] = [...weakest].sort((a, b) => a[1] - b[1])[0]
  if (k === 'spread') return r.kind === 'land' || r.kind === 'regio' ? 'Grootste winst: ga eens naar een deel waar je nog nooit was, liefst niet alleen er doorheen.' : 'Grootste winst: verken nieuwe buurten, het liefst lopend of op de fiets.'
  if (k === 'days') return 'Grootste winst: kom vaker terug. Elke nieuwe dag telt.'
  if (k === 'time') return 'Grootste winst: blijf eens langer, in plaats van er alleen doorheen te reizen.'
  return 'Grootste winst: kom in een ander seizoen, of verken het eens lopend of fietsend.'
}

const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }

export interface PresenceDay { modes: Set<string>; /** 1 = je was er echt, lager = alleen erdoorheen gereisd (weging van het vervoer) */ w: number }

/**
 * Op welke dagen was je in een gebied? (De punten moeten al in het gebied liggen.) Elke dag telt, ook als je er
 * alleen kort doorheen reed of met de trein langskwam. Overvliegen niet: van een vlucht kennen we alleen begin en eind.
 * `w` is 1 als je er echt was (verblijf, lopen, fietsen, een foto, begin of eind van een rit) en anders de weging van
 * het vervoer. In de score tellen alleen dagen met w = 1: erdoorheen reizen zit al in de vakjes en de uren, en anders
 * "ken" je een gemeente waar je trein elke dag langskomt. De sleutel is middernacht van die dag.
 */
export function presenceDays(samples: Sample[]): Map<number, PresenceDay> {
  const days = new Map<number, PresenceDay>()
  const mark = (d: number, m: string, w: number) => {
    const x = days.get(d)
    if (x) { x.modes.add(m); if (w > x.w) x.w = w } else days.set(d, { modes: new Set([m]), w })
  }
  for (const s of samples) {
    if (s.mode === 'visit') {
      const last = midnight(Math.max(s.t, (s.end ?? s.t) - 60000))
      for (let d = midnight(s.t), n = 0; d <= last && n < 60; n++) { mark(d, 'visit', 1); const x = new Date(d); x.setDate(x.getDate() + 1); d = x.getTime() }
    } else mark(midnight(s.t), s.mode, s.mode === 'photo' || s.human || s.edge ? 1 : s.w)
  }
  return days
}

const DAY = 86400000
/** Zo lang mag een gat zonder gegevens duren om het nog aan te vullen; na of voor een vlucht langer */
const GAP_MAX = 4 * DAY, GAP_MAX_FLIGHT = 21 * DAY

export interface Gap { a: Sample; b: Sample; stay: Sample }

/**
 * Gaten zonder gegevens (je zat in je hotel, je telefoon legde niets vast). Was je ervoor én erna in hetzelfde
 * gebied, dan was je daar vrijwel zeker ook ertussen. Of dat zo is hangt van het gebied af (wel dezelfde
 * provincie, niet dezelfde gemeente), dus dat controleert de aanroeper met `a` en `b`.
 * Geef alle punten mee, ook die buiten het gebied: anders lijkt een tussenstop elders een gat.
 */
export function gapsBetween(samples: Sample[]): Gap[] {
  const endOf = (s: Sample) => (s.mode === 'visit' && s.end ? s.end : s.t + s.hours * 3.6e6)
  const out: Gap[] = []
  let last: Sample | undefined
  for (const s of [...samples].sort((x, y) => x.t - y.t)) {
    if (last) {
      const from = endOf(last), len = s.t - from
      const max = last.mode === 'flight' || s.mode === 'flight' ? GAP_MAX_FLIGHT : GAP_MAX
      // Binnen één rit is een gat geen verblijf maar gewoon de weg ertussen
      if (len >= 60000 && len <= max && !(s.trip && s.trip === last.trip)) {
        out.push({ a: last, b: s, stay: { lng: last.lng, lat: last.lat, t: from, end: s.t, hours: len / 3.6e6, w: MODE_WEIGHT.visit, human: false, mode: 'visit' } })
      }
    }
    if (!last || endOf(s) >= endOf(last)) last = s
  }
  return out
}

/** Uren in het gebied zonder dubbel tellen: overlappende tijd (bijv. een bezoek én een rit) telt één keer. */
export function presenceHours(samples: Sample[]): number {
  const iv = samples.map((s) => [s.t, s.mode === 'visit' && s.end ? s.end : s.t + s.hours * 3.6e6] as [number, number]).sort((a, b) => a[0] - b[0])
  let total = 0, cs = -Infinity, ce = -Infinity
  for (const [a, b] of iv) {
    if (a > ce) { if (ce > cs) total += ce - cs; cs = a; ce = b } else ce = Math.max(ce, b)
  }
  if (ce > cs) total += ce - cs
  return total / 3.6e6
}

/**
 * Uren voor de score, gewogen naar vervoer en zonder dubbel tellen. Staat dezelfde tijd er twee keer in (een wandeling
 * in Strava én in de Tijdlijn), dan telt die één keer, met de zwaarste weging van de twee.
 */
export function weightedHours(samples: Sample[]): number {
  const weights = [...new Set(samples.map((s) => s.w))].sort((a, b) => b - a)
  const active = new Map(weights.map((w) => [w, 0]))
  const events: [number, number, number][] = []
  for (const s of samples) {
    const end = s.mode === 'visit' && s.end ? s.end : s.t + s.hours * 3.6e6
    if (end > s.t) events.push([s.t, s.w, 1], [end, s.w, -1])
  }
  events.sort((a, b) => a[0] - b[0])
  let total = 0, prev = 0
  for (const [t, w, step] of events) {
    const top = weights.find((x) => active.get(x)! > 0)
    if (top !== undefined) total += (t - prev) * top
    active.set(w, active.get(w)! + step)
    prev = t
  }
  return total / 3.6e6
}
const seasonOf = (t: number) => Math.floor(((new Date(t).getMonth() + 1) % 12) / 3)

/** Kennisscore per gebied voor alle gebieden waar je ooit was. */
export function computeKnowledge(samples: Sample[], regions: Regions, gaps: Gap[] = gapsBetween(samples)): KnowledgeRegion[] {
  const provFeature = new Map(regions.provincies.map((p) => [p.properties.code, p]))
  type Meta = { kind: RegionKind; code: string; name: string; country: string; feature: RegionFeature<unknown>; zoom: number }
  const meta = new Map<string, Meta>()
  const acc = new Map<string, Acc>()
  const cellCache = new Map<string, string[]>()

  const keysAt = (lng: number, lat: number): string[] => {
    const ck = `${Math.round(lng * 100)},${Math.round(lat * 100)}`
    const hit = cellCache.get(ck)
    if (hit) return hit
    const keys: string[] = []
    const add = (kind: RegionKind, code: string, name: string, country: string, feature: RegionFeature<unknown>) => {
      const id = `${kind}:${code}`
      if (!meta.has(id)) meta.set(id, { kind, code, name, country, feature, zoom: zoomFor(bboxOf(feature)) })
      keys.push(id)
    }
    const inNl = lng > 3.2 && lng < 7.3 && lat > 50.7 && lat < 53.6
    const g = inNl ? regions.gemeenten.lookupNear(lng, lat, 0.01) : undefined
    if (g) {
      add('gem', g.properties.code, g.properties.name, 'NL', g)
      const pf = provFeature.get(g.properties.prov)
      if (pf) add('prov', pf.properties.code, pf.properties.name, 'NL', pf)
    }
    const c = regions.countries.lookupNear(lng, lat, g ? 0.05 : 0.03)
    if (c) {
      add('land', c.properties.code, c.properties.name, c.properties.code, c)
      if (!g) {
        const a = regions.admin1.lookupNear(lng, lat, 0.02)
        if (a && a.properties.country === c.properties.code) add('regio', a.properties.code, a.properties.name, a.properties.country, a)
      }
    } else if (g) {
      const nl = regions.countries.features.find((f) => f.properties.code === 'NL')
      if (nl) add('land', 'NL', 'Nederland', 'NL', nl)
    }
    cellCache.set(ck, keys)
    return keys
  }

  for (const s of samples) {
    for (const id of keysAt(s.lng, s.lat)) {
      const m = meta.get(id)!
      let a = acc.get(id)
      if (!a) acc.set(id, (a = { tiles: new Map(), samples: [], gaps: [], seasons: new Set(), human: false, first: s.t }))
      const [tx, ty] = lngLatToTile(s.lng, s.lat, m.zoom)
      const tk = tx * 2 ** 20 + ty
      if ((a.tiles.get(tk) ?? 0) < s.w) a.tiles.set(tk, s.w)
      a.samples.push(s)
      if (s.human) a.human = true
      if (s.t < a.first) a.first = s.t
    }
  }

  for (const g of gaps) {
    const after = keysAt(g.b.lng, g.b.lat)
    for (const id of keysAt(g.a.lng, g.a.lat)) if (after.includes(id)) {
      const a = acc.get(id)
      if (a) a.gaps.push(g.stay)
    }
  }

  const out: KnowledgeRegion[] = []
  for (const [id, a] of acc) {
    const m = meta.get(id)!
    const total = tilesInRegion(m.feature, m.zoom)
    // Oppervlakte van één vakje op deze breedte, voor de schaal van tijd en dagen
    const lat = (bboxOf(m.feature)[1] + bboxOf(m.feature)[3]) / 2
    const tileKm = (40075 * Math.cos((lat * Math.PI) / 180)) / 2 ** m.zoom
    const areaKm2 = total * tileKm * tileKm
    let weighted = 0
    for (const w of a.tiles.values()) weighted += w
    const withGaps = a.gaps.length ? a.samples.concat(a.gaps) : a.samples
    const days = presenceDays(withGaps)
    const hours = presenceHours(withGaps), hoursW = weightedHours(withGaps)
    let daysThrough = 0
    for (const [d, x] of days) { if (x.w < 1) daysThrough++; if (x.w >= 0.3) a.seasons.add(seasonOf(d)) }
    const { score, parts, hoursScale, daysFull } = scoreParts({ tilesSeenWeighted: weighted, tilesTotal: total, hours: hoursW, days: days.size - daysThrough, seasons: a.seasons.size, human: a.human, areaKm2 })
    out.push({
      id, kind: m.kind, code: m.code, name: m.name, country: m.country, score, parts,
      tilesSeen: Math.min(a.tiles.size, total), tilesTotal: total, days: days.size, daysThrough, hours, hoursGuessed: Math.max(0, hours - presenceHours(a.samples)), first: a.first,
      tip: tipFor({ parts, kind: m.kind, score }),
      calc: { tiles: weighted, tilesTotal: total, hours: hoursW, hoursScale, days: days.size - daysThrough, daysFull, seasons: a.seasons.size, human: a.human },
    })
  }
  return out.sort((x, y) => y.score - x.score)
}

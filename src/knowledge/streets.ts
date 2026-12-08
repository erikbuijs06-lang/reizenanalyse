import { haversineM } from '../lib/geo'
import { pointInMultiPolygon, type MultiPolygon } from '../achievements/regions'

/**
 * Straten ontdekken: welk deel van de straten in een gemeente heb je al gezien?
 * De straten komen (alleen als je dat wilt) van OpenStreetMap via de Overpass-API, en worden daarna in je eigen
 * browser bewaard. Een stukje straat telt als "gezien" als een van je routes er binnen ±30 m langs kwam.
 */

export interface StreetArea {
  code: string
  name: string
  fetchedAt: number
  /** Platte coördinatenlijsten [lng, lat, lng, lat, …], één per straat(deel) */
  ways: number[][]
  totalM?: number
  seenM?: number
  computedAt?: number
  seenLines?: number[][]
  openLines?: number[][]
}

export const STREETS_CONSENT_KEY = 'mijn-reizen:straten-toestemming'
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']
// Straten waar je kunt komen: geen snelwegen, geen opritten of losse voetpaadjes
const HIGHWAYS = 'primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|cycleway|road'

export function overpassQuery(bbox: [number, number, number, number]) {
  const [w, s, e, n] = bbox
  return `[out:json][timeout:90];way["highway"~"^(${HIGHWAYS})$"](${s},${w},${n},${e});out geom;`
}

interface OverpassWay { type: string; geometry?: { lat: number; lon: number }[] }

/** Zet een Overpass-antwoord om naar platte lijnen, alleen de stukken binnen de gemeentegrens. */
export function parseOverpass(json: { elements?: OverpassWay[] }, polygon: MultiPolygon): number[][] {
  const out: number[][] = []
  for (const el of json.elements ?? []) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue
    // Opknippen bij de grens: alleen de delen waarvan de punten binnen de gemeente liggen
    let cur: number[] = []
    for (const g of el.geometry) {
      if (pointInMultiPolygon(g.lon, g.lat, polygon)) cur.push(g.lon, g.lat)
      else { if (cur.length >= 4) out.push(cur); cur = [] }
    }
    if (cur.length >= 4) out.push(cur)
  }
  return out
}

/** Foutmelding uit een Overpass-antwoord in HTML/XML halen (de servers sturen dan geen JSON). */
export function overpassError(text: string): string {
  const title = text.match(/<title>([^<]+)<\/title>/)?.[1]
  const plain = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const m = plain.match(/Error\s*:\s*(.+?)(?:$| {2}|\. )/)
  return (m?.[1] ?? (title && title !== 'OSM3S Response' ? title : 'onbekende fout')).trim().slice(0, 140)
}

/** Straten via OpenStreetMap (Overpass). Reserve als PDOK niet werkt, en voor gebieden buiten Nederland. */
export async function fetchStreetsOsm(bbox: [number, number, number, number], polygon: MultiPolygon, signal?: AbortSignal): Promise<number[][]> {
  let lastErr = ''
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: overpassQuery(bbox) }), signal })
      const text = await res.text()
      if (!res.ok || !text.trimStart().startsWith('{')) { lastErr = `${res.status} ${overpassError(text)}`; continue }
      return parseOverpass(JSON.parse(text), polygon)
    } catch (e) {
      if (signal?.aborted) throw e
      lastErr = e instanceof Error ? e.message : String(e)
    }
  }
  throw new Error(`De OpenStreetMap-servers doen het nu niet (${lastErr}). Probeer het later opnieuw.`)
}

// ---------- PDOK: Nationaal Wegenbestand (NWB) van Rijkswaterstaat ----------
const PDOK = 'https://service.pdok.nl/rws/nwbwegen/wfs/v1_0'
/** Soorten weg die meetellen: gewone rijbanen, fiets- en voetpaden, erven, parallelwegen. Geen snelwegen of op- en afritten. */
const PDOK_KEEP = new Set(['RB', 'NRB', 'FP', 'VP', 'ERF', 'PAR', 'PP'])

interface PdokFeature { properties: { wegbehsrt?: string; bstCode?: string }; geometry?: { type: string; coordinates: number[][] | number[][][] } }

/** Zet een pagina PDOK-wegvakken om naar platte lijnen (afgerond op ±10 cm). */
export function parsePdok(json: { features?: PdokFeature[] }): number[][] {
  const out: number[][] = []
  const r = (x: number) => Math.round(x * 1e6) / 1e6
  for (const f of json.features ?? []) {
    const { wegbehsrt, bstCode } = f.properties ?? {}
    if (wegbehsrt === 'R' || (bstCode && !PDOK_KEEP.has(bstCode)) || !f.geometry) continue
    const lines = (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][]
    for (const l of lines) if (l.length >= 2) out.push(l.flatMap(([x, y]) => [r(x), r(y)]))
  }
  return out
}

/**
 * Alle straten van een Nederlandse gemeente uit het Nationaal Wegenbestand (open data van de overheid, via PDOK).
 * Per 1000 wegvakken; `code` is bijv. "GM0344".
 */
export async function fetchStreetsNl(code: string, onProgress?: (n: number) => void, signal?: AbortSignal): Promise<number[][]> {
  const id = String(parseInt(code.replace(/\D/g, ''), 10))
  const filter = `<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:PropertyIsEqualTo><fes:ValueReference>gmeId</fes:ValueReference><fes:Literal>${id}</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>`
  const out: number[][] = []
  for (let start = 0; start < 200_000; start += 1000) {
    const q = new URLSearchParams({
      service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: 'nwbwegen:wegvakken', outputFormat: 'application/json',
      srsName: 'EPSG:4326', count: '1000', startIndex: String(start), sortBy: 'objectid', propertyName: 'objectid,wegbehsrt,bstCode,geom', filter,
    })
    const res = await fetch(`${PDOK}?${q}`, { signal })
    if (!res.ok) throw new Error(`PDOK gaf fout ${res.status}`)
    const json = await res.json() as { features?: PdokFeature[] }
    out.push(...parsePdok(json))
    onProgress?.(start + (json.features?.length ?? 0))
    if ((json.features?.length ?? 0) < 1000) break
  }
  return out
}

/** Eerst PDOK (betrouwbaar, alle Nederlandse straten), anders OpenStreetMap. */
export async function fetchStreets(code: string, bbox: [number, number, number, number], polygon: MultiPolygon, onProgress?: (n: number) => void): Promise<number[][]> {
  try {
    const ways = await fetchStreetsNl(code, onProgress)
    if (ways.length) return ways
  } catch { /* dan OpenStreetMap */ }
  return fetchStreetsOsm(bbox, polygon)
}

// Raster van ~25 m waarin we bijhouden waar je routes langs kwamen
const CELL_LAT = 0.00022
const cellKey = (lng: number, lat: number, cellLng: number) => `${Math.floor(lng / cellLng)},${Math.floor(lat / CELL_LAT)}`

/** Alle plekken langs je routes (elke ~10 m), binnen de omhullende rechthoek van het gebied. */
export function trackCells(tracks: number[][], bbox: [number, number, number, number]): { cells: Set<string>; cellLng: number } {
  const lat = (bbox[1] + bbox[3]) / 2
  const cellLng = CELL_LAT / Math.max(0.2, Math.cos((lat * Math.PI) / 180))
  const pad = 0.003
  const inBox = (x: number, y: number) => x >= bbox[0] - pad && x <= bbox[2] + pad && y >= bbox[1] - pad && y <= bbox[3] + pad
  const cells = new Set<string>()
  for (const f of tracks) {
    for (let i = 0; i + 3 < f.length; i += 2) {
      const [x0, y0, x1, y1] = [f[i], f[i + 1], f[i + 2], f[i + 3]]
      if (!inBox(x0, y0) && !inBox(x1, y1)) continue
      const n = Math.min(2000, Math.max(1, Math.ceil(haversineM(y0, x0, y1, x1) / 10)))
      for (let k = 0; k <= n; k++) cells.add(cellKey(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, cellLng))
    }
  }
  return { cells, cellLng }
}

/** Welk deel van de straten je zag. Geeft ook de geziene en nog open stukken terug, om op de kaart te tekenen. */
export function coverage(ways: number[][], track: { cells: Set<string>; cellLng: number }) {
  let totalM = 0, seenM = 0
  const seenLines: number[][] = [], openLines: number[][] = []
  const near = (lng: number, lat: number) => {
    const gx = Math.floor(lng / track.cellLng), gy = Math.floor(lat / CELL_LAT)
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (track.cells.has(`${gx + dx},${gy + dy}`)) return true
    return false
  }
  for (const w of ways) {
    let run: number[] = [], runSeen: boolean | null = null
    const flush = () => { if (run.length >= 4) (runSeen ? seenLines : openLines).push(run); run = [] }
    for (let i = 0; i + 3 < w.length; i += 2) {
      const [x0, y0, x1, y1] = [w[i], w[i + 1], w[i + 2], w[i + 3]]
      const len = haversineM(y0, x0, y1, x1)
      // Stukjes van ±20 m apart beoordelen
      const n = Math.max(1, Math.ceil(len / 20))
      for (let k = 0; k < n; k++) {
        const ax = x0 + ((x1 - x0) * k) / n, ay = y0 + ((y1 - y0) * k) / n
        const bx = x0 + ((x1 - x0) * (k + 1)) / n, by = y0 + ((y1 - y0) * (k + 1)) / n
        const seen = near((ax + bx) / 2, (ay + by) / 2)
        totalM += len / n
        if (seen) seenM += len / n
        if (runSeen !== seen) { if (run.length) { run.push(ax, ay); flush() } runSeen = seen; run = [ax, ay] }
        run.push(bx, by)
      }
    }
    flush()
  }
  return { totalM, seenM, seenLines, openLines }
}

import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import { haversineM } from '../lib/geo'

/** Eén rit om af te spelen. */
export interface ReplayLeg {
  coords: [number, number][]
  color: string
  label: string
  start: number
  /** Afstand van de rit (voor de kilometerteller) */
  km?: number
  mode?: import('../types').Mode
  /** Nog geen weg gevonden: tijdens het herbeleven alsnog over de weg leggen */
  needsRoute?: boolean
}

export interface ReplayStats {
  label: string
  legIndex: number
  legs: number
  doneM: number
  totalM: number
  /** Tijdstip (ongeveer) op de huidige plek */
  at: number
  progress: number
}

type P = [number, number]

/** Lengtes langs de lijn, om met gelijke snelheid door de route te bewegen. */
export function cumulative(coords: P[]): number[] {
  const out = [0]
  for (let i = 1; i < coords.length; i++) out.push(out[i - 1] + haversineM(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]))
  return out
}

/** Het punt op afstand `d` langs de lijn, plus het stuk lijn tot daar. */
export function pointAt(coords: P[], cum: number[], d: number): { at: P; index: number } {
  if (d <= 0) return { at: coords[0], index: 0 }
  const last = cum.length - 1
  if (d >= cum[last]) return { at: coords[last], index: last }
  let lo = 0, hi = last
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= d) lo = mid; else hi = mid }
  const f = (d - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo])
  return { at: [coords[lo][0] + (coords[hi][0] - coords[lo][0]) * f, coords[lo][1] + (coords[hi][1] - coords[lo][1]) * f], index: lo }
}

const bearingOf = (a: P, b: P) => {
  const toR = Math.PI / 180
  const y = Math.sin((b[0] - a[0]) * toR) * Math.cos(b[1] * toR)
  const x = Math.cos(a[1] * toR) * Math.sin(b[1] * toR) - Math.sin(a[1] * toR) * Math.cos(b[1] * toR) * Math.cos((b[0] - a[0]) * toR)
  return (Math.atan2(y, x) * 180) / Math.PI
}
const angleDiff = (a: number, b: number) => ((b - a + 540) % 360) - 180

/**
 * Speelt ritten af zoals een filmpje: een stip trekt een gloeiend spoor over de kaart en de camera vliegt mee,
 * schuin van achteren. Geeft een functie terug om te stoppen.
 */
export interface ReplayOptions {
  /** Maximale speelduur in seconden (standaard 45) */
  maxS?: number
  /** Per rit een eigen zoomniveau (voor reizen met korte en lange ritten) */
  perLegZoom?: boolean
  /** Pauze (ms) vóór rit i, bijv. bij een nieuwe dag; de camera vliegt dan naar het volgende begin */
  pauseBefore?: (i: number) => number
  /** Deel van een groter verhaal: geen dimmen/herstellen en geen eindshot (doet de aanroeper) */
  segment?: boolean
  /** Eerder afgelegde stukken die als spoor moeten blijven staan */
  keep?: { coords: P[]; color: string }[]
  /** Snelheid: speelduur per rit vermenigvuldigen (1 = normaal) */
  pace?: number
}

export function startReplay(m: MLMap, legs: ReplayLeg[], onStats: (s: ReplayStats) => void, onEnd: () => void, opts: ReplayOptions = {}): () => void {
  legs = legs.filter((l) => l.coords.length > 1)
  if (!legs.length) { onEnd(); return () => {} }
  const cums = legs.map((l) => cumulative(l.coords))
  const lens = cums.map((c) => c[c.length - 1])
  const totalM = lens.reduce((a, b) => a + b, 0)
  // Elke rit krijgt speeltijd naar lengte, maar minstens 4 s; samen tussen 10 en 45 seconden.
  const totalS = Math.min(opts.maxS ?? 45, Math.max(10, 8 + legs.length * 4))
  const weights = lens.map((l) => 0.25 / legs.length + (0.75 * l) / Math.max(1, totalM))
  const legMs = weights.map((w) => w * totalS * 1000 * (opts.pace ?? 1))

  for (const id of ['replay-trail', 'replay-head']) {
    if (!m.getSource(id)) m.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  }
  if (!m.getLayer('replay-glow')) {
    m.addLayer({ id: 'replay-glow', type: 'line', source: 'replay-trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 14, 'line-blur': 10, 'line-opacity': 0.55 } })
    m.addLayer({ id: 'replay-line', type: 'line', source: 'replay-trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4.5 } })
    m.addLayer({ id: 'replay-head', type: 'circle', source: 'replay-head', paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } })
  }
  // Andere routes even naar de achtergrond
  const dimmed: [string, unknown][] = []
  if (!opts.segment) for (const l of ['routes-solid', 'routes-dashed']) {
    if (m.getLayer(l)) { dimmed.push([l, m.getPaintProperty(l, 'line-opacity')]); m.setPaintProperty(l, 'line-opacity', 0.15) }
  }

  // Zoomniveau: zo dat ongeveer een kwart van de langste rit in beeld is, met een maximum voor korte ritjes
  const all = legs.flatMap((l) => l.coords)
  const bounds = all.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(all[0], all[0]))
  const overview = m.cameraForBounds(bounds, { padding: 60 })
  const followZoom = Math.min(15.5, (overview?.zoom ?? 10) + 1.6)
  // Per rit: inzoomen zo dat de rit ongeveer in beeld past
  const legZoom = legs.map((l) => {
    if (!opts.perLegZoom) return followZoom
    const b = l.coords.reduce((acc, c) => acc.extend(c), new maplibregl.LngLatBounds(l.coords[0], l.coords[0]))
    return Math.min(14.5, (m.cameraForBounds(b, { padding: 80 })?.zoom ?? followZoom) + 1.3)
  })
  let zoom = legZoom[0]
  let pauseUntil = 0
  const startPitch = m.getPitch(), startBearing = m.getBearing()

  let stopped = false
  let raf = 0
  let bearing = bearingOf(legs[0].coords[0], legs[0].coords[Math.min(5, legs[0].coords.length - 1)])
  let leg = 0, legStart = 0
  const doneBefore = (i: number) => lens.slice(0, i).reduce((a, b) => a + b, 0)
  const trail = (upTo: number, partial: P[]) => ({
    type: 'FeatureCollection' as const,
    features: [
      ...(opts.keep ?? []).map((l) => ({ type: 'Feature' as const, properties: { color: l.color }, geometry: { type: 'LineString' as const, coordinates: l.coords } })),
      ...legs.slice(0, upTo).map((l) => ({ type: 'Feature' as const, properties: { color: l.color }, geometry: { type: 'LineString' as const, coordinates: l.coords } })),
      ...(partial.length > 1 ? [{ type: 'Feature' as const, properties: { color: legs[upTo].color }, geometry: { type: 'LineString' as const, coordinates: partial } }] : []),
    ],
  })

  const finish = (natural: boolean) => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(raf)
    for (const [l, v] of dimmed) if (m.getLayer(l)) m.setPaintProperty(l, 'line-opacity', v as number)
    if (natural && opts.segment) {
      // Deel van een verhaal: spoor laten staan, de aanroeper gaat verder
      ;(m.getSource('replay-trail') as GeoJSONSource | undefined)?.setData(trail(legs.length, []))
    } else if (natural) {
      // Eindshot: de hele route in beeld, het spoor blijft nog even staan
      m.fitBounds(bounds, { padding: 60, pitch: 0, bearing: 0, duration: 1800 })
    } else {
      for (const id of ['replay-head', 'replay-line', 'replay-glow']) if (m.getLayer(id)) m.removeLayer(id)
      for (const id of ['replay-trail', 'replay-head']) if (m.getSource(id)) m.removeSource(id)
      m.easeTo({ pitch: startPitch, bearing: startBearing, duration: 600 })
    }
    onEnd()
  }

  // Openingsshot: naar het begin vliegen
  m.flyTo({ center: legs[0].coords[0], zoom: legZoom[0], pitch: 55, bearing, duration: opts.segment ? 1100 : 1600, essential: true })
  const begin = () => {
    if (stopped) return
    legStart = performance.now()
    const frame = (now: number) => {
      if (stopped) return
      // Pauze tussen twee dagen: de camera vliegt intussen (easeTo) naar het volgende begin
      if (now < pauseUntil) { legStart = now; raf = requestAnimationFrame(frame); return }
      const l = legs[leg], cum = cums[leg]
      const f = Math.min(1, (now - legStart) / legMs[leg])
      // Rustig optrekken en afremmen per rit
      const eased = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2
      const d = eased * lens[leg]
      const { at, index } = pointAt(l.coords, cum, d)
      const partial = [...l.coords.slice(0, index + 1), at]
      ;(m.getSource('replay-trail') as GeoJSONSource | undefined)?.setData(trail(leg, partial))
      ;(m.getSource('replay-head') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { color: l.color }, geometry: { type: 'Point', coordinates: at } }] })
      // Camera kijkt een stukje vooruit en draait langzaam mee
      const ahead = pointAt(l.coords, cum, Math.min(lens[leg], d + Math.max(150, lens[leg] * 0.05))).at
      if (ahead[0] !== at[0] || ahead[1] !== at[1]) bearing += angleDiff(bearing, bearingOf(at, ahead)) * 0.04
      zoom += (legZoom[leg] - zoom) * 0.05
      m.jumpTo({ center: at, bearing, pitch: 55, zoom })
      onStats({ label: l.label, legIndex: leg, legs: legs.length, doneM: doneBefore(leg) + d, totalM, at: l.start, progress: (doneBefore(leg) + d) / Math.max(1, totalM) })
      if (f >= 1) {
        if (leg === legs.length - 1) return finish(true)
        leg++
        legStart = now
        const pause = opts.pauseBefore?.(leg) ?? 0
        const next = legs[leg].coords[0]
        const gapKm = cumulative([at, next])[1] / 1000
        if (pause > 0 || gapKm > 2) {
          const ms = Math.max(pause, 900)
          pauseUntil = now + ms
          zoom = legZoom[leg]
          m.easeTo({ center: next, zoom, bearing, pitch: 55, duration: ms * 0.8 })
          onStats({ label: legs[leg].label, legIndex: leg, legs: legs.length, doneM: doneBefore(leg), totalM, at: legs[leg].start, progress: doneBefore(leg) / Math.max(1, totalM) })
        }
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
  }
  m.once('moveend', begin)
  return () => finish(false)
}

/** Spoor van een afgelopen replay weghalen. */
export function clearReplay(m: MLMap) {
  for (const id of ['replay-head', 'replay-line', 'replay-glow']) if (m.getLayer(id)) m.removeLayer(id)
  for (const id of ['replay-trail', 'replay-head']) if (m.getSource(id)) m.removeSource(id)
}

/** Een stuk van een verhaal afspelen en wachten tot het klaar is (of gestopt). */
export function playSegment(m: MLMap, legs: ReplayLeg[], onStats: (s: ReplayStats) => void, opts: ReplayOptions, register: (stop: () => void) => void): Promise<void> {
  return new Promise((resolve) => {
    const stop = startReplay(m, legs, onStats, resolve, { ...opts, segment: true })
    register(() => { stop(); resolve() })
  })
}

/** Lijnen dimmen of terugzetten tijdens een verhaal. */
export function dimRoutes(m: MLMap, on: boolean) {
  for (const l of ['routes-solid', 'routes-dashed']) if (m.getLayer(l)) m.setPaintProperty(l, 'line-opacity', on ? 0.12 : l === 'routes-dashed' ? 0.65 : 0.8)
}

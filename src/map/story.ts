import type { JournalStep, Photo } from '../types'
import type { ReplayLeg } from './replay'
import { greatCircle, haversineM } from '../lib/geo'

type P = [number, number]

/**
 * Een reis als verhaal: afwisselend bewegen (over je ritten, of over de weg tussen twee stappen) en stilstaan bij
 * een moment (een Polarsteps-stap met tekst en foto's, of de foto's van die dag).
 */
export interface StoryMoment {
  key: string
  t: number
  lng: number
  lat: number
  title: string
  text?: string
  photos: Photo[]
}
export type StoryEvent =
  | { type: 'day'; day: number; nr: number; place: string }
  | { type: 'move'; legs: ReplayLeg[] }
  | { type: 'hop'; from: P; to: P; t: number; label: string }
  | { type: 'moment'; moment: StoryMoment }

const DAY = 86400000
const lineKm = (c: P[]) => { let m = 0; for (let i = 1; i < c.length; i++) m += haversineM(c[i - 1][1], c[i - 1][0], c[i][1], c[i][0]); return m / 1000 }
const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }

export function buildStory(from: number, to: number, legs: ReplayLeg[], steps: JournalStep[], photos: Photo[]): StoryEvent[] {
  const inRange = <T extends { t: number }>(x: T) => x.t >= from && x.t <= to
  const st = steps.filter((s) => s.start >= from && s.start <= to).sort((a, b) => a.start - b.start)
  const ph = photos.filter((p) => !p.video && p.takenAt >= from && p.takenAt <= to).sort((a, b) => a.takenAt - b.takenAt)
  const stepPhotos = (s: JournalStep) => ph.filter((p) => p.step === s.id)
  // Alles op een tijdlijn
  type Item = { t: number; kind: 'leg'; leg: ReplayLeg } | { t: number; kind: 'step'; step: JournalStep }
  const items: Item[] = [
    ...legs.map((leg) => ({ t: leg.start, kind: 'leg' as const, leg })).filter(inRange),
    ...st.map((step) => ({ t: step.start, kind: 'step' as const, step })),
  ].sort((a, b) => a.t - b.t)

  const out: StoryEvent[] = []
  const days = [...new Set([...items.map((i) => dayStart(i.t)), ...ph.map((p) => dayStart(p.takenAt))])].sort((a, b) => a - b)
  const first = dayStart(from)
  let pos: P | undefined
  for (const day of days) {
    const today = items.filter((i) => dayStart(i.t) === day)
    const firstStep = today.find((i) => i.kind === 'step') as { step: JournalStep } | undefined
    out.push({ type: 'day', day, nr: Math.round((day - first) / DAY) + 1, place: firstStep?.step.name || firstStep?.step.place || '' })
    let pending: ReplayLeg[] = []
    const flush = () => { if (pending.length) { out.push({ type: 'move', legs: pending }); pending = [] } }
    for (const it of today) {
      if (it.kind === 'leg') {
        pending.push(it.leg)
        pos = it.leg.coords[it.leg.coords.length - 1]
        continue
      }
      flush()
      const s = it.step
      const here: P = [s.lng, s.lat]
      // Niet al via een rit bij de stap aangekomen: zelf erheen reizen (over de weg, door de lucht of over het water)
      if (pos && haversineM(pos[1], pos[0], here[1], here[0]) > 1000) out.push({ type: 'hop', from: pos, to: here, t: s.start, label: `📍 ${s.name || s.place || ''}` })
      pos = here
      const pics = stepPhotos(s)
      if (s.description || pics.length) out.push({ type: 'moment', moment: { key: s.id, t: s.start, lng: s.lng, lat: s.lat, title: s.name || s.place || 'Stap', text: s.description || undefined, photos: pics } })
    }
    flush()
    // Foto's van die dag die niet bij een stap horen: samen één moment
    const loose = ph.filter((p) => !p.step && dayStart(p.takenAt) === day)
    if (loose.length) {
      const mid = loose[Math.floor(loose.length / 2)]
      out.push({ type: 'moment', moment: { key: `foto-${day}`, t: mid.takenAt, lng: mid.lng, lat: mid.lat, title: "Foto's van deze dag", photos: loose } })
    }
  }
  return out
}

/** Hoe lang een moment blijft staan: genoeg om de tekst te lezen en de foto's te zien. */
export const momentMs = (m: StoryMoment) => Math.min(30000, Math.max(5000, (m.text?.length ?? 0) * 55, m.photos.length * 2800))

/**
 * Route tussen twee stappen zonder rit ertussen: lange afstanden door de lucht, anders over de weg
 * (routeserver, alleen met je toestemming), en anders over het water.
 */
export async function routeHop(a: P, b: P, canUseRoads: boolean): Promise<{ coords: P[]; mode: 'flight' | 'car' | 'water' | 'other' }> {
  const km = haversineM(a[1], a[0], b[1], b[0]) / 1000
  if (km > 600) return { coords: greatCircle(a[0], a[1], b[0], b[1], 48), mode: 'flight' }
  if (canUseRoads) {
    const { segment } = await import('../lib/manualRoutes')
    const road = await segment('car', a, b, true).catch(() => [a, b])
    // Een echte route heeft meer dan twee punten en is niet veel langer dan logisch
    if (road.length > 2) {
      // Flinke omweg over land (bijv. Denemarken → Noorwegen)? Dan was het waarschijnlijk de boot.
      if (lineKm(road) > km * 1.8) {
        const { waterRoute } = await import('../lib/seaRoute')
        const sea = await waterRoute(a, b).catch(() => undefined)
        if (sea && sea.length > 2 && lineKm(sea) < lineKm(road)) return { coords: sea, mode: 'water' }
      }
      return { coords: road, mode: 'car' }
    }
  }
  const { waterRoute } = await import('../lib/seaRoute')
  const sea = await waterRoute(a, b).catch(() => undefined)
  if (sea && sea.length > 2) return { coords: sea, mode: 'water' }
  // Laatste redmiddel: een zachte boog in plaats van een strakke lijn
  const mid: P = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * 0.15, (a[1] + b[1]) / 2 + (b[0] - a[0]) * 0.15]
  const curve: P[] = []
  for (let i = 0; i <= 24; i++) { const f = i / 24; curve.push([(1 - f) ** 2 * a[0] + 2 * (1 - f) * f * mid[0] + f * f * b[0], (1 - f) ** 2 * a[1] + 2 * (1 - f) * f * mid[1] + f * f * b[1]]) }
  return { coords: curve, mode: 'other' }
}

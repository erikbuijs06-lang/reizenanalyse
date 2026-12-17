import { haversineM } from './lib/geo'
import type { JourneyEdit, JournalStep, Mode, Photo, Trip, Visit } from './types'

/** Een reis: aaneengesloten dagen ver van huis. */
export interface Journey {
  id: string
  from: number
  to: number
  days: JourneyDay[]
  trips: Trip[]
  km: number
  modes: Map<Mode, number>
  farthest: { lat: number; lng: number; km: number }
  /** Alle bekende plekken (begin/eind van ritten, bezoeken), om landen en plaatsen te bepalen */
  points: { lat: number; lng: number }[]
  photos: number
  /** Eigen naam, bijv. van de reis in Polarsteps */
  name?: string
  /** Door jou aangepast of zelf toegevoegd */
  edited?: boolean
}

export interface JourneyDay {
  key: string
  start: number
  trips: Trip[]
  maxKm: number
  far: { lat: number; lng: number }
}

const dayKey = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const dayStart = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).getTime() }
const nextKey = (key: string) => { const t = new Date(dayStart(key)); t.setDate(t.getDate() + 1); return dayKey(t.getTime()) }

/**
 * Herkent je reizen: dagen waarop je minstens `awayKm` van huis was, aaneengesloten, van minstens twee dagen.
 * Werkt met alle bronnen tegelijk (ritten én Google-bezoeken).
 */
export function detectJourneys(trips: Trip[], visits: Visit[], home: { lat: number; lng: number } | undefined, photos: Photo[] = [], extraPoints: { lat: number; lng: number; t: number }[] = [], awayKm = 75): Journey[] {
  if (!home) return []
  const kmFrom = (lat: number, lng: number) => haversineM(home.lat, home.lng, lat, lng) / 1000
  const days = new Map<string, { trips: Trip[]; pts: { lat: number; lng: number }[] }>()
  const day = (k: string) => { let d = days.get(k); if (!d) days.set(k, (d = { trips: [], pts: [] })); return d }
  for (const t of trips) {
    if (t.virtual) continue
    const d = day(dayKey(t.start))
    d.trips.push(t)
    if (t.startLat != null && t.startLng != null) d.pts.push({ lat: t.startLat, lng: t.startLng })
    if (t.endLat != null && t.endLng != null) d.pts.push({ lat: t.endLat, lng: t.endLng })
  }
  // Punten langs de routes (zoals de achievements ze verzamelen): ook ritten zonder los begin- of eindpunt tellen zo mee
  for (const p of extraPoints) if (p.t) day(dayKey(p.t)).pts.push(p)
  for (const v of visits) {
    // Een verblijf van meerdere dagen (hotel) telt op elke dag mee, maximaal een maand
    let k = dayKey(v.start)
    const last = dayKey(v.end)
    for (let i = 0; i < 31; i++) {
      day(k).pts.push({ lat: v.lat, lng: v.lng })
      if (k >= last) break
      k = nextKey(k)
    }
  }
  const away: JourneyDay[] = []
  for (const [key, d] of days) {
    let maxKm = 0, far = d.pts[0]
    for (const p of d.pts) { const km = kmFrom(p.lat, p.lng); if (km > maxKm) { maxKm = km; far = p } }
    if (maxKm >= awayKm) away.push({ key, start: dayStart(key), trips: d.trips.sort((a, b) => a.start - b.start), maxKm, far })
  }
  away.sort((a, b) => a.start - b.start)

  // Dagen zonder enig gegeven (geen ritten, geen bezoeken) onderbreken een reis niet: je was waarschijnlijk nog weg.
  // Zo'n rustdag komt als lege dag in de reis.
  const hasData = (k: string) => (days.get(k)?.pts.length ?? 0) > 0
  const groups: JourneyDay[][] = []
  for (const d of away) {
    const g = groups[groups.length - 1]
    if (g) {
      const gap: string[] = []
      let k = nextKey(g[g.length - 1].key)
      while (k < d.key && !hasData(k) && gap.length <= 4) { gap.push(k); k = nextKey(k) }
      if (k === d.key && gap.length <= 4) {
        const last = g[g.length - 1]
        for (const e of gap) g.push({ key: e, start: dayStart(e), trips: [], maxKm: last.maxKm, far: last.far })
        g.push(d)
        continue
      }
    }
    groups.push([d])
  }
  // Heen- en terugreis: de dag ervoor/erna hoort erbij als je die dag een lange rit maakte (vlucht, trein, auto)
  const prevKey = (key: string) => { const t = new Date(dayStart(key)); t.setDate(t.getDate() - 1); return dayKey(t.getTime()) }
  const travelDay = (k: string): JourneyDay | undefined => {
    const d = days.get(k)
    const long = d?.trips.filter((t) => t.distanceM >= 100_000 && !['cycling', 'walking', 'running'].includes(t.mode))
    return long?.length ? { key: k, start: dayStart(k), trips: d!.trips.sort((a, b) => a.start - b.start), maxKm: 0, far: d!.pts[0] ?? home } : undefined
  }
  for (const g of groups) {
    const before = travelDay(prevKey(g[0].key))
    if (before && !away.some((d) => d.key === before.key)) g.unshift(before)
    const after = travelDay(nextKey(g[g.length - 1].key))
    if (after && !away.some((d) => d.key === after.key)) g.push(after)
  }
  const sortedPhotos = [...photos].sort((a, b) => a.takenAt - b.takenAt)
  return groups.filter((g) => g.length >= 2).map((g) => {
    const from = g[0].start
    const to = dayStart(nextKey(g[g.length - 1].key)) - 1
    // Ook de heen- en terugreis op de dagen ervoor/erna horen erbij als die binnen de reis vallen
    const ts = g.flatMap((d) => d.trips)
    const modes = new Map<Mode, number>()
    for (const t of ts) modes.set(t.mode, (modes.get(t.mode) ?? 0) + t.distanceM / 1000)
    const top = g.reduce((a, b) => (b.maxKm > a.maxKm ? b : a))
    const points = g.flatMap((d) => days.get(d.key)?.pts ?? [])
    return {
      id: g[0].key, from, to, days: g, trips: ts,
      km: ts.reduce((s, t) => s + t.distanceM / 1000, 0),
      modes, farthest: { ...top.far, km: top.maxKm }, points,
      photos: sortedPhotos.filter((p) => p.takenAt >= from && p.takenAt <= to).length,
    }
  }).reverse()
}

/** Thuis raden als er geen Tijdlijn of label is: de plek (±2 km) waar de meeste ritten beginnen of eindigen. */
export function guessHome(trips: Trip[], extraPoints: { lat: number; lng: number }[] = []): { lat: number; lng: number } | undefined {
  const cells = new Map<string, { n: number; lat: number; lng: number }>()
  const add = (lat?: number, lng?: number) => {
    if (lat == null || lng == null) return
    const k = `${Math.round(lat / 0.02)},${Math.round(lng / 0.02)}`
    const c = cells.get(k) ?? { n: 0, lat: 0, lng: 0 }
    c.n++; c.lat += lat; c.lng += lng
    cells.set(k, c)
  }
  for (const t of trips) { if (!t.virtual) { add(t.startLat, t.startLng); add(t.endLat, t.endLng) } }
  const pick = () => {
    let best: { n: number; lat: number; lng: number } | undefined
    for (const c of cells.values()) if (!best || c.n > best.n) best = c
    return best && best.n >= 5 ? { lat: best.lat / best.n, lng: best.lng / best.n } : undefined
  }
  // Te weinig ritten met een begin- en eindpunt (bijv. alleen een paar zelf aangepaste): ook de punten langs de routes
  return pick() ?? (extraPoints.forEach((p) => add(p.lat, p.lng)), pick())
}

/**
 * Reizen uit Polarsteps: die zijn al een reis, met een naam. Overlapt er een herkende reis, dan krijgt die de
 * Polarsteps-naam; anders wordt de Polarsteps-reis een eigen reis (ook zonder ritten of bekend thuis).
 */
export function withPolarsteps(journeys: Journey[], steps: JournalStep[], trips: Trip[], photos: Photo[] = [], home?: { lat: number; lng: number }): Journey[] {
  const byTrip = new Map<string, JournalStep[]>()
  for (const s of steps) (byTrip.get(s.trip) ?? byTrip.set(s.trip, []).get(s.trip)!).push(s)
  const out = journeys.map((j) => ({ ...j }))
  for (const [name, list] of byTrip) {
    list.sort((a, b) => a.start - b.start)
    const from = dayStart(dayKey(list[0].start)), to = dayStart(nextKey(dayKey(list[list.length - 1].start))) - 1
    const overlap = out.find((j) => j.from <= to && j.to >= from)
    if (overlap) { overlap.name ??= name; overlap.from = Math.min(overlap.from, from); overlap.to = Math.max(overlap.to, to); continue }
    const inRange = trips.filter((t) => !t.virtual && t.start >= from && t.start <= to)
    const days: JourneyDay[] = []
    for (let k = dayKey(from); dayStart(k) <= to; k = nextKey(k)) {
      const dayTrips = inRange.filter((t) => dayKey(t.start) === k)
      const daySteps = list.filter((s) => dayKey(s.start) === k)
      const far = daySteps[0] ?? (dayTrips[0]?.endLat != null ? { lat: dayTrips[0].endLat!, lng: dayTrips[0].endLng! } : list[0])
      days.push({ key: k, start: dayStart(k), trips: dayTrips, maxKm: 1, far: { lat: far.lat, lng: far.lng } })
    }
    const modes = new Map<Mode, number>()
    for (const t of inRange) modes.set(t.mode, (modes.get(t.mode) ?? 0) + t.distanceM / 1000)
    const kmFrom = (p: { lat: number; lng: number }) => (home ? haversineM(home.lat, home.lng, p.lat, p.lng) / 1000 : 0)
    const farthest = list.reduce((a, b) => (kmFrom(b) > kmFrom(a) ? b : a))
    out.push({
      id: `ps:${name}`, name, from, to, days, trips: inRange, modes,
      km: inRange.reduce((a, t) => a + t.distanceM / 1000, 0),
      farthest: { lat: farthest.lat, lng: farthest.lng, km: kmFrom(farthest) },
      points: list.map((s) => ({ lat: s.lat, lng: s.lng })),
      photos: photos.filter((p) => p.takenAt >= from && p.takenAt <= to).length,
    })
  }
  return out.sort((a, b) => b.from - a.from)
}

/**
 * Een reis over een vaste periode opbouwen (na het aanpassen van begin of eind, of een zelf toegevoegde reis).
 * Dagen die al in `base` zaten blijven zoals ze waren; nieuwe dagen krijgen hun ritten uit die periode.
 */
export function journeyForRange(id: string, from: number, to: number, trips: Trip[], photos: Photo[], home?: { lat: number; lng: number }, base?: Journey, name?: string): Journey {
  const inRange = trips.filter((t) => !t.virtual && t.start >= from && t.start <= to).sort((a, b) => a.start - b.start)
  const kmFrom = (p: { lat: number; lng: number }) => (home ? haversineM(home.lat, home.lng, p.lat, p.lng) / 1000 : 0)
  const baseDays = new Map(base?.days.map((d) => [d.key, d]))
  const days: JourneyDay[] = []
  let lastFar = base?.farthest ?? (inRange[0]?.endLat != null ? { lat: inRange[0].endLat!, lng: inRange[0].endLng! } : home ?? { lat: 52.1, lng: 5.1 })
  for (let k = dayKey(from); dayStart(k) <= to; k = nextKey(k)) {
    const dayTrips = inRange.filter((t) => dayKey(t.start) === k)
    const known = baseDays.get(k)
    if (known) { days.push({ ...known, trips: dayTrips }); lastFar = known.far; continue }
    const pts = dayTrips.flatMap((t) => [t.startLat != null ? { lat: t.startLat, lng: t.startLng! } : undefined, t.endLat != null ? { lat: t.endLat, lng: t.endLng! } : undefined]).filter(Boolean) as { lat: number; lng: number }[]
    const far = pts.length ? pts.reduce((a, b) => (kmFrom(b) > kmFrom(a) ? b : a)) : lastFar
    days.push({ key: k, start: dayStart(k), trips: dayTrips, maxKm: kmFrom(far), far })
    lastFar = far
  }
  const modes = new Map<Mode, number>()
  for (const t of inRange) modes.set(t.mode, (modes.get(t.mode) ?? 0) + t.distanceM / 1000)
  const top = days.reduce((a, b) => (b.maxKm > a.maxKm ? b : a), days[0])
  const extra = inRange.flatMap((t) => (t.endLat != null ? [{ lat: t.endLat, lng: t.endLng! }] : []))
  return {
    id, name: name ?? base?.name, from, to, days, trips: inRange, modes,
    km: inRange.reduce((a, t) => a + t.distanceM / 1000, 0),
    farthest: top ? { ...top.far, km: top.maxKm } : { lat: lastFar.lat, lng: lastFar.lng, km: 0 },
    points: [...(base?.points ?? []), ...extra],
    photos: photos.filter((p) => p.takenAt >= from && p.takenAt <= to).length,
  }
}

/**
 * Je eigen aanpassingen over de herkende reizen heen leggen: andere naam of periode, verborgen reizen en
 * zelf toegevoegde reizen. Een herkende reis die helemaal binnen een aangepaste reis valt, gaat daarin op.
 */
export function applyJourneyEdits(journeys: Journey[], edits: JourneyEdit[], trips: Trip[], photos: Photo[] = [], home?: { lat: number; lng: number }): Journey[] {
  if (!edits.length) return journeys
  const byId = new Map(edits.map((e) => [e.id, e]))
  const out: Journey[] = []
  for (const j of journeys) {
    const e = byId.get(j.id)
    if (!e) { out.push(j); continue }
    if (e.hidden) continue
    const from = e.from ?? j.from, to = e.to ?? j.to
    const r = from !== j.from || to !== j.to ? journeyForRange(j.id, from, to, trips, photos, home, j, e.name ?? j.name) : { ...j, name: e.name ?? j.name }
    out.push({ ...r, edited: true })
  }
  for (const e of edits) {
    if (!e.manual || e.hidden || e.from === undefined || e.to === undefined) continue
    out.push({ ...journeyForRange(e.id, e.from, e.to, trips, photos, home, undefined, e.name || 'Eigen reis'), edited: true })
  }
  // Herkende reizen die nu binnen een aangepaste reis vallen, niet dubbel tonen
  const edited = out.filter((j) => j.edited)
  return out.filter((j) => j.edited || !edited.some((x) => x.id !== j.id && j.from >= x.from && j.to <= x.to))
    .sort((a, b) => b.from - a.from)
}

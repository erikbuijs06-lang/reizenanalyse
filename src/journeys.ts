import { haversineM } from './lib/geo'
import type { JournalStep, Mode, Photo, Trip, Visit } from './types'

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
  if (!cells.size) for (const p of extraPoints) add(p.lat, p.lng)
  let best: { n: number; lat: number; lng: number } | undefined
  for (const c of cells.values()) if (!best || c.n > best.n) best = c
  return best && best.n >= 5 ? { lat: best.lat / best.n, lng: best.lng / best.n } : undefined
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

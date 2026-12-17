import { db } from '../db'
import type { Trip, TripEdit } from '../types'

/**
 * Je eigen aanpassingen aan ritten (vervoer, naam, verbergen, samenvoegen). Ze staan in een aparte tabel en
 * worden telkens over de ritten heen gelegd; een nieuwe import van Strava of Google overschrijft ze dus niet.
 */

export function applyEdits(trips: Trip[], edits: TripEdit[]): Trip[] {
  if (!edits.length) return trips
  const byId = new Map(edits.map((e) => [e.tripId, e]))
  const tripById = new Map(trips.map((t) => [t.id, t]))
  // Samengevoegde ritten: afstand en duur optellen bij de rit waarin ze opgingen
  const extra = new Map<string, { distanceM: number; durationS: number; end: Trip }>()
  for (const e of edits) {
    if (!e.mergedInto) continue
    const t = tripById.get(e.tripId)
    if (!t) continue
    const x = extra.get(e.mergedInto) ?? { distanceM: 0, durationS: 0, end: t }
    x.distanceM += t.distanceM
    x.durationS += t.durationS
    if (t.start > x.end.start) x.end = t
    extra.set(e.mergedInto, x)
  }
  const out: Trip[] = []
  for (const t of trips) {
    const e = byId.get(t.id)
    if (e?.hidden || e?.mergedInto) continue
    let r = t
    if (e?.mode || e?.name) r = { ...r, ...(e.mode ? { mode: e.mode } : {}), ...(e.name ? { name: e.name } : {}), edited: true }
    if (e?.start !== undefined) r = { ...r, start: e.start, edited: true }
    if (e?.route && e.route.length >= 4) {
      const f = e.route
      r = { ...r, editedRoute: f, startLng: f[0], startLat: f[1], endLng: f[f.length - 2], endLat: f[f.length - 1], ...(e.distanceM ? { distanceM: e.distanceM } : {}), edited: true }
    }
    const x = extra.get(t.id)
    if (x) {
      const endAt = x.end.start + x.end.elapsedS * 1000
      r = { ...r, distanceM: r.distanceM + x.distanceM, durationS: r.durationS + x.durationS,
        elapsedS: Math.max(r.elapsedS, Math.round((endAt - r.start) / 1000)), endLat: x.end.endLat, endLng: x.end.endLng, edited: true }
    }
    out.push(r)
  }
  return out
}

export async function saveEdit(tripId: string, change: Partial<Omit<TripEdit, 'tripId' | 'at'>>) {
  const cur = await db.edits.get(tripId)
  await db.edits.put({ ...cur, ...change, tripId, at: Date.now() })
}

export async function undoEdit(tripId: string) { await db.edits.delete(tripId) }

/** De rit die direct na deze komt (op dezelfde dag, binnen 3 uur), om mee samen te voegen. */
export function nextTrip(t: Trip, trips: Trip[]): Trip | undefined {
  const end = t.start + t.elapsedS * 1000
  return trips.filter((x) => x.id !== t.id && x.start >= t.start && x.start - end < 3 * 3600000 && new Date(x.start).toDateString() === new Date(t.start).toDateString())
    .sort((a, b) => a.start - b.start)[0]
}

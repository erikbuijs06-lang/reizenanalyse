import type { JournalStep, Visit } from '../types'
import type { SourceFile } from './files'

/**
 * Polarsteps-export ("Download je gegevens" in de Polarsteps-app): een zip met per reis een map met
 *  - trip.json: de reis met al je stappen (plek, tijd, naam en je eigen beschrijving)
 *  - locations.json: de gevolgde route als losse punten met tijd
 * Alleen de stappen worden gebruikt: als bezoek (telt mee voor gebieden en kennis) en als dagboekregel.
 * De gevolgde route laten we weg, omdat die punten vaak niet over de weg liggen.
 */

export const isPolarstepsZip = (files: SourceFile[]) =>
  files.some((f) => /(^|\/)trip\.json$/i.test(f.path)) || files.some((f) => /(^|\/)locations\.json$/i.test(f.path) && /trip/i.test(f.path))

type Raw = Record<string, unknown>
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !isNaN(+v) ? +v : undefined)
/** Polarsteps gebruikt seconden; voor de zekerheid ook milliseconden en datumteksten herkennen */
const toMs = (v: unknown): number | undefined => {
  const n = num(v)
  if (n !== undefined) return n > 1e12 ? n : n * 1000
  if (typeof v === 'string') { const t = Date.parse(v); return isNaN(t) ? undefined : t }
  return undefined
}

export function parseTrip(json: Raw, fallbackName = 'Polarsteps-reis'): { steps: JournalStep[]; visits: Visit[] } {
  const tripName = String(json.name ?? json.title ?? fallbackName)
  const raw = (json.all_steps ?? json.steps ?? []) as Raw[]
  const steps: JournalStep[] = []
  for (const s of raw) {
    const loc = (s.location ?? {}) as Raw
    const lat = num(loc.lat ?? loc.latitude ?? s.lat), lng = num(loc.lon ?? loc.lng ?? loc.longitude ?? s.lon)
    const start = toMs(s.start_time ?? s.creation_time ?? s.time)
    if (lat === undefined || lng === undefined || start === undefined) continue
    steps.push({
      id: `ps:${s.id ?? s.uuid ?? `${start}:${lat}`}`, trip: tripName,
      name: String(s.display_name ?? s.name ?? loc.name ?? ''),
      description: String(s.description ?? '').trim(),
      lat, lng, start, end: toMs(s.end_time),
      place: loc.name ? String(loc.name) : undefined,
      country: loc.country_code ? String(loc.country_code).toUpperCase() : (loc.detail ? String(loc.detail) : undefined),
    })
  }
  steps.sort((a, b) => a.start - b.start)
  // Verblijf: tot het eind van de stap, anders tot de volgende stap (maximaal twee dagen)
  const visits: Visit[] = steps.map((s, i) => ({
    id: `polarsteps:${s.id}`, source: 'polarsteps', lat: s.lat, lng: s.lng, start: s.start,
    end: s.end && s.end > s.start ? s.end : Math.min(steps[i + 1]?.start ?? s.start + 3 * 3600000, s.start + 2 * 86400000),
  }))
  return { steps, visits }
}

/** Gevolgde route als plekken (één per ±200 m per dag, zonder verblijfsduur). */
export function parseLocations(json: Raw): Visit[] {
  const raw = (json.locations ?? json ?? []) as Raw[]
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Visit[] = []
  for (const p of raw) {
    const lat = num(p.lat ?? p.latitude), lng = num(p.lon ?? p.lng ?? p.longitude), t = toMs(p.time ?? p.timestamp)
    if (lat === undefined || lng === undefined || t === undefined) continue
    const k = `${Math.round(lat * 500)},${Math.round(lng * 500)},${Math.floor(t / 86400000)}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ id: `polarsteps-loc:${t}:${lat.toFixed(4)}`, source: 'polarsteps', lat, lng, start: t, end: t })
  }
  return out
}

export async function importPolarsteps(files: SourceFile[]): Promise<{ steps: JournalStep[]; visits: Visit[]; trips: number }> {
  const steps: JournalStep[] = [], visits: Visit[] = []
  let trips = 0
  for (const f of files.filter((x) => /(^|\/)trip\.json$/i.test(x.path))) {
    const folder = f.path.split('/').slice(-2, -1)[0]?.replace(/_\d+$/, '').replace(/[-_]/g, ' ')
    const r = parseTrip(JSON.parse(await f.text()), folder || undefined)
    steps.push(...r.steps); visits.push(...r.visits); trips++
  }
  // De gevolgde route (locations.json) bewust niet: die punten liggen vaak naast de weg. Alleen je stappen.
  return { steps, visits, trips }
}

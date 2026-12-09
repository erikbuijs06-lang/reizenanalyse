import { dataUrl } from '../lib/dataUrl'
import { RegionIndex, loadAdmin1For, withAdmin1, type RegionCollection, type Regions } from './regions'

/**
 * Grenscontrole en regio's buiten Europa.
 *
 * De landsgrenzen om op te zoeken zijn grof (±1 km). Bij een grens als die tussen Windsor (Canada) en Detroit (VS)
 * kan een punt daardoor in het verkeerde land vallen. Alle landen behalve Nederland controleren we daarom met de
 * nauwkeurige grenzen (1:1 miljoen); punten die daar niet in liggen tellen niet mee.
 */
export async function prepareRegions(points: { lng: number; lat: number; mode?: string }[], regions: Regions): Promise<{ regions: Regions; keep: (lng: number, lat: number) => boolean }> {
  const byCountry = new Map<string, { lng: number; lat: number; mode?: string }[]>()
  const cell = new Map<string, string | undefined>()
  for (const p of points) {
    const k = `${Math.round(p.lng * 100)},${Math.round(p.lat * 100)}`
    let c = cell.get(k)
    if (!cell.has(k)) { c = regions.countries.lookupNear(p.lng, p.lat)?.properties.code; cell.set(k, c) }
    if (!c) continue
    const l = byCountry.get(c)
    if (l) l.push(p); else byCountry.set(c, [p])
  }
  // 1. Nauwkeurig controleren (Nederland heeft al precieze gemeentegrenzen)
  const drop = new Set<string>()
  const pkey = (lng: number, lat: number) => `${Math.round(lng * 1e4)},${Math.round(lat * 1e4)}`
  const suspicious = [...byCountry].filter(([c, l]) => c !== 'NL' && l.length < 20000)
  await Promise.all(suspicious.map(async ([c, l]) => {
    const fc = await fetch(dataUrl(`regions/detail/land-${c}.json`)).then((r) => (r.ok ? r.json() as Promise<RegionCollection<{ code: string }>> : undefined)).catch(() => undefined)
    if (!fc?.features.length) return
    const idx = new RegionIndex(fc.features, 0.5)
    for (const p of l) if (!idx.lookupNear(p.lng, p.lat, 0.0015)) drop.add(pkey(p.lng, p.lat))
  }))
  // Een land telt pas met een verblijf of foto, of als je er minstens ±1,5 km door reisde
  // (losse uitschieters aan een grensrivier of over een meer tellen niet)
  for (const [c, l] of byCountry) {
    if (c === 'NL') continue
    const left = l.filter((p) => !drop.has(pkey(p.lng, p.lat)))
    if (!left.length || left.some((p) => !p.mode || p.mode === 'visit' || p.mode === 'photo')) continue
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const p of left) { x0 = Math.min(x0, p.lng); x1 = Math.max(x1, p.lng); y0 = Math.min(y0, p.lat); y1 = Math.max(y1, p.lat) }
    const km = Math.hypot((x1 - x0) * 111 * Math.cos((y0 * Math.PI) / 180), (y1 - y0) * 111)
    if (km < 1.5 && left.length < 15) for (const p of left) drop.add(pkey(p.lng, p.lat))
  }
  const keep = (lng: number, lat: number) => !drop.has(pkey(lng, lat))
  // 2. Regio's laden voor landen buiten Europa waar je (echt) was
  const real = [...byCountry].filter(([, l]) => l.some((p) => keep(p.lng, p.lat))).map(([c]) => c)
  const europe = new Set(regions.admin1.features.map((f) => f.properties.country))
  const extra = await loadAdmin1For(real.filter((c) => c !== 'NL' && !europe.has(c)))
  return { regions: withAdmin1(regions, extra), keep }
}

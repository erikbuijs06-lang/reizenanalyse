import { dataUrl } from '../lib/dataUrl'
import { FastPolygon, asMulti, loadAdmin1For, withAdmin1, type Regions } from './regions'

/**
 * Grenscontrole en regio's buiten Europa.
 *
 * De landsgrenzen om op te zoeken zijn grof (±1 km). Bij een grens als die tussen Windsor (Canada) en Detroit (VS)
 * kan een punt daardoor in het verkeerde land vallen. Punten vlak bij een grens controleren we daarom met de
 * nauwkeurige grenzen (1:1 miljoen); punten die daar niet in het land liggen tellen niet mee.
 */

export async function prepareRegions(points: { lng: number; lat: number; mode?: string }[], regions: Regions): Promise<{ regions: Regions; keep: (lng: number, lat: number) => boolean }> {
  const countryAt = new Map<string, string | undefined>()
  const country = (lng: number, lat: number) => {
    const k = `${Math.round(lng * 200)},${Math.round(lat * 200)}`
    if (!countryAt.has(k)) countryAt.set(k, regions.countries.lookupNear(lng, lat)?.properties.code)
    return countryAt.get(k)
  }
  const byCountry = new Map<string, { lng: number; lat: number; mode?: string }[]>()
  const nearBorder: { p: { lng: number; lat: number }; c: string }[] = []
  for (const p of points) {
    const c = country(p.lng, p.lat)
    if (!c) continue
    const l = byCountry.get(c)
    if (l) l.push(p); else byCountry.set(c, [p])
    // Ligt er binnen ±3 km een ander land (of zee)? Dan nauwkeurig controleren. Nederland heeft al precieze grenzen.
    if (c === 'NL') continue
    const d = 0.03
    if (country(p.lng + d * 1.5, p.lat) !== c || country(p.lng - d * 1.5, p.lat) !== c || country(p.lng, p.lat + d) !== c || country(p.lng, p.lat - d) !== c) nearBorder.push({ p, c })
  }
  // 1. Punten bij een grens nauwkeurig controleren
  const drop = new Set<string>()
  const pkey = (lng: number, lat: number) => `${Math.round(lng * 1e4)},${Math.round(lat * 1e4)}`
  const need = [...new Set(nearBorder.map((x) => x.c))]
  const detail = new Map<string, FastPolygon>()
  await Promise.all(need.map(async (c) => {
    const fc = await fetch(dataUrl(`regions/detail/land-${c}.json`)).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined)
    const feats = fc?.features ? asMulti<unknown>(fc.features) : []
    if (feats.length) detail.set(c, new FastPolygon(feats.flatMap((f) => f.geometry.coordinates as unknown as number[][][][])))
  }))
  for (const { p, c } of nearBorder) {
    const poly = detail.get(c)
    if (poly && !poly.near(p.lng, p.lat)) drop.add(pkey(p.lng, p.lat))
  }
  // 2. Een land telt pas met een verblijf of foto, of als je er minstens ±1,5 km door reisde
  //    (losse uitschieters aan een grensrivier of over een meer tellen niet)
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
  // 3. Regio's laden voor landen buiten Europa waar je (echt) was
  const real = [...byCountry].filter(([, l]) => l.some((p) => keep(p.lng, p.lat))).map(([c]) => c)
  const europe = new Set(regions.admin1.features.map((f) => f.properties.country))
  const extra = await loadAdmin1For(real.filter((c) => c !== 'NL' && !europe.has(c)))
  return { regions: withAdmin1(regions, extra), keep }
}

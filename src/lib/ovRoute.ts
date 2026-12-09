import { haversineM } from './geo'

type P = [number, number]

/**
 * OV-reis over het spoor: per stuk (van punt naar punt) naar het dichtstbijzijnde station (tot 15 km), dan over
 * het spoornet naar het station bij het volgende punt. Liggen begin en eind bij hetzelfde station (bus of tram in
 * de stad), of is er geen spoor, dan undefined: dan blijft het over de weg.
 */
export async function ovRailRoute(points: P[], maxStationM = 15000): Promise<{ coords: P[]; meters: number } | undefined> {
  if (points.length < 2) return undefined
  const { loadRailNetwork, loadEuropeRailNetwork } = await import('./rail')
  const nl = await loadRailNetwork().catch(() => undefined)
  let europe: Awaited<ReturnType<typeof loadEuropeRailNetwork>> | undefined | null = null
  const out: P[] = []
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]]
    let leg: P[] | undefined
    // Korter dan 4 km: een rit met bus of tram door de stad, niet met de trein
    if (haversineM(a[1], a[0], b[1], b[0]) < 4000) return undefined
    const sa = nl?.nearestStation(a[0], a[1], maxStationM), sb = nl?.nearestStation(b[0], b[1], maxStationM)
    if (sa && sb) {
      if (sa === sb) return undefined // zelfde station: geen treinreis
      leg = nl!.route(sa, sb)?.coords
    }
    if (!leg) {
      if (europe === null) europe = await loadEuropeRailNetwork().catch(() => undefined)
      leg = europe?.routeBetween(a, b, maxStationM)?.coords
    }
    if (!leg || leg.length < 2) return undefined
    // Van je vertrekpunt naar het station en van het station naar je bestemming: korte rechte stukjes
    const near = (p: P, q: P) => haversineM(p[1], p[0], q[1], q[0]) < 150
    const piece: P[] = [...(near(a, leg[0]) ? [] : [a]), ...leg, ...(near(b, leg[leg.length - 1]) ? [] : [b])]
    out.push(...(out.length ? piece.slice(near(out[out.length - 1], piece[0]) ? 1 : 0) : piece))
  }
  let meters = 0
  for (let i = 1; i < out.length; i++) meters += haversineM(out[i - 1][1], out[i - 1][0], out[i][1], out[i][0])
  return { coords: out, meters }
}

const REPAIR_KEY = 'mijn-reizen:ov-spoor-v4' // v3: met het uitgebreide Europese spoornet (en niet meer de oude bewaarde versie)

/**
 * Eenmalig: OV-reizen die je eerder toevoegde (via Google Maps of zelf ingetekend) en toen over de weg werden gelegd,
 * alsnog over het spoor leggen. Geeft het aantal aangepaste reizen terug.
 */
export async function repairOvTrips(): Promise<number> {
  if (localStorage.getItem(REPAIR_KEY)) return 0
  const { db } = await import('../db')
  const trips = await db.trips.filter((t) => (t.source === 'maps' && t.mode === 'train') || (t.source === 'manual' && (t.mode === 'train' || t.mode === 'transit'))).toArray()
  let fixed = 0
  for (const t of trips) {
    const road = await db.roads.get(t.id)
    const route = await db.routes.get(t.id)
    const flat = road?.coords ?? route?.coords
    if (!flat || flat.length < 4) continue
    // Alleen rechte lijnen of ritten over de weg zonder tussenstops opnieuw leggen: jouw eigen tussenpunten blijven
    if (t.source === 'manual' && flat.length > 4) continue
    if (t.source === 'maps') {
      const item = t.sourceId ? await db.maps.get(t.sourceId) : undefined
      if (item?.via?.length) continue
    }
    const a: P = [flat[0], flat[1]], b: P = [flat[flat.length - 2], flat[flat.length - 1]]
    const r = await ovRailRoute([a, b])
    if (!r) continue
    const coords = r.coords.flat()
    if (road) await db.roads.put({ ...road, coords })
    if (route) await db.routes.put({ ...route, coords })
    await db.trips.put({ ...t, distanceM: Math.round(r.meters) })
    fixed++
  }
  localStorage.setItem(REPAIR_KEY, String(Date.now()))
  return fixed
}

import type { Mode, Route, Trip } from './types'
import { flatten, greatCircle } from './lib/geo'

/** Nep-activiteiten om de app te bekijken zolang je echte export er nog niet is. */
export function demoTrips(years = 3): Trip[] {
  return demoData(years).trips
}

/** Plekken rond Utrecht waar de demo-persoon heen gaat. [lng, lat] */
const HOME: [number, number] = [5.1214, 52.0907]
const PLACES: Record<string, [number, number]> = {
  'Naar werk': [4.9041, 52.3676], 'Naar ouders': [6.0830, 52.5168], Terug: HOME,
  'Vakantie heen': [2.0785, 41.2974], 'Vakantie terug': [4.7683, 52.3105],
}

export function demoData(years = 3): { trips: Trip[]; routes: Route[] } {
  let seed = 42
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const trips: Trip[] = []
  const routes: Route[] = []
  const now = new Date()
  /** Een kronkelende lus vanaf huis, ongeveer zo lang als de rit. */
  const loop = (km: number, from: [number, number] = HOME): [number, number][] => {
    const pts: [number, number][] = [from]
    let [x, y] = from
    let dir = rnd() * Math.PI * 2
    const steps = 30, stepDeg = km / steps / 111
    for (let i = 1; i < steps; i++) {
      const back = Math.atan2(from[1] - y, from[0] - x)
      dir += (rnd() - 0.5) * 0.9 + (i > steps / 2 ? (back - dir) * 0.25 : 0)
      x += Math.cos(dir) * stepDeg * 1.6
      y += Math.sin(dir) * stepDeg
      pts.push([x, y])
    }
    pts.push(from)
    return pts
  }
  const startDay = new Date(now.getFullYear() - years + 1, 0, 1)
  // Tijdens de zomervakantie (1–21 augustus) beginnen de tochten in de Pyreneeën
  const PYRENEES: [number, number] = [1.95, 42.35]
  const add = (day: Date, hour: number, mode: Mode, subtype: string, km: number, kmh: number, climb: number, name: string, from?: [number, number]) => {
    const start = new Date(day)
    start.setHours(hour, Math.floor(rnd() * 60))
    const durationS = Math.round((km / kmh) * 3600)
    trips.push({
      id: `demo:${trips.length}`, source: 'demo', sourceId: String(trips.length), mode, subtype, name,
      start: start.getTime(), durationS, elapsedS: Math.round(durationS * 1.15), distanceM: Math.round(km * 1000),
      elevationGainM: Math.round(climb), maxSpeedMs: (kmh * 1.6) / 3.6,
      commute: name === 'Naar werk' || name === 'Naar huis' || undefined,
    })
    const id = trips[trips.length - 1].id
    let line: [number, number][]
    if (mode === 'flight') {
      const from = name === 'Vakantie heen' ? [4.7683, 52.3105] : PLACES['Vakantie heen']
      const to = PLACES[name]
      line = greatCircle(from[0], from[1], to[0], to[1])
    } else if (name === 'Naar werk' || name === 'Naar huis') {
      // Woon-werk met een beetje variatie
      const w = PLACES['Naar werk']
      line = [HOME, [5.06, 52.13], [5.0 + rnd() * 0.004, 52.25], [4.95, 52.33], w]
      if (name === 'Naar huis') line.reverse()
    } else if (PLACES[name]) {
      line = name === 'Terug' ? [PLACES['Naar ouders'], [5.6, 52.3], HOME] : [HOME, [5.6, 52.3], PLACES[name]]
    } else {
      line = loop(km, from)
    }
    routes.push({ tripId: id, source: 'demo', coords: flatten(line) })
  }
  for (let d = new Date(startDay); d <= now; d.setDate(d.getDate() + 1)) {
    const wd = d.getDay()
    const holiday = d.getMonth() === 7 && d.getDate() >= 1 && d.getDate() <= 21
    if (holiday) {
      if (d.getDate() === 1) add(d, 7, 'flight', 'Vliegtuig', 1100 + rnd() * 400, 650, 0, 'Vakantie heen')
      else if (d.getDate() === 21) add(d, 15, 'flight', 'Vliegtuig', 1100 + rnd() * 400, 650, 0, 'Vakantie terug')
      else if (rnd() < 0.6) add(d, 10, 'walking', 'Hike', 12 + rnd() * 10, 3.8, 600 + rnd() * 900, 'Bergwandeling', PYRENEES)
      else if (rnd() < 0.5) add(d, 11, 'car', 'Auto', 20 + rnd() * 60, 60, 0, '', PYRENEES)
      continue
    }
    const summer = Math.sin(((d.getMonth() - 2) / 12) * 2 * Math.PI) // >0 in de zomer
    if (wd >= 1 && wd <= 5 && rnd() < 0.55 + summer * 0.2) {
      add(d, 8, 'cycling', 'Ride', 7 + rnd() * 1.5, 18 + rnd() * 3, 10, 'Naar werk')
      add(d, 17, 'cycling', 'Ride', 7 + rnd() * 1.5, 17 + rnd() * 3, 10, 'Naar huis')
    }
    if ((wd === 2 || wd === 4) && rnd() < 0.5) add(d, 19, 'running', 'Run', 5 + rnd() * 6, 10 + rnd() * 2, 20 + rnd() * 40, 'Avondloopje')
    if (wd === 6 && rnd() < 0.45 + summer * 0.3) add(d, 9, 'cycling', 'Ride', 40 + rnd() * 70, 24 + rnd() * 5, 100 + rnd() * 600, 'Zaterdagrit')
    if (wd === 0 && rnd() < 0.35) add(d, 13, 'walking', 'Walk', 4 + rnd() * 10, 4.5 + rnd(), 15 + rnd() * 80, 'Zondagwandeling')
    if (d.getMonth() === 6 && rnd() < 0.08) add(d, 14, 'water', 'Kayaking', 6 + rnd() * 8, 6, 0, 'Kanoën')
    // Verplaatsingen zoals Google Tijdlijn ze zou vastleggen
    if (wd === 5 && rnd() < 0.6) { add(d, 18, 'train', 'Trein', 60 + rnd() * 40, 80, 0, 'Naar ouders'); add(d, 20, 'transit', 'Bus', 6 + rnd() * 4, 22, 0, '') }
    if (wd === 0 && rnd() < 0.6) add(d, 18, 'train', 'Trein', 60 + rnd() * 40, 80, 0, 'Terug')
    if ((wd === 6 || wd === 0) && rnd() < 0.4) add(d, 11 + Math.floor(rnd() * 6), 'car', 'Auto', 10 + rnd() * 60, 55 + rnd() * 30, 0, '')
  }
  return { trips, routes }
}

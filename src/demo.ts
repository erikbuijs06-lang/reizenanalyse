import type { Mode, Trip } from './types'

/** Nep-activiteiten om de app te bekijken zolang je echte export er nog niet is. */
export function demoTrips(years = 3): Trip[] {
  let seed = 42
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const trips: Trip[] = []
  const now = new Date()
  const startDay = new Date(now.getFullYear() - years + 1, 0, 1)
  const add = (day: Date, hour: number, mode: Mode, subtype: string, km: number, kmh: number, climb: number, name: string) => {
    const start = new Date(day)
    start.setHours(hour, Math.floor(rnd() * 60))
    const durationS = Math.round((km / kmh) * 3600)
    trips.push({
      id: `demo:${trips.length}`, source: 'demo', sourceId: String(trips.length), mode, subtype, name,
      start: start.getTime(), durationS, elapsedS: Math.round(durationS * 1.15), distanceM: Math.round(km * 1000),
      elevationGainM: Math.round(climb), maxSpeedMs: (kmh * 1.6) / 3.6,
      commute: name === 'Naar werk' || name === 'Naar huis' || undefined,
    })
  }
  for (let d = new Date(startDay); d <= now; d.setDate(d.getDate() + 1)) {
    const wd = d.getDay()
    const summer = Math.sin(((d.getMonth() - 2) / 12) * 2 * Math.PI) // >0 in de zomer
    if (wd >= 1 && wd <= 5 && rnd() < 0.55 + summer * 0.2) {
      add(d, 8, 'cycling', 'Ride', 7 + rnd() * 1.5, 18 + rnd() * 3, 10, 'Naar werk')
      add(d, 17, 'cycling', 'Ride', 7 + rnd() * 1.5, 17 + rnd() * 3, 10, 'Naar huis')
    }
    if ((wd === 2 || wd === 4) && rnd() < 0.5) add(d, 19, 'running', 'Run', 5 + rnd() * 6, 10 + rnd() * 2, 20 + rnd() * 40, 'Avondloopje')
    if (wd === 6 && rnd() < 0.45 + summer * 0.3) add(d, 9, 'cycling', 'Ride', 40 + rnd() * 70, 24 + rnd() * 5, 100 + rnd() * 600, 'Zaterdagrit')
    if (wd === 0 && rnd() < 0.35) add(d, 13, 'walking', 'Walk', 4 + rnd() * 10, 4.5 + rnd(), 15 + rnd() * 80, 'Zondagwandeling')
    if (d.getMonth() === 7 && rnd() < 0.3) add(d, 10, 'walking', 'Hike', 12 + rnd() * 10, 3.8, 600 + rnd() * 900, 'Bergwandeling')
    if (d.getMonth() === 6 && rnd() < 0.08) add(d, 14, 'water', 'Kayaking', 6 + rnd() * 8, 6, 0, 'Kanoën')
  }
  return trips
}

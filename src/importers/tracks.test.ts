import { describe, expect, it } from 'vitest'
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js'
import { importTrackFiles, parseGpxTrack, trackToTrip, trackTypeToMode } from './tracks'
import { listZip, zipKind } from './files'
import { dedupe } from '../stats'
import type { Trip } from '../types'

/** Zoals Komoot een gelopen tocht exporteert (ingekort). */
const komootGpx = (start: string, n = 60, kmPerPoint = 0.08) => {
  const t0 = Date.parse(start)
  const pts = Array.from({ length: n }, (_, i) => {
    const lat = 52.10 + i * (kmPerPoint / 111), lng = 5.20 + Math.sin(i / 5) * 0.001
    const ele = 10 + Math.sin(i / 8) * 15
    return `<trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"><ele>${ele.toFixed(1)}</ele><time>${new Date(t0 + i * 60000).toISOString()}</time></trkpt>`
  }).join('\n')
  return `<?xml version='1.0' encoding='UTF-8'?>
<gpx version="1.1" creator="https://www.komoot.de" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>Wandeling op de Heuvelrug</name><author><link href="https://www.komoot.de"><text>komoot</text></link></author></metadata>
  <trk><name>Wandeling op de Heuvelrug</name><trkseg>
${pts}
  </trkseg></trk>
</gpx>`
}
const plannedGpx = `<?xml version="1.0"?><gpx creator="https://www.komoot.de"><trk><name>Geplande tocht</name><trkseg>
<trkpt lat="52.1" lon="5.2"><ele>10</ele></trkpt><trkpt lat="52.11" lon="5.21"><ele>12</ele></trkpt></trkseg></trk></gpx>`

describe('Komoot / GPX', () => {
  it('leest punten met hoogte en tijd, naam en maker', () => {
    const t = parseGpxTrack(komootGpx('2025-04-12T09:00:00Z'))
    expect(t.points).toHaveLength(60)
    expect(t.points[0].t).toBe(Date.parse('2025-04-12T09:00:00Z'))
    expect(t.points[0].ele).toBeCloseTo(10, 0)
    expect(t.name).toBe('Wandeling op de Heuvelrug')
    expect(t.creator).toContain('komoot')
  })
  it('maakt er een wandeling van (4,8 km/u) met afstand, duur en hoogtemeters', () => {
    const r = trackToTrip('Wandeling.gpx', parseGpxTrack(komootGpx('2025-04-12T09:00:00Z')))
    if (!r || r === 'planned') throw new Error('geen tocht')
    expect(r.trip).toMatchObject({ source: 'komoot', mode: 'walking', name: 'Wandeling op de Heuvelrug', durationS: 59 * 60 })
    expect(r.trip.distanceM / 1000).toBeGreaterThan(4.5)
    expect(r.trip.distanceM / 1000).toBeLessThan(5.5)
    expect(r.trip.elevationGainM).toBeGreaterThan(10)
    expect(r.route.coords.length).toBeGreaterThan(4)
  })
  it('geplande route zonder tijden wordt overgeslagen', () => {
    expect(trackToTrip('Gepland.gpx', parseGpxTrack(plannedGpx))).toBe('planned')
  })
  it('soort activiteit', () => {
    expect(trackTypeToMode('hike', 4)).toBe('walking')
    expect(trackTypeToMode('touringbicycle', 18)).toBe('cycling')
    expect(trackTypeToMode('mtb', 15)).toBe('cycling')
    expect(trackTypeToMode('jogging', 10)).toBe('running')
    expect(trackTypeToMode(undefined, 4.5)).toBe('walking')
    expect(trackTypeToMode(undefined, 20)).toBe('cycling')
  })
  it('zip met wandelingen (en een geplande route) wordt herkend en ingelezen', async () => {
    const w = new ZipWriter(new BlobWriter('application/zip'))
    await w.add('komoot/tours/2025-04-12_Wandeling.gpx', new TextReader(komootGpx('2025-04-12T09:00:00Z')))
    await w.add('komoot/tours/2025-05-01_Wandeling.gpx', new TextReader(komootGpx('2025-05-01T10:00:00Z')))
    await w.add('komoot/tours/Gepland.gpx', new TextReader(plannedGpx))
    await w.add('komoot/profile.json', new TextReader('{}'))
    const entries = await listZip(new File([await w.close()], 'komoot-export.zip'))
    expect(zipKind(entries)).toBe('tracks')
    const r = await importTrackFiles(entries)
    expect(r.trips).toHaveLength(2)
    expect(r.planned).toBe(1)
    expect(r.komoot).toBe(2)
  })
  it('wandeling die ook in Strava staat telt één keer; unieke blijft', async () => {
    const k1 = trackToTrip('a.gpx', parseGpxTrack(komootGpx('2025-04-12T09:00:00Z'))) as { trip: Trip }
    const k2 = trackToTrip('b.gpx', parseGpxTrack(komootGpx('2025-05-01T10:00:00Z'))) as { trip: Trip }
    const strava: Trip = { id: 'strava:1', source: 'strava', sourceId: '1', mode: 'walking', subtype: 'Walk', start: Date.parse('2025-04-12T09:02:00Z'), durationS: 3500, elapsedS: 3600, distanceM: 4900 }
    const r = dedupe([strava, k1.trip, k2.trip])
    expect(r.trips.map((t) => t.id)).toEqual(['strava:1', k2.trip.id])
    expect(r.removed).toBe(1)
  })
})

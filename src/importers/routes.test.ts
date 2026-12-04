import { describe, expect, it } from 'vitest'
import { gzipSync, strToU8 } from 'fflate'
import { Encoder, Profile } from '@garmin/fitsdk'
import JSZip from 'jszip'
import { parseGpx, parseTcx, parseFit, parseTrackFile } from './routes'
import { importStravaFile } from './strava'
import { greatCircle, simplify, haversineM } from '../lib/geo'
import { parseGoogleTimeline } from './google'
import { aggregatePlaces } from '../lib/places'

const GPX = `<?xml version="1.0"?><gpx><trk><trkseg>
<trkpt lat="52.0907" lon="5.1214"><ele>3</ele></trkpt>
<trkpt lon="5.1300" lat="52.0950"></trkpt>
<trkpt lat="0" lon="0"></trkpt>
<trkpt lat="52.1000" lon="5.1400"/>
</trkseg></trk></gpx>`

const TCX = `\n<?xml version="1.0"?><TrainingCenterDatabase><Trackpoint><Position>
<LatitudeDegrees>52.1</LatitudeDegrees><LongitudeDegrees>5.1</LongitudeDegrees></Position></Trackpoint>
<Trackpoint><Position><LatitudeDegrees>52.2</LatitudeDegrees><LongitudeDegrees>5.2</LongitudeDegrees></Position></Trackpoint>
</TrainingCenterDatabase>`

function makeFit(points: [number, number][]): Uint8Array {
  const enc = new Encoder()
  const semi = (deg: number) => Math.round((deg * 2 ** 31) / 180)
  const t0 = new Date('2025-05-01T10:00:00Z')
  enc.onMesg(Profile.MesgNum.FILE_ID, { type: 'activity', manufacturer: 'development', product: 0, timeCreated: t0, serialNumber: 1 } as never)
  points.forEach(([lng, lat], i) =>
    enc.onMesg(Profile.MesgNum.RECORD, { timestamp: new Date(t0.getTime() + i * 1000), positionLat: semi(lat), positionLong: semi(lng) } as never))
  return enc.close()
}

describe('routebestanden', () => {
  it('GPX: leest punten en slaat 0,0 over', () => {
    expect(parseGpx(GPX)).toEqual([[5.1214, 52.0907], [5.13, 52.095], [5.14, 52.1]])
  })
  it('TCX', () => expect(parseTcx(TCX)).toEqual([[5.1, 52.1], [5.2, 52.2]]))
  it('FIT', () => {
    const pts = parseFit(makeFit([[5.1, 52.1], [5.2, 52.2]]))
    expect(pts).toHaveLength(2)
    expect(pts[1][0]).toBeCloseTo(5.2, 5)
    expect(pts[1][1]).toBeCloseTo(52.2, 5)
  })
  it('pakt .gz automatisch uit', () => {
    expect(parseTrackFile('a.gpx.gz', gzipSync(strToU8(GPX)))).toHaveLength(3)
    expect(parseTrackFile('a.tcx.gz', gzipSync(strToU8(TCX)))).toHaveLength(2)
    expect(parseTrackFile('a.fit.gz', gzipSync(makeFit([[5, 52], [5.1, 52.1]])))).toHaveLength(2)
  })
})

describe('Strava-zip met routes', () => {
  it('koppelt routebestanden via de Filename-kolom', async () => {
    const zip = new JSZip()
    zip.file('export_123/activities.csv', [
      'Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Filename,Moving Time,Distance',
      '1,"Jan 6, 2020, 4:31:24 PM",Rit,Ride,3600,30,activities/987.fit.gz,3500,30000',
      '2,"Jan 7, 2020, 4:31:24 PM",Loop,Run,1800,5,activities/988.gpx,1700,5000',
      '3,"Jan 8, 2020, 4:31:24 PM",Zwift,Virtual Ride,1800,20,activities/989.gpx,1800,20000',
      '4,"Jan 9, 2020, 4:31:24 PM",Handmatig,Walk,1800,3,,1800,3000',
    ].join('\n'))
    zip.file('export_123/activities/987.fit.gz', gzipSync(makeFit([[5.1, 52.1], [5.15, 52.12], [5.2, 52.2]])))
    zip.file('export_123/activities/988.gpx', GPX)
    zip.file('export_123/activities/989.gpx', GPX)
    const blob = await zip.generateAsync({ type: 'arraybuffer' })
    const r = await importStravaFile(new File([blob], 'export.zip'))
    expect(r.trips).toHaveLength(4)
    expect(r.routes.map((x) => x.tripId).sort()).toEqual(['strava:1', 'strava:2']) // virtueel: geen route
    expect(r.trips[0].startLat).toBeCloseTo(52.1, 4)
    expect(r.trips[0].endLng).toBeCloseTo(5.2, 4)
  })
})

describe('geo', () => {
  it('simplify houdt bochten en gooit rechte stukken weg', () => {
    const straight: [number, number][] = Array.from({ length: 50 }, (_, i) => [5 + i * 0.001, 52])
    expect(simplify(straight)).toHaveLength(2)
    const corner: [number, number][] = [[5, 52], [5.01, 52], [5.02, 52], [5.02, 52.01], [5.02, 52.02]]
    expect(simplify(corner)).toEqual([[5, 52], [5.02, 52], [5.02, 52.02]])
  })
  it('grootcirkel begint en eindigt goed en springt niet over de datumgrens', () => {
    const arc = greatCircle(4.76, 52.31, -122.38, 37.62) // Schiphol → San Francisco
    expect(arc[0][0]).toBeCloseTo(4.76)
    expect(arc.at(-1)![1]).toBeCloseTo(37.62)
    expect(Math.max(...arc.map((p) => p[1]))).toBeGreaterThan(60) // boog gaat over Groenland
    const pacific = greatCircle(139.78, 35.55, -118.4, 33.94) // Tokio → Los Angeles
    for (let i = 1; i < pacific.length; i++) expect(Math.abs(pacific[i][0] - pacific[i - 1][0])).toBeLessThan(20)
  })
  it('haversine', () => expect(haversineM(52.3676, 4.9041, 52.0907, 5.1214) / 1000).toBeCloseTo(34.4, 0))
})

describe('Google-routes', () => {
  it('koppelt tussenpunten op tijd aan verplaatsingen (Android)', () => {
    const r = parseGoogleTimeline({
      semanticSegments: [
        { startTime: '2025-03-01T08:00:00+01:00', endTime: '2025-03-01T09:00:00+01:00',
          activity: { start: { latLng: '52.0°, 5.0°' }, end: { latLng: '52.3°, 5.3°' }, distanceMeters: 40000, topCandidate: { type: 'IN_PASSENGER_VEHICLE' } } },
        { startTime: '2025-03-01T08:00:00+01:00', endTime: '2025-03-01T10:00:00+01:00', timelinePath: [
          { point: '52.1°, 5.25°', time: '2025-03-01T08:20:00+01:00' },
          { point: '52.2°, 5.0°', time: '2025-03-01T08:40:00+01:00' },
          { point: '60.0°, 9.0°', time: '2025-03-01T09:30:00+01:00' }, // na de rit
        ] },
      ],
    })
    expect(r.routes).toHaveLength(1)
    expect(r.routes[0].coords).toEqual([5, 52, 5.25, 52.1, 5, 52.2, 5.3, 52.3])
  })
  it('werkt ook met iPhone-offsets in minuten', () => {
    const r = parseGoogleTimeline([
      { startTime: '2025-06-10T14:00:00.000+02:00', endTime: '2025-06-10T14:40:00.000+02:00',
        activity: { start: 'geo:52.0,5.0', end: 'geo:52.3,5.3', distanceMeters: '48000', topCandidate: { type: 'in passenger vehicle' } } },
      { startTime: '2025-06-10T14:00:00.000+02:00', endTime: '2025-06-10T16:00:00.000+02:00',
        timelinePath: [{ point: 'geo:52.1,5.3', durationMinutesOffsetFromStartTime: '10' }, { point: 'geo:53,6', durationMinutesOffsetFromStartTime: '90' }] },
    ])
    expect(r.routes[0].coords).toEqual([5, 52, 5.3, 52.1, 5.3, 52.3])
  })
})

describe('plekken', () => {
  it('groepeert bezoeken per plek', () => {
    const v = (id: string, placeId: string | undefined, startH: number, hours: number, type?: string) => ({
      id, source: 'google' as const, start: startH * 3600000, end: (startH + hours) * 3600000, lat: 52, lng: 5, placeId, semanticType: type,
    })
    const p = aggregatePlaces([v('1', 'A', 0, 2), v('2', 'A', 100, 3, 'HOME'), v('3', 'B', 50, 1), v('4', undefined, 60, 1)])
    expect(p).toHaveLength(3)
    const a = p.find((x) => x.key === 'A')!
    expect(a).toMatchObject({ count: 2, hours: 5, first: 0, last: 100 * 3600000, type: 'HOME' })
  })
})

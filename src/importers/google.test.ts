import { describe, expect, it } from 'vitest'
import { googleTypeToMode, parseGoogleTimeline, parseLatLng } from './google'

const ANDROID = {
  semanticSegments: [
    {
      startTime: '2025-03-01T08:00:00.000+01:00', endTime: '2025-03-01T08:25:00.000+01:00',
      startTimeTimezoneUtcOffsetMinutes: 60, endTimeTimezoneUtcOffsetMinutes: 60,
      activity: {
        start: { latLng: '52.3676°, 4.9041°' }, end: { latLng: '52.0907°, 5.1214°' },
        distanceMeters: 41234.5, probability: 0.97,
        topCandidate: { type: 'IN_TRAIN', probability: 0.88 },
      },
    },
    {
      startTime: '2025-03-01T08:25:00.000+01:00', endTime: '2025-03-01T17:00:00.000+01:00',
      visit: { hierarchyLevel: 0, probability: 0.9, topCandidate: { placeId: 'ChIJabc', semanticType: 'WORK', probability: 0.8, placeLocation: { latLng: '52.0907°, 5.1214°' } } },
    },
    { startTime: '2025-03-01T08:00:00.000+01:00', endTime: '2025-03-01T09:00:00.000+01:00', timelinePath: [{ point: '52.1°, 4.2°', time: '2025-03-01T08:01:00.000+01:00' }] },
    { timelineMemory: { trip: {} } },
    { startTime: 'kapot', endTime: 'kapot', activity: { topCandidate: { type: 'WALKING' } } },
  ],
  rawSignals: [],
  userLocationProfile: {},
}

const IPHONE = [
  {
    startTime: '2025-06-10T14:00:00.000+02:00', endTime: '2025-06-10T14:40:00.000+02:00',
    activity: { probability: '0.99', start: 'geo:52.370216,4.895168', end: 'geo:52.155172,5.387201', distanceMeters: '48000.0', topCandidate: { type: 'in passenger vehicle', probability: '0.92' } },
  },
  {
    startTime: '2025-06-10T14:40:00.000+02:00', endTime: '2025-06-10T18:00:00.000+02:00',
    visit: { hierarchyLevel: '0', probability: '0.9', topCandidate: { probability: '0.8', semanticType: 'Inferred Home', placeID: 'ChIJxyz', placeLocation: 'geo:52.155172,5.387201' } },
  },
  { startTime: '2025-06-10T14:00:00.000+02:00', endTime: '2025-06-10T16:00:00.000+02:00', timelinePath: [{ point: 'geo:52.3,4.9', durationMinutesOffsetFromStartTime: '10' }] },
]

describe('parseLatLng', () => {
  it('leest alle notaties', () => {
    expect(parseLatLng('52.3676°, 4.9041°')).toEqual({ lat: 52.3676, lng: 4.9041 })
    expect(parseLatLng('geo:52.37,-4.89')).toEqual({ lat: 52.37, lng: -4.89 })
    expect(parseLatLng({ latLng: '-33.86°, 151.2°' })).toEqual({ lat: -33.86, lng: 151.2 })
    expect(parseLatLng('onzin')).toBeUndefined()
    expect(parseLatLng(undefined)).toBeUndefined()
  })
})

describe('googleTypeToMode', () => {
  it.each([
    ['IN_PASSENGER_VEHICLE', 'car'], ['in passenger vehicle', 'car'], ['MOTORCYCLING', 'car'],
    ['IN_TRAIN', 'train'], ['in train', 'train'], ['IN_BUS', 'transit'], ['in subway', 'transit'], ['IN_TRAM', 'transit'],
    ['FLYING', 'flight'], ['flying', 'flight'], ['IN_FERRY', 'water'], ['CYCLING', 'cycling'],
    ['WALKING', 'walking'], ['RUNNING', 'running'], ['UNKNOWN_ACTIVITY_TYPE', 'other'], ['SKIING', 'other'],
  ])('%s → %s', (type, mode) => expect(googleTypeToMode(type)).toBe(mode))
})

describe('parseGoogleTimeline – Android', () => {
  const r = parseGoogleTimeline(ANDROID)
  it('herkent het formaat', () => expect(r.format).toBe('android'))
  it('leest verplaatsingen', () => {
    expect(r.trips).toHaveLength(1)
    const t = r.trips[0]
    expect(t.mode).toBe('train')
    expect(t.subtype).toBe('Trein')
    expect(t.distanceM).toBe(41234.5)
    expect(t.durationS).toBe(25 * 60)
    expect(new Date(t.start).toISOString()).toBe('2025-03-01T07:00:00.000Z')
    expect(t.startLat).toBe(52.3676)
    expect(t.endLng).toBe(5.1214)
    expect(t.confidence).toBe(0.88)
  })
  it('leest bezoeken', () => {
    expect(r.visits).toHaveLength(1)
    expect(r.visits[0]).toMatchObject({ placeId: 'ChIJabc', semanticType: 'WORK', lat: 52.0907 })
  })
  it('telt kapotte segmenten', () => expect(r.skipped).toBe(1))
})

describe('parseGoogleTimeline – iPhone', () => {
  const r = parseGoogleTimeline(IPHONE)
  it('herkent het formaat', () => expect(r.format).toBe('iphone'))
  it('leest getallen die als tekst staan', () => {
    expect(r.trips).toHaveLength(1)
    expect(r.trips[0]).toMatchObject({ mode: 'car', subtype: 'Auto', distanceM: 48000, confidence: 0.92, startLat: 52.370216 })
    expect(r.visits[0]).toMatchObject({ placeId: 'ChIJxyz', semanticType: 'INFERRED HOME' })
  })
})

describe('onbekend bestand', () => {
  it('geeft een melding met de vorm maar zonder inhoud', () => {
    expect(() => parseGoogleTimeline({ foo: [1], bar: 2 })).toThrow(/object met: foo, bar/)
  })
})

import { describe, expect, it } from 'vitest'
import { parseStravaCsv, parseStravaDate, stravaTypeToMode } from './strava'

const HEADER =
  'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Max Heart Rate,Relative Effort,Commute,Activity Private Note,Activity Gear,Filename,Athlete Weight,Bike Weight,Elapsed Time,Moving Time,Distance,Max Speed,Average Speed,Elevation Gain'

const CSV = [
  HEADER,
  '1001,"Jan 6, 2020, 4:31:24 PM",Rondje,Ride,,3720,30.5,,,false,,,activities/1001.gpx,,,3720.0,3600.0,30512.3,12.4,8.47,215.0',
  '1002,"Mar 1, 2021, 7:05:00 AM","Ochtendloop, kort",Run,,1900,5.1,,,true,,,,,,1900.0,1800.0,5102.0,4.1,2.83,12.0',
  '1003,"Dec 31, 2022, 11:59:59 PM",Zwift,Virtual Ride,,3600,40.0,,,false,,,,,,3600.0,3600.0,40000.0,15.0,11.1,300.0',
  '1004,kapotte datum,Fout,Ride,,1,1,,,false,,,,,,1,1,1,1,1,1',
].join('\n')

describe('parseStravaDate', () => {
  it('leest Engelse datums als UTC', () => {
    expect(new Date(parseStravaDate('Jan 6, 2020, 4:31:24 PM')).toISOString()).toBe('2020-01-06T16:31:24.000Z')
    expect(new Date(parseStravaDate('Mar 1, 2021, 12:05:00 AM')).toISOString()).toBe('2021-03-01T00:05:00.000Z')
    expect(new Date(parseStravaDate('Mar 1, 2021, 12:05:00 PM')).toISOString()).toBe('2021-03-01T12:05:00.000Z')
  })
  it('leest Nederlandse datums', () => {
    expect(new Date(parseStravaDate('6 jan. 2020, 16:31:24')).toISOString()).toBe('2020-01-06T16:31:24.000Z')
    expect(new Date(parseStravaDate('3 mrt. 2021, 08:00:00')).toISOString()).toBe('2021-03-03T08:00:00.000Z')
  })
  it('geeft NaN bij onzin', () => expect(parseStravaDate('kapotte datum')).toBeNaN())
})

describe('stravaTypeToMode', () => {
  it.each([
    ['Ride', 'cycling'], ['E-Bike Ride', 'cycling'], ['Virtual Ride', 'cycling'], ['Gravel Ride', 'cycling'],
    ['Run', 'running'], ['Trail Run', 'running'], ['Walk', 'walking'], ['Hike', 'walking'],
    ['Swim', 'water'], ['Kayaking', 'water'], ['Weight Training', 'other'], ['Yoga', 'other'],
    ['Fietsrit', 'cycling'], ['Wandeling', 'walking'],
  ])('%s → %s', (type, mode) => expect(stravaTypeToMode(type)).toBe(mode))
})

describe('parseStravaCsv', () => {
  const { trips, skipped } = parseStravaCsv(CSV)

  it('leest geldige rijen en slaat kapotte over', () => {
    expect(trips).toHaveLength(3)
    expect(skipped).toBe(1)
  })
  it('gebruikt de tweede Distance-kolom (meters) en Moving Time', () => {
    const ride = trips[0]
    expect(ride.id).toBe('strava:1001')
    expect(ride.distanceM).toBeCloseTo(30512.3)
    expect(ride.durationS).toBe(3600)
    expect(ride.elapsedS).toBe(3720)
    expect(ride.elevationGainM).toBe(215)
    expect(ride.maxSpeedMs).toBe(12.4)
    expect(ride.mode).toBe('cycling')
  })
  it('kan met komma’s in namen en woon-werk overweg', () => {
    expect(trips[1].name).toBe('Ochtendloop, kort')
    expect(trips[1].commute).toBe(true)
    expect(trips[1].mode).toBe('running')
  })
  it('markeert virtuele ritten', () => expect(trips[2].virtual).toBe(true))
  it('geeft een duidelijke fout bij een verkeerd bestand', () => {
    expect(() => parseStravaCsv('naam,leeftijd\nErik,20')).toThrow(/geen Strava/)
  })
})

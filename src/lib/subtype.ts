import type { Trip } from '../types'

/** Strava gebruikt Engelse soortnamen ("Ride", "Walk"): in de app tonen we Nederlands. */
const NL: Record<string, string> = {
  Ride: 'Fietsrit', EBikeRide: 'E-bikerit', GravelRide: 'Gravelrit', MountainBikeRide: 'Mountainbikerit', EMountainBikeRide: 'E-mountainbikerit',
  VirtualRide: 'Virtuele rit', Velomobile: 'Velomobiel', Handcycle: 'Handbike',
  Run: 'Hardloopronde', TrailRun: 'Trailrun', VirtualRun: 'Virtuele loop',
  Walk: 'Wandeling', Hike: 'Bergwandeling', Snowshoe: 'Sneeuwschoenwandeling', Wheelchair: 'Rolstoelrit',
  Swim: 'Zwemmen', Kayaking: 'Kajakken', Canoeing: 'Kanoën', Rowing: 'Roeien', VirtualRow: 'Virtueel roeien', Sail: 'Zeilen',
  StandUpPaddling: 'Suppen', Surfing: 'Surfen', Kitesurf: 'Kitesurfen', Windsurf: 'Windsurfen',
  AlpineSki: 'Skiën', BackcountrySki: 'Toerskiën', NordicSki: 'Langlaufen', Snowboard: 'Snowboarden',
  IceSkate: 'Schaatsen', InlineSkate: 'Skeeleren', Skateboard: 'Skateboarden', RollerSki: 'Rolskiën',
  Workout: 'Training', WeightTraining: 'Krachttraining', Yoga: 'Yoga', Crossfit: 'Crossfit', Elliptical: 'Crosstrainer',
  StairStepper: 'Traplopen', RockClimbing: 'Klimmen', Golf: 'Golf', Soccer: 'Voetbal', Tennis: 'Tennis',
}
export const subtypeNl = (s: string | undefined) => (s && NL[s.replace(/\s+/g, '')]) || s || ''

/** Zelfde rit, met een Nederlandse soortnaam. */
export function localizeTrip(t: Trip): Trip {
  const nl = subtypeNl(t.subtype)
  return nl === t.subtype ? t : { ...t, subtype: nl }
}

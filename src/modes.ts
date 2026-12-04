import type { Mode } from './types'

export interface ModeInfo {
  label: string
  emoji: string
  /** Vaste kleur: een vervoersmiddel houdt altijd dezelfde kleur, ook als je filtert. */
  color: { light: string; dark: string }
}

/**
 * Volgorde = vaste kleurslot-volgorde uit een gevalideerd kleurenblind-veilig palet.
 * Verander de volgorde niet zonder de kleuren opnieuw te controleren.
 */
export const MODES: Record<Mode, ModeInfo> = {
  cycling: { label: 'Fietsen', emoji: '🚲', color: { light: '#257de0', dark: '#338ced' } },
  walking: { label: 'Wandelen', emoji: '🥾', color: { light: '#f47230', dark: '#e76624' } },
  running: { label: 'Hardlopen', emoji: '🏃', color: { light: '#00b894', dark: '#00a888' } },
  car: { label: 'Auto', emoji: '🚗', color: { light: '#f2a600', dark: '#d28e05' } },
  train: { label: 'Trein', emoji: '🚆', color: { light: '#ee7fac', dark: '#e24d8b' } },
  transit: { label: 'Bus/tram/metro', emoji: '🚌', color: { light: '#008a17', dark: '#0aac23' } },
  flight: { label: 'Vliegen', emoji: '✈️', color: { light: '#6a4ce2', dark: '#9887ef' } },
  water: { label: 'Water', emoji: '⛵', color: { light: '#ec4647', dark: '#eb6263' } },
  other: { label: 'Overig', emoji: '•', color: { light: '#8a8a8a', dark: '#9c9c9c' } },
}

export const MODE_ORDER = Object.keys(MODES) as Mode[]

/** Modi die op eigen kracht gaan: deze km "besparen" CO₂ ten opzichte van de auto. */
export const HUMAN_POWERED: Mode[] = ['cycling', 'walking', 'running']

/** Gemiddelde uitstoot per km in kg CO₂ (afgerond, bron: CO2emissiefactoren.nl-orde van grootte). */
export const CO2_KG_PER_KM: Record<Mode, number> = {
  cycling: 0,
  walking: 0,
  running: 0,
  car: 0.17,
  train: 0.005,
  transit: 0.08,
  flight: 0.2,
  water: 0.1,
  other: 0,
}

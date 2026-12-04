/** Vervoersmiddelen die de app kent. Elke bron wordt naar één van deze vertaald. */
export type Mode =
  | 'cycling'
  | 'walking'
  | 'running'
  | 'car'
  | 'train'
  | 'transit'
  | 'flight'
  | 'water'
  | 'other'

export type Source = 'strava' | 'google' | 'komoot' | 'demo'

/** Eén verplaatsing of activiteit, ongeacht de bron. */
export interface Trip {
  /** Uniek: `${source}:${sourceId}` – opnieuw importeren overschrijft dus netjes. */
  id: string
  source: Source
  sourceId: string
  mode: Mode
  /** Oorspronkelijk type uit de bron, bijv. "Ride", "E-Bike Ride", "Hike". */
  subtype: string
  name?: string
  /** Starttijd in milliseconden sinds 1970 (UTC). */
  start: number
  /** Bewegingstijd in seconden. */
  durationS: number
  /** Totale tijd inclusief pauzes, in seconden. */
  elapsedS: number
  distanceM: number
  elevationGainM?: number
  /** Hoogste snelheid in meter per seconde. */
  maxSpeedMs?: number
  /** Virtuele rit (bijv. Zwift): telt mee in sportstatistieken, niet op de kaart. */
  virtual?: boolean
  commute?: boolean
}

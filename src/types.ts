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
  /** Begin- en eindpunt (graden), als de bron die geeft. */
  startLat?: number
  startLng?: number
  endLat?: number
  endLng?: number
  /** Hoe zeker de bron is van het vervoersmiddel (0–1), bijv. bij Google Tijdlijn. */
  confidence?: number
}

/** Een verblijf op een plek (uit Google Tijdlijn). */
export interface Visit {
  id: string
  source: Source
  start: number
  end: number
  lat: number
  lng: number
  /** Google place ID, om dezelfde plek te herkennen. */
  placeId?: string
  /** Bijv. HOME, WORK, INFERRED_HOME, UNKNOWN. */
  semanticType?: string
}

/** De lijn van een verplaatsing, vereenvoudigd en plat opgeslagen: [lng, lat, lng, lat, …]. */
export interface Route {
  tripId: string
  source: Source
  coords: number[]
}

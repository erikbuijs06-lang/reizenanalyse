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

export type Source = 'strava' | 'google' | 'komoot' | 'gpx' | 'ns' | 'maps' | 'manual' | 'demo' | 'polarsteps'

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
  /** Hoogtemeters zijn door de app geschat uit een hoogtekaart (niet gemeten door een GPS-apparaat). */
  elevationEstimated?: boolean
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
  /** OV-reizen (NS / OV-chipkaart) */
  ov?: OvDetails
  /** Je hebt deze rit zelf aangepast (vervoer, naam of samengevoegd) */
  edited?: boolean
  /** Zelf aangepaste route (plat), gaat voor alle andere lijnen */
  editedRoute?: number[]
  /** Rit die je zelf hebt aangevinkt uit je Google Maps-routegeschiedenis */
  fromMaps?: { itemId: string; returnTrip?: boolean }
}

export interface OvDetails {
  from: string
  to?: string
  /** Stationscode (bijv. UT), als het een treinstation is. */
  fromCode?: string
  toCode?: string
  fromCountry?: string
  toCountry?: string
  costEur?: number
  travelClass?: string
  product?: string
  /** Vergeten uit te checken (of een correctie-/instaptarief). */
  missedCheckout?: boolean
  /** Afstand komt uit de officiële tarieftabel (anders: geschat). */
  tariffDistance?: boolean
  /** Afstand berekend over het echte spoor (nauwkeurigst). */
  railDistance?: boolean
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

/** Een foto (of video) met locatie. De foto zelf blijft waar hij is; we bewaren alleen een klein voorbeeld. */
export interface Photo {
  /** Uniek: de Google Foto's-link, of anders naam + tijdstip. */
  id: string
  source: 'google-photos' | 'folder' | 'polarsteps'
  takenAt: number
  lat: number
  lng: number
  name: string
  /** Link naar de foto in Google Foto's, als die bekend is. */
  url?: string
  /** Map of album waar de foto in stond. */
  album?: string
  video?: boolean
  hasThumb?: boolean
  /** Polarsteps: bij welke stap de foto hoort */
  step?: string
}

export interface Thumb { id: string; blob: Blob }

/** Een rit die over echte wegen is gelegd (via een routeserver), plat opgeslagen: [lng, lat, …]. */
export interface RoadRoute {
  tripId: string
  status: 'ok' | 'failed'
  coords?: number[]
  /** routeprofiel: auto, fiets of lopen */
  profile?: string
  distanceM?: number
  at: number
  /** Versie van de zoekmethode; mislukte ritten van een oudere versie worden opnieuw geprobeerd. */
  v?: number
  /** Welke poging lukte: 'tussenpunten', 'begin-eind' of 'ander profiel'. */
  method?: string
}

/** Eén actie uit je Google Maps-geschiedenis ("Mijn activiteit"), of een gelabelde plaats. */
export interface MapsItem {
  id: string
  kind: 'search' | 'route' | 'place' | 'area' | 'use' | 'explore' | 'mymaps' | 'report' | 'label' | 'other'
  /** Tijdstip (ms); 0 voor gelabelde plaatsen */
  time: number
  /** Zoekterm, bestemming, plaatsnaam of label */
  text: string
  /** Bij routes: vertrekpunt (leeg = je locatie op dat moment) */
  from?: string
  /** Bij routes: coördinaten van het vertrekpunt, als die in de link stonden */
  fromLat?: number
  fromLng?: number
  /** Bij routes: adres van het vertrekpunt (bijv. uit "Thuis (Straat 1, Plaats)") */
  fromAddress?: string
  /** Bij routes: tussenstops (adressen), in volgorde */
  via?: string[]
  /** Bij routes: gekozen vervoer, als dat bekend is */
  mode?: 'car' | 'cycling' | 'walking' | 'transit'
  lat?: number
  lng?: number
  /** Ligt lat/lng precies op de plek (true) of is het het midden van het kaartbeeld (false)? */
  exact?: boolean
  address?: string
}

/** Een aanpassing die je zelf aan een rit deed. Apart bewaard, zodat een nieuwe import hem niet overschrijft. */
export interface TripEdit {
  tripId: string
  mode?: Mode
  name?: string
  /** Rit verbergen (bijv. een foute Google-rit); blijft bewaard, dus terug te halen */
  hidden?: boolean
  /** Deze rit is samengevoegd met de rit ervoor (id van die rit) */
  mergedInto?: string
  /** Ander begintijdstip (ms), bijv. een terugreis die eigenlijk twee weken later was */
  start?: number
  /** Zelf aangepaste route, plat: [lng, lat, lng, lat, …] */
  route?: number[]
  /** Afstand bij de aangepaste route (m) */
  distanceM?: number
  at: number
}

/** Een stap uit je Polarsteps-dagboek: plek, moment en wat je erover schreef. */
export interface JournalStep {
  id: string
  /** Naam van de reis in Polarsteps */
  trip: string
  name: string
  description: string
  lat: number
  lng: number
  start: number
  end?: number
  /** Plaatsnaam en land zoals Polarsteps ze geeft */
  place?: string
  country?: string
}

/** Een plek of top op je verlanglijst. */
export interface Wish {
  id: string
  name: string
  lat: number
  lng: number
  note?: string
  addedAt: number
}

/** Je eigen aanpassing aan een reis (naam, begin en eind, verbergen), of een zelf toegevoegde reis. */
export interface JourneyEdit {
  /** Id van de herkende reis, of `eigen:…` voor een zelf toegevoegde */
  id: string
  name?: string
  from?: number
  to?: number
  hidden?: boolean
  /** Zelf toegevoegd (geen herkende reis) */
  manual?: boolean
  at: number
}

import Dexie, { type Table } from 'dexie'
import type { StreetArea } from './knowledge/streets'
import type { PeakTile } from './knowledge/peaks'
import type { PlateFriend, PlateRound, PlateSighting } from './plates/store'
import type { JourneyEdit, JournalStep, Wish, MapsItem, Photo, RoadRoute, Route, Thumb, Trip, TripEdit, Visit } from './types'

export interface SafetyCopy { id: string; at: number; reason: 'restore' | 'clear'; trips: number; plates: number; blob: Blob }

/** Alles wordt lokaal in je browser bewaard (IndexedDB). Er gaat niets naar een server. */
class ReizenDB extends Dexie {
  trips!: Table<Trip, string>
  visits!: Table<Visit, string>
  routes!: Table<Route, string>
  photos!: Table<Photo, string>
  thumbs!: Table<Thumb, string>
  roads!: Table<RoadRoute, string>
  maps!: Table<MapsItem, string>
  edits!: Table<TripEdit, string>
  streets!: Table<StreetArea, string>
  steps!: Table<JournalStep, string>
  peakTiles!: Table<PeakTile, string>
  wishes!: Table<Wish, string>
  /** Reisfoto's in hoge kwaliteit (voor herbeleven en verhalen); los van de kleine voorbeelden */
  large!: Table<Thumb, string>
  /** Je aanpassingen aan reizen en zelf toegevoegde reizen */
  journeyEdits!: Table<JourneyEdit, string>
  /** Nummerborden die je zag */
  plates!: Table<PlateSighting, string>
  /** Vakantierondes voor de nummerborden */
  plateRounds!: Table<PlateRound, string>
  /** Laatst ontvangen standen van vrienden en familie */
  plateFriends!: Table<PlateFriend, string>
  /** Kopie van je gegevens van vlak vóór een back-up terugzetten of alles wissen (om dat ongedaan te maken) */
  safety!: Table<SafetyCopy, string>
  constructor() {
    super('mijn-reizen')
    this.version(1).stores({ trips: 'id, source, mode, start' })
    this.version(2).stores({ visits: 'id, source, start, placeId' })
    this.version(3).stores({ routes: 'tripId, source' })
    this.version(4).stores({ photos: 'id, takenAt, source', thumbs: 'id' })
    this.version(5).stores({ roads: 'tripId, status' })
    this.version(6).stores({ maps: 'id, kind, time' })
    this.version(7).stores({ edits: 'tripId' })
    this.version(8).stores({ streets: 'code' })
    this.version(9).stores({ steps: 'id, start' })
    this.version(10).stores({ peakTiles: 'key' })
    this.version(11).stores({ wishes: 'id, addedAt' })
    this.version(12).stores({ large: 'id' })
    this.version(13).stores({ journeyEdits: 'id' })
    this.version(14).stores({ plates: 'id, country, at' })
    this.version(15).stores({ plateRounds: 'id, from' })
    this.version(16).stores({ plateFriends: 'id, receivedAt' })
    this.version(17).stores({ safety: 'id' })
  }
}

export const db = new ReizenDB()

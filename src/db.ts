import Dexie, { type Table } from 'dexie'
import type { Route, Trip, Visit } from './types'

/** Alles wordt lokaal in je browser bewaard (IndexedDB). Er gaat niets naar een server. */
class ReizenDB extends Dexie {
  trips!: Table<Trip, string>
  visits!: Table<Visit, string>
  routes!: Table<Route, string>
  constructor() {
    super('mijn-reizen')
    this.version(1).stores({ trips: 'id, source, mode, start' })
    this.version(2).stores({ visits: 'id, source, start, placeId' })
    this.version(3).stores({ routes: 'tripId, source' })
  }
}

export const db = new ReizenDB()

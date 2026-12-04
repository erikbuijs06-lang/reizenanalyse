import Dexie, { type Table } from 'dexie'
import type { Trip, Visit } from './types'

/** Alles wordt lokaal in je browser bewaard (IndexedDB). Er gaat niets naar een server. */
class ReizenDB extends Dexie {
  trips!: Table<Trip, string>
  visits!: Table<Visit, string>
  constructor() {
    super('mijn-reizen')
    this.version(1).stores({ trips: 'id, source, mode, start' })
    this.version(2).stores({ visits: 'id, source, start, placeId' })
  }
}

export const db = new ReizenDB()

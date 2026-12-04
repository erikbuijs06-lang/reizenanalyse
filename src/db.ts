import Dexie, { type Table } from 'dexie'
import type { Trip } from './types'

/** Alles wordt lokaal in je browser bewaard (IndexedDB). Er gaat niets naar een server. */
class ReizenDB extends Dexie {
  trips!: Table<Trip, string>
  constructor() {
    super('mijn-reizen')
    this.version(1).stores({ trips: 'id, source, mode, start' })
  }
}

export const db = new ReizenDB()

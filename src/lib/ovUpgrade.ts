import { db } from '../db'
import { loadRailNetwork } from './rail'

/**
 * Eerder geïmporteerde NS-reizen hebben een afstand uit de tarieftabel (die bij lange reizen te laag is).
 * Eén keer bijwerken naar de afstand over het echte spoor. Geeft het aantal bijgewerkte reizen.
 */
export async function upgradeNsDistances(): Promise<number> {
  const todo = await db.trips.where('source').equals('ns')
    .filter((t) => !!t.ov?.fromCode && !!t.ov?.toCode && !t.ov?.railDistance && !t.ov?.missedCheckout).toArray()
  if (!todo.length) return 0
  const rail = await loadRailNetwork()
  const updates = todo.flatMap((t) => {
    const r = rail.route(t.ov!.fromCode!, t.ov!.toCode!)
    return r ? [{ key: t.id, changes: { distanceM: Math.round(r.meters), ov: { ...t.ov!, railDistance: true, tariffDistance: undefined } } }] : []
  })
  if (updates.length) await db.trips.bulkUpdate(updates)
  return updates.length
}

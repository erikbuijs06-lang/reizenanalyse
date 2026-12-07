import { useState } from 'react'
import type { Mode, Trip } from '../types'
import { MODES, MODE_ORDER } from '../modes'
import { nextTrip, saveEdit, undoEdit } from '../lib/edits'
import { deleteManualTrip } from '../lib/manualRoutes'
import { date, km } from '../lib/format'

/** Rit aanpassen: vervoer, naam, verbergen, samenvoegen met de volgende rit, of je aanpassingen terugdraaien. */
export function TripEditor({ trip, all, onDone }: { trip: Trip; all: Trip[]; onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<Mode>(trip.mode)
  const [name, setName] = useState(trip.name ?? '')
  const next = nextTrip(trip, all)
  const run = (f: () => Promise<void>) => async () => { await f(); await onDone() }
  return (
    <div className="trip-editor small">
      <label>Vervoer{' '}
        <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
          {MODE_ORDER.map((m) => <option key={m} value={m}>{MODES[m].emoji} {MODES[m].label}</option>)}
        </select>
      </label>
      <label>Naam <input value={name} onChange={(e) => setName(e.target.value)} placeholder={trip.subtype} /></label>
      <button className="primary" onClick={run(() => saveEdit(trip.id, { mode: mode !== trip.mode ? mode : undefined, name: name.trim() && name !== trip.name ? name.trim() : undefined }))}>Opslaan</button>
      {next && <button onClick={run(() => saveEdit(next.id, { mergedInto: trip.id }))} title={`${next.name ?? next.subtype} · ${date(next.start)} · ${km(next.distanceM / 1000)}`}>⛓️ Samenvoegen met volgende</button>}
      {trip.source === 'manual'
        ? <button className="danger" onClick={run(async () => { if (confirm('Deze ingetekende rit verwijderen?')) await deleteManualTrip(trip.id) })}>🗑️ Verwijderen</button>
        : <button className="danger" onClick={run(() => saveEdit(trip.id, { hidden: true }))}>🙈 Verbergen</button>}
      {trip.edited && <button className="link" onClick={run(() => undoEdit(trip.id))}>Aanpassingen terugdraaien</button>}
    </div>
  )
}

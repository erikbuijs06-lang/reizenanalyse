import { useState } from 'react'
import type { Mode, Trip } from '../types'
import { MODES, MODE_ORDER } from '../modes'
import { nextTrip, saveEdit, undoEdit } from '../lib/edits'
import { deleteManualTrip } from '../lib/manualRoutes'
import { date, km } from '../lib/format'

/** Lokale datum en tijd voor een datetime-local-veld. */
const toLocal = (t: number) => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }

/** Rit aanpassen: vervoer, naam, datum en tijd, route, verbergen, samenvoegen met de volgende rit, of je aanpassingen terugdraaien. */
export function TripEditor({ trip, all, onDone, onEditRoute }: { trip: Trip; all: Trip[]; onDone: () => Promise<void>; onEditRoute?: () => void }) {
  const [mode, setMode] = useState<Mode>(trip.mode)
  const [name, setName] = useState(trip.name ?? '')
  const [when, setWhen] = useState(toLocal(trip.start))
  const newStart = when ? new Date(when).getTime() : trip.start
  const moved = Math.abs(newStart - trip.start) >= 60000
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
      <label>Wanneer <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
      {moved && <span className="muted">{Math.abs(Math.round((newStart - trip.start) / 86400000)) >= 1 ? `${Math.round((newStart - trip.start) / 86400000)} dagen ${newStart > trip.start ? 'later' : 'eerder'}` : 'andere tijd'}</span>}
      <button className="primary" onClick={run(() => saveEdit(trip.id, { mode: mode !== trip.mode ? mode : undefined, name: name.trim() && name !== trip.name ? name.trim() : undefined, ...(moved ? { start: newStart } : {}) }))}>Opslaan</button>
      {onEditRoute && <button onClick={onEditRoute}>〰️ Route aanpassen</button>}
      {next && <button onClick={run(() => saveEdit(next.id, { mergedInto: trip.id }))} title={`${next.name ?? next.subtype} · ${date(next.start)} · ${km(next.distanceM / 1000)}`}>⛓️ Samenvoegen met volgende</button>}
      {trip.source === 'manual'
        ? <button className="danger" onClick={run(async () => { if (confirm('Deze ingetekende rit verwijderen?')) await deleteManualTrip(trip.id) })}>🗑️ Verwijderen</button>
        : <button className="danger" onClick={run(() => saveEdit(trip.id, { hidden: true }))}>🙈 Verbergen</button>}
      {trip.edited && <button className="link" onClick={run(() => undoEdit(trip.id))}>Aanpassingen terugdraaien</button>}
    </div>
  )
}

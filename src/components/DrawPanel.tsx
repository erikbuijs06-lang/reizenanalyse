import type { Mode } from '../types'
import { MODES } from '../modes'
import { km } from '../lib/format'

export interface DrawState {
  points: [number, number][]
  /** Lijn per stuk tussen twee punten (nog bezig = undefined) */
  segments: ([number, number][] | undefined)[]
  mode: Mode
  follow: boolean
  name: string
  when: string // datetime-local
  returnTrip: boolean
  saving?: boolean
}

const DRAW_MODES: Mode[] = ['car', 'cycling', 'walking', 'running', 'train', 'transit', 'flight', 'water']

interface Props {
  s: DrawState
  meters: number
  busy: boolean
  consent: boolean
  onChange: (p: Partial<DrawState>) => void
  onConsent: (on: boolean) => void
  onUndo: () => void
  onClear: () => void
  onSave: () => void
  onCancel: () => void
}

/** Paneel boven de kaart tijdens het intekenen van een rit. */
export function DrawPanel({ s, meters, busy, consent, onChange, onConsent, onUndo, onClear, onSave, onCancel }: Props) {
  const followable = s.mode !== 'flight' && s.mode !== 'other'
  return (
    <div className="draw-panel">
      <div className="draw-head"><strong>✏️ Rit intekenen</strong><span className="muted small">{matchMedia('(pointer: coarse)').matches ? 'tik' : 'klik'} punten op de kaart</span></div>
      <div className="draw-grid">
        <label>Vervoer
          <select value={s.mode} onChange={(e) => onChange({ mode: e.target.value as Mode })}>
            {DRAW_MODES.map((m) => <option key={m} value={m}>{MODES[m].emoji} {MODES[m].label}</option>)}
          </select>
        </label>
        <label>Wanneer
          <input type="datetime-local" value={s.when} onChange={(e) => onChange({ when: e.target.value })} />
        </label>
        <label className="wide">Naam
          <input value={s.name} placeholder="Bijv. Vakantie naar Frankrijk" onChange={(e) => onChange({ name: e.target.value })} />
        </label>
      </div>
      {followable && (
        <label className="small">
          <input type="checkbox" checked={s.follow && (s.mode === 'train' || s.mode === 'water' || consent)} onChange={(e) => { if (s.mode !== 'train' && s.mode !== 'water' && e.target.checked && !consent) onConsent(true); onChange({ follow: e.target.checked }) }} />
          {s.mode === 'train' ? ' Spoor volgen' : s.mode === 'water' ? ' Over water volgen' : s.mode === 'transit' ? ' Spoor of weg volgen' : ' Wegen volgen'}
          {s.mode === 'water' && <span className="muted"> (over een veerbootlijn als die er is, anders de kortste weg over zee)</span>}
          {s.mode === 'transit' && <span className="muted"> (tussen plaatsen over het spoor; korte ritten in de stad over de weg, via de routeserver van OpenStreetMap)</span>}
          {s.mode !== 'train' && s.mode !== 'transit' && s.mode !== 'water' && <span className="muted"> (via de routeserver van OpenStreetMap: de aangeklikte punten gaan daarheen)</span>}
        </label>
      )}
      <label className="small"><input type="checkbox" checked={s.returnTrip} onChange={(e) => onChange({ returnTrip: e.target.checked })} /> Ook de terugrit toevoegen</label>
      <div className="draw-stats small">{s.points.length} punten · {km(meters / 1000)}{busy ? ' · route zoeken…' : ''}</div>
      <div className="import-actions">
        <button onClick={onUndo} disabled={!s.points.length}>↶ Laatste punt</button>
        <button onClick={onClear} disabled={!s.points.length}>Wissen</button>
        <button className="primary" onClick={onSave} disabled={s.points.length < 2 || busy || s.saving}>Opslaan</button>
        <button className="link" onClick={onCancel}>Annuleren</button>
      </div>
    </div>
  )
}

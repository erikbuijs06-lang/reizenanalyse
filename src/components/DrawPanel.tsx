import { useState } from 'react'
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
  /** Bezig met de route van een bestaande rit */
  edit?: { tripId: string; manual: boolean; hadRoute: boolean }
  /** Gekozen punt (om weg te halen) */
  selected?: number
  /** Er is iets veranderd sinds het begin */
  changed?: boolean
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
  /** Route aanpassen: het gekozen punt weghalen */
  onRemove?: () => void
  /** Route aanpassen: terug naar de oorspronkelijke route */
  onReset?: () => void
}

/** Paneel boven de kaart tijdens het intekenen van een rit. */
export function DrawPanel({ s, meters, busy, consent, onChange, onConsent, onUndo, onClear, onSave, onCancel, onRemove, onReset }: Props) {
  const followable = s.mode !== 'flight' && s.mode !== 'other'
  const tap = matchMedia('(pointer: coarse)').matches ? 'Tik' : 'Klik'
  // Op een telefoon klapt het paneel in tot één regel, zodat de kaart vrij blijft om op te tikken
  const [more, setMore] = useState(() => !matchMedia('(max-width: 640px)').matches)
  const moreBtn = <button className="link small draw-more" onClick={() => setMore(!more)} aria-expanded={more}>{more ? 'Minder ▴' : 'Meer ▾'}</button>
  if (s.edit) {
    return (
      <div className="draw-panel">
        <div className="draw-head"><strong>Route aanpassen</strong><span className="muted small draw-name">{s.name}</span>{moreBtn}</div>
        {more ? (
          <ul className="draw-help small">
            <li><strong>Sleep</strong> een punt om de route te verleggen.</li>
            <li><strong>{tap}</strong> op de kaart om een tussenpunt toe te voegen; het komt vanzelf op de goede plek in de route.</li>
            <li><strong>{tap}</strong> op een punt om het te kiezen en weg te halen.</li>
          </ul>
        ) : <div className="muted small">Sleep een punt, of {tap.toLowerCase()} op de kaart voor een tussenpunt.</div>}
        {more && followable && (
          <label className="small">
            <input type="checkbox" checked={s.follow && (s.mode === 'train' || s.mode === 'water' || consent)} onChange={(e) => { if (s.mode !== 'train' && s.mode !== 'water' && e.target.checked && !consent) onConsent(true); onChange({ follow: e.target.checked }) }} />
            {' '}Nieuwe stukken over de weg leggen <span className="muted">(via de routeserver van OpenStreetMap; anders een rechte lijn)</span>
          </label>
        )}
        <div className="draw-stats small">{s.points.length} punten · {km(meters / 1000)}{busy ? ' · route zoeken…' : ''}{s.changed ? '' : ' · nog niets veranderd'}</div>
        <div className="import-actions">
          {s.selected !== undefined && <button onClick={onRemove} disabled={s.points.length <= 2}>Punt weghalen</button>}
          <button className="primary" onClick={onSave} disabled={!s.changed || busy || s.saving}>Route opslaan</button>
          <button className="link" onClick={onCancel}>Annuleren</button>
        </div>
        {more && s.edit.hadRoute && !s.edit.manual && <button className="link small" onClick={onReset}>Oorspronkelijke route terugzetten</button>}
      </div>
    )
  }
  return (
    <div className="draw-panel">
      <div className="draw-head"><strong>✏️ Rit intekenen</strong><span className="muted small">{tap.toLowerCase()} punten op de kaart</span>{moreBtn}</div>
      {!more && (
        <div className="draw-compact">
          <select value={s.mode} onChange={(e) => onChange({ mode: e.target.value as Mode })} aria-label="Vervoer">
            {DRAW_MODES.map((m) => <option key={m} value={m}>{MODES[m].emoji} {MODES[m].label}</option>)}
          </select>
          <span className="muted small">{s.when ? new Date(s.when).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}{s.name ? ` · ${s.name}` : ''}{s.returnTrip ? ' · met terugrit' : ''}</span>
        </div>
      )}
      {more && <>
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
      </>}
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

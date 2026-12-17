import { useState } from 'react'
import { db } from '../db'
import type { Journey } from '../journeys'
import { date } from '../lib/format'

const toDay = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const dayFrom = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime() }
const dayTo = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59, 999).getTime() }

/**
 * Een reis aanpassen (naam, eerste en laatste dag, samenvoegen met de volgende, verwijderen) of een eigen reis
 * toevoegen. Je aanpassingen liggen over de herkende reizen heen; terugdraaien kan altijd.
 */
export function JourneyEditor({ journey, title, next, onDone }: { journey?: Journey; title?: string; next?: { j: Journey; title: string }; onDone: (openId?: string | null) => void }) {
  const [name, setName] = useState(journey?.name ?? '')
  const [from, setFrom] = useState(journey ? toDay(journey.from) : '')
  const [to, setTo] = useState(journey ? toDay(journey.to) : '')
  const [busy, setBusy] = useState(false)
  const manual = journey?.id.startsWith('eigen:') ?? true
  const valid = !!from && !!to && dayFrom(from) <= dayTo(to)
  const run = async (f: () => Promise<string | null | undefined>) => { setBusy(true); try { onDone(await f()) } finally { setBusy(false) } }

  const save = () => run(async () => {
    const f = dayFrom(from), t = dayTo(to)
    if (!journey) {
      const id = `eigen:${Date.now()}`
      await db.journeyEdits.put({ id, manual: true, name: name.trim() || 'Eigen reis', from: f, to: t, at: Date.now() })
      return id
    }
    const cur = await db.journeyEdits.get(journey.id)
    await db.journeyEdits.put({ ...cur, id: journey.id, manual: manual || undefined, name: name.trim() || undefined,
      from: f !== journey.from || cur?.from !== undefined ? f : undefined, to: t !== journey.to || cur?.to !== undefined ? t : undefined, at: Date.now() })
    return journey.id
  })
  const merge = () => run(async () => {
    if (!journey || !next) return journey?.id
    const cur = await db.journeyEdits.get(journey.id)
    await db.journeyEdits.put({ ...cur, id: journey.id, manual: manual || undefined, name: cur?.name ?? journey.name, from: Math.min(journey.from, next.j.from), to: Math.max(journey.to, next.j.to), at: Date.now() })
    // Een eigen reis die erin opgaat: weg; een herkende reis valt er vanzelf binnen
    if (next.j.id.startsWith('eigen:')) await db.journeyEdits.delete(next.j.id)
    return journey.id
  })
  const remove = () => run(async () => {
    if (!journey || !confirm(`„${title ?? journey.name}” verwijderen? ${manual ? '' : 'De ritten blijven gewoon bewaard; je kunt de reis later terughalen via "Verborgen reizen".'}`)) return journey?.id
    if (manual) await db.journeyEdits.delete(journey.id)
    else await db.journeyEdits.put({ ...(await db.journeyEdits.get(journey.id)), id: journey.id, hidden: true, at: Date.now() })
    return null
  })
  const undo = () => run(async () => { if (journey) await db.journeyEdits.delete(journey.id); return journey?.id })

  return (
    <div className="journey-editor">
      <div className="journey-editor-grid">
        <label className="wide">Naam<input value={name} placeholder={title ?? 'Bijv. Zomer in Noorwegen'} onChange={(e) => setName(e.target.value)} /></label>
        <label>Eerste dag<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Laatste dag<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {journey && <p className="muted small">Was de terugreis later (of de heenreis eerder)? Schuif de laatste of eerste dag op; ritten in die periode horen er dan bij.</p>}
      {!journey && <p className="muted small">Een reis die de app niet zelf herkende, bijvoorbeeld een weekend weg dichtbij. Alle ritten, foto's en stappen in die periode horen erbij.</p>}
      <div className="import-actions">
        <button className="btn-primary" disabled={!valid || busy} onClick={save}>{journey ? 'Opslaan' : 'Reis toevoegen'}</button>
        {next && <button disabled={busy} onClick={merge} title={`${next.title}, ${date(next.j.from)}`}>Samenvoegen met „{next.title}”</button>}
        {journey && <button className="danger" disabled={busy} onClick={remove}>Reis verwijderen</button>}
        {journey?.edited && !manual && <button className="btn-text" disabled={busy} onClick={undo}>Aanpassingen terugdraaien</button>}
        <button className="btn-text" onClick={() => onDone(journey?.id)}>Annuleren</button>
      </div>
    </div>
  )
}

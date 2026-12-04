import { useState } from 'react'
import { importStravaFile } from '../importers/strava'
import { importGoogleFile } from '../importers/google'
import { demoData } from '../demo'
import type { Route, Trip, Visit } from '../types'

interface Props {
  hasData: boolean
  onImport: (data: { trips: Trip[]; visits?: Visit[]; routes?: Route[] }, replaceSource?: Trip['source']) => Promise<void>
  onClear: () => Promise<void>
}

export function ImportPanel({ hasData, onImport, onClear }: Props) {
  const [status, setStatus] = useState<{ kind: 'ok' | 'error' | 'busy'; text: string } | null>(null)
  const [dragging, setDragging] = useState(false)

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return
    for (const file of Array.from(files)) {
      setStatus({ kind: 'busy', text: `${file.name} inlezen…` })
      try {
        if (file.name.toLowerCase().endsWith('.json')) {
          const { trips, visits, routes, skipped, format } = await importGoogleFile(file)
          // Een nieuwe tijdlijn-export bevat alles opnieuw: vervang de vorige.
          await onImport({ trips, visits, routes }, 'google')
          setStatus({
            kind: 'ok',
            text: `Google Tijdlijn (${format === 'android' ? 'Android' : 'iPhone'}): ${trips.length} verplaatsingen en ${visits.length} bezoeken geïmporteerd${skipped ? ` (${skipped} overgeslagen)` : ''}.`,
          })
        } else {
          const { trips, routes, skipped } = await importStravaFile(file, (done, total) =>
            setStatus({ kind: 'busy', text: `Routes inlezen… ${done} van ${total}` }),
          )
          await onImport({ trips, routes })
          setStatus({
            kind: 'ok',
            text: `${trips.length} Strava-activiteiten en ${routes.length} routes geïmporteerd${skipped ? ` (${skipped} regels overgeslagen)` : ''}.`,
          })
        }
      } catch (e) {
        setStatus({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
      }
    }
  }

  const body = (
    <>
      <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files) }}
      >
        <p><strong>Sleep je bestanden hierheen</strong></p>
        <p className="muted small">
          Strava-export (<code>.zip</code> of <code>activities.csv</code>) · Google Tijdlijn (<code>Timeline.json</code> of <code>location-history.json</code>)
        </p>
        <label className="button">
          Bestand kiezen
          <input type="file" accept=".zip,.csv,.json" multiple hidden onChange={(e) => handleFiles(e.target.files)} />
        </label>
        <p className="muted small">Alles blijft in je eigen browser. Er wordt niets geüpload.</p>
      </div>
      <div className="import-actions">
        <button onClick={async () => { await onImport(demoData(), 'demo'); setStatus({ kind: 'ok', text: 'Demodata geladen.' }) }}>
          Demodata laden
        </button>
        {hasData && (
          <button className="danger" onClick={async () => {
            if (confirm('Alle geïmporteerde gegevens uit deze browser wissen?')) { await onClear(); setStatus(null) }
          }}>
            Alles wissen
          </button>
        )}
      </div>
      {status && <p className={`status ${status.kind}`} role="status">{status.text}</p>}
    </>
  )

  // Zodra er data is, klapt het importvak in zodat het dashboard en de kaart de ruimte krijgen.
  if (!hasData) return <section className="card import">{body}</section>
  return (
    <details className="card import-details">
      <summary>Gegevens importeren of beheren</summary>
      <div className="import">{body}</div>
    </details>
  )
}

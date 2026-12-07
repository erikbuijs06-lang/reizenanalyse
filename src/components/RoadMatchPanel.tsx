import { useEffect, useState } from 'react'
import {
  hasConsent, onRoadProgress, resetRoads, roadProgress, roadSummary, setConsent, startRoadMatching, stopRoadMatching, type RoadProgress,
} from '../lib/roads'
import { fmt0 } from '../lib/format'

type Summary = Awaited<ReturnType<typeof roadSummary>>

/** Kaartje boven de kaart: ritten over land (auto, fiets, lopen, bus/tram) over echte wegen leggen. */
export function RoadMatchPanel({ dataVersion, onBatch }: { dataVersion: number; onBatch: () => void }) {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [progress, setProgress] = useState<RoadProgress>(roadProgress)
  const [consent, setConsentState] = useState(hasConsent)
  const [open, setOpen] = useState(false)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => onRoadProgress(setProgress), [])
  useEffect(() => { if (!progress.running) roadSummary().then(setSummary) }, [dataVersion, progress.running, refresh])

  if (!summary || summary.candidates === 0) return null
  const { candidates, ok, failed, pending } = summary
  const left = progress.running ? progress.total - progress.done : pending
  // Gemiddeld ±2 verzoeken per rit (soms zijn meer pogingen nodig), één per seconde
  const minutes = Math.ceil((left * 2.2) / 60)
  const eta = minutes >= 90 ? `ca. ${fmt0(minutes / 60)} uur` : `ca. ${fmt0(Math.max(1, minutes))} min`
  const start = () => startRoadMatching(onBatch)

  // Alles klaar en ingeklapt: één regel
  if (!progress.running && pending === 0 && !open) {
    return (
      <section className="card road-panel compact">
        <span className="small">🛣️ {fmt0(ok)} van {fmt0(candidates)} ritten liggen op de weg{failed ? ` · ${fmt0(failed)} niet gevonden (verborgen)` : ''}</span>
        <button className="link small" onClick={() => setOpen(true)}>Opties</button>
      </section>
    )
  }

  return (
    <section className="card road-panel">
      <div className="road-head">
        <strong>🛣️ Ritten op de weg leggen</strong>
        {!progress.running && pending === 0 && <button className="link small" onClick={() => setOpen(false)}>Inklappen</button>}
      </div>
      <div className="road-stats small">
        <span>✅ {fmt0(ok)} op de weg</span>
        <span>⏳ {fmt0(progress.running ? left : pending)} nog te doen</span>
        <span>🚫 {fmt0(failed)} niet gevonden{failed ? ' (verborgen, zie "Ritten zonder weg")' : ''}</span>
      </div>
      {progress.running ? (
        <>
          <p className="small">Bezig: {fmt0(progress.done)} van {fmt0(progress.total)} · nog {eta}. Je kunt de app gewoon gebruiken; de kaart werkt zich tussendoor bij. Sluit je de app, dan gaat het de volgende keer verder.</p>
          <div className="progress"><div className="progress-fill" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
          <div><button onClick={stopRoadMatching}>Pauzeren</button></div>
        </>
      ) : (
        <>
          {pending > 0 && (
            <p className="small">
              {fmt0(pending)} ritten staan nog als rechte of hoekige lijnen op de kaart. De app legt ze over de echte wegen met de gratis routeserver
              van OpenStreetMap ({eta}, één verzoek per seconde). Per rit probeert hij meerdere manieren: langs je eigen punten, alleen begin en eind,
              en met een ander vervoersprofiel als Google zich vergiste.
            </p>
          )}
          <p className="small muted">
            🔒 Hiervoor gaan het begin, het eind en tussenpunten van elke rit naar die server (routing.openstreetmap.de, beheerd door FOSSGIS in
            Duitsland). Er gaat geen naam of andere informatie mee; de resultaten worden alleen in je eigen browser bewaard.
          </p>
          {progress.error && <p className="status error">{progress.error}</p>}
          <label className="small"><input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setConsentState(e.target.checked) }} /> Ik vind het goed dat deze punten naar de routeserver gaan</label>
          <div className="import-actions">
            {pending > 0 && <button disabled={!consent} onClick={start}>Op de weg leggen ({fmt0(pending)})</button>}
            <button disabled={!consent} onClick={async () => {
              if (!confirm(`Alle ${fmt0(candidates)} ritten opnieuw op de weg leggen? Eerder gevonden wegen worden gewist (${fmt0(Math.ceil((candidates * 2.2) / 60))} min).`)) return
              await resetRoads()
              onBatch()
              setRefresh((n) => n + 1)
              start()
            }}>Alles opnieuw</button>
          </div>
        </>
      )}
    </section>
  )
}

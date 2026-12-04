import { useEffect, useState } from 'react'
import { hasConsent, onRoadProgress, pendingRoadTrips, roadProgress, setConsent, startRoadMatching, stopRoadMatching, type RoadProgress } from '../lib/roads'
import { fmt0 } from '../lib/format'

const HIDE_KEY = 'mijn-reizen:wegen-verbergen'

/** Kaartje boven de kaart: auto-, fiets- en wandelritten uit Google Tijdlijn over echte wegen leggen. */
export function RoadMatchPanel({ dataVersion, onBatch }: { dataVersion: number; onBatch: () => void }) {
  const [pending, setPending] = useState<number | null>(null)
  const [progress, setProgress] = useState<RoadProgress>(roadProgress)
  const [consent, setConsentState] = useState(hasConsent)
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === String(dataVersion))

  useEffect(() => onRoadProgress(setProgress), [])
  useEffect(() => { if (!progress.running) pendingRoadTrips().then((t) => setPending(t.length)) }, [dataVersion, progress.running])

  if (pending === null || (pending === 0 && !progress.running)) return null
  if (hidden && !progress.running) return null

  const left = progress.running ? progress.total - progress.done : pending
  const minutes = Math.ceil((left * 1.2) / 60)
  const eta = minutes >= 90 ? `ca. ${fmt0(minutes / 60)} uur` : `ca. ${fmt0(minutes)} min`

  return (
    <section className="card road-panel">
      <div className="road-head">
        <strong>🛣️ Ritten op de weg leggen</strong>
        {!progress.running && <button className="link small" onClick={() => { localStorage.setItem(HIDE_KEY, String(dataVersion)); setHidden(true) }}>Verbergen</button>}
      </div>
      {progress.running ? (
        <>
          <p className="small">Bezig: {fmt0(progress.done)} van {fmt0(progress.total)} ritten ({fmt0(progress.ok)} gelukt{progress.failed ? `, ${fmt0(progress.failed)} niet gevonden` : ''}) · nog {eta}.
            Je kunt de app gewoon gebruiken; de kaart werkt zich tussendoor bij. Sluit je de app, dan gaat het de volgende keer verder.</p>
          <div className="progress"><div className="progress-fill" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
          <button onClick={stopRoadMatching}>Pauzeren</button>
        </>
      ) : (
        <>
          <p className="small">
            {fmt0(pending)} auto-, fiets- en wandelritten uit Google Tijdlijn staan nu als rechte of hoekige lijnen op de kaart.
            De app kan ze over de echte wegen leggen met de gratis routeserver van OpenStreetMap ({eta}, één rit per seconde).
          </p>
          <p className="small muted">
            🔒 Hiervoor worden het begin, het eind en een aantal tussenpunten van elke rit naar die server gestuurd (routing.openstreetmap.de, beheerd door
            FOSSGIS in Duitsland). Er gaat geen naam of andere informatie mee, en de resultaten worden alleen in je eigen browser bewaard.
          </p>
          {progress.error && <p className="status error">{progress.error}</p>}
          <label className="small"><input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setConsentState(e.target.checked) }} /> Ik vind het goed dat deze punten naar de routeserver gaan</label>
          <div><button disabled={!consent} onClick={() => startRoadMatching(onBatch)}>{progress.done ? 'Verdergaan' : 'Op de weg leggen'}</button></div>
        </>
      )}
    </section>
  )
}

import { useEffect, useState } from 'react'
import { hasConsent, onRoadProgress, pendingRoadTrips, roadProgress, setConsent, startRoadMatching, stopRoadMatching, ROAD_VERSION, type RoadProgress } from '../lib/roads'
import { db } from '../db'
import { fmt0 } from '../lib/format'

const HIDE_KEY = 'mijn-reizen:wegen-verbergen'

/** Kaartje boven de kaart: auto-, fiets- en wandelritten uit Google Tijdlijn over echte wegen leggen. */
export function RoadMatchPanel({ dataVersion, onBatch }: { dataVersion: number; onBatch: () => void }) {
  const [pending, setPending] = useState<number | null>(null)
  /** Hoeveel van de te doen ritten eerder al eens mislukten (worden nu met de verbeterde methode opnieuw geprobeerd) */
  const [retry, setRetry] = useState(0)
  const [progress, setProgress] = useState<RoadProgress>(roadProgress)
  const [consent, setConsentState] = useState(hasConsent)
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === String(dataVersion))

  useEffect(() => onRoadProgress(setProgress), [])
  useEffect(() => {
    if (progress.running) return
    Promise.all([pendingRoadTrips(), db.roads.toArray()]).then(([t, earlier]) => {
      const old = new Set(earlier.filter((r) => (r.v ?? 1) < ROAD_VERSION).map((r) => r.tripId))
      setPending(t.length)
      setRetry(t.filter((x) => old.has(x.id)).length)
    })
  }, [dataVersion, progress.running])

  if (pending === null || (pending === 0 && !progress.running)) return null
  if (hidden && !progress.running) return null

  const left = progress.running ? progress.total - progress.done : pending
  // Gemiddeld ±1,5 verzoek per rit (soms is een tweede of derde poging nodig), één per seconde
  const minutes = Math.ceil((left * 1.6) / 60)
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
            {retry > 0 && retry === pending
              ? <>{fmt0(retry)} ritten konden eerder niet (goed) op de weg gelegd worden: geen route gevonden of een omweg. Met de verbeterde methode (meer pogingen, ook met alleen begin en eind of een ander vervoersprofiel) lukt dat waarschijnlijk alsnog ({eta}).</>
              : <>{fmt0(pending)} ritten uit Google Tijdlijn (auto, fiets, lopen, bus/tram){retry ? `, waarvan ${fmt0(retry)} eerder mislukt,` : ''} staan nu als rechte of hoekige lijnen op de kaart.
                De app kan ze over de echte wegen leggen met de gratis routeserver van OpenStreetMap ({eta}, één verzoek per seconde).</>}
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

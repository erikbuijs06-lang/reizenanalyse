import { useEffect, useState } from 'react'
import { elevationProgress, hasElevationConsent, onElevationProgress, pendingElevationTrips, setElevationConsent, startElevation, stopElevation, type ElevationProgress } from '../lib/elevation'
import { fmt0 } from '../lib/format'

const HIDE_KEY = 'mijn-reizen:hoogte-verbergen'

/** Kaartje bij de statistieken: hoogtemeters schatten voor fiets-, wandel- en hardlooptochten zonder hoogtedata. */
export function ElevationPanel({ dataVersion, onBatch }: { dataVersion: number; onBatch: () => void }) {
  const [pending, setPending] = useState<number | null>(null)
  const [progress, setProgress] = useState<ElevationProgress>(elevationProgress)
  const [consent, setConsent] = useState(hasElevationConsent)
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === String(dataVersion))

  useEffect(() => onElevationProgress(setProgress), [])
  useEffect(() => { if (!progress.running) pendingElevationTrips().then((t) => setPending(t.length)) }, [dataVersion, progress.running])

  if (!progress.running && (!pending || hidden)) return null
  return (
    <section className="card road-panel">
      <div className="road-head">
        <strong>⛰️ Hoogtemeters berekenen</strong>
        {!progress.running && <button className="link small" onClick={() => { localStorage.setItem(HIDE_KEY, String(dataVersion)); setHidden(true) }}>Verbergen</button>}
      </div>
      {progress.running ? (
        <>
          <p className="small">Bezig: {fmt0(progress.done)} van {fmt0(progress.total)} tochten. Je kunt de app gewoon gebruiken.</p>
          <div className="progress"><div className="progress-fill" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
          <div><button onClick={stopElevation}>Pauzeren</button></div>
        </>
      ) : (
        <>
          <p className="small">
            {fmt0(pending!)} fiets-, wandel- en hardlooptochten (bijv. uit Google Tijdlijn) hebben geen hoogtemeters. De app kan ze schatten met een
            openbare hoogtekaart: langs de route om de ±60 m de hoogte opzoeken en optellen hoeveel je klimt. Dat telt dan ook mee voor
            Bergop, Everest en je records (gemarkeerd als geschat). Autoritten en treinreizen tellen niet mee.
          </p>
          <p className="small muted">
            🔒 Hiervoor laadt de app de hoogtekaart van de gebieden waar je fietste of liep (van Mapzen/Amazon, net zoals een kaart zijn tegels laadt).
            Je ritten zelf worden niet verstuurd.
          </p>
          <label className="small"><input type="checkbox" checked={consent} onChange={(e) => { setElevationConsent(e.target.checked); setConsent(e.target.checked) }} /> Dat is goed</label>
          <div><button disabled={!consent} onClick={() => startElevation(onBatch)}>Hoogtemeters berekenen</button></div>
        </>
      )}
    </section>
  )
}

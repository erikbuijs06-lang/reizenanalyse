import { useState } from 'react'
import type { Trip } from '../types'
import { db } from '../db'
import { usePeaks } from '../achievements/useAchievementData'
import { PEAKS_CONSENT_KEY, fetchPeakTiles } from '../knowledge/peaks'
import { MODES } from '../modes'
import type { Mode } from '../types'
import { date, fmt0 } from '../lib/format'

/** Beklommen toppen, zoals in Komoot: per top de hoogte, wanneer je er voor het eerst was en hoe vaak. */
export function PeaksCard({ allTrips, dataVersion, onShow }: { allTrips: Trip[]; dataVersion: number; onShow: () => void }) {
  const [refresh, setRefresh] = useState(0)
  const { data, loading, error } = usePeaks(allTrips, dataVersion, true, refresh)
  const [consent, setConsent] = useState(() => localStorage.getItem(PEAKS_CONSENT_KEY) === '1')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const fetchAll = async () => {
    if (!data) return
    setErr(null)
    const todo = [...data.missingTiles]
    try {
      for (let i = 0; i < todo.length; i += 20) {
        setBusy(`${fmt0(Math.min(i + 20, todo.length))} van ${fmt0(todo.length)} gebieden`)
        await db.peakTiles.bulkPut(await fetchPeakTiles(todo.slice(i, i + 20)))
        if (i + 20 < todo.length) await new Promise((r) => setTimeout(r, 1500))
      }
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setBusy(null)
    setRefresh((n) => n + 1)
  }
  if (error) return <section className="card"><h2>⛰️ Beklommen toppen</h2><p className="status error">{error}</p></section>
  if (loading || !data) return <section className="card"><h2>⛰️ Beklommen toppen</h2><p className="muted small"><span className="spinner" aria-hidden />Toppen zoeken in je tochten…</p></section>
  if (!data.tiles) return null
  const s = data.summits
  const highest = s[0]
  const shown = all ? s : s.slice(0, 12)
  return (
    <section className="card peaks-card">
      <div className="card-head"><h2>⛰️ Beklommen toppen</h2>{s.length > 0 && <button className="link small" onClick={onShow}>🗺️ Op de kaart</button>}</div>
      {s.length > 0 && (
        <div className="tiles">
          <div className="card tile"><div className="muted small">Toppen</div><div className="tile-value">{fmt0(s.length)}</div><div className="muted small">{fmt0(s.reduce((a, x) => a + x.count, 0))} keer bovenop</div></div>
          {highest?.ele !== undefined && <div className="card tile"><div className="muted small">Hoogste</div><div className="tile-value">{fmt0(highest.ele)} m</div><div className="muted small">{highest.name}</div></div>}
          <div className="card tile"><div className="muted small">Boven de 1000 m</div><div className="tile-value">{fmt0(s.filter((x) => (x.ele ?? 0) >= 1000).length)}</div></div>
        </div>
      )}
      {s.length > 0 && (
        <ol className="peak-list">
          {shown.map((p) => (
            <li key={p.id}>
              <span className="peak-icon">▲</span>
              <span><strong>{p.name}</strong><br /><span className="muted small">voor het eerst op {date(p.first)}{p.count > 1 ? ` · ${p.count}× bovenop` : ''} · {p.modes.map((m) => MODES[m as Mode]?.emoji).join(' ')}</span></span>
              <span className="peak-ele">{p.ele !== undefined ? `${fmt0(p.ele)} m` : ''}</span>
            </li>
          ))}
        </ol>
      )}
      {s.length > 12 && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Minder tonen' : `Alle ${s.length} toppen`}</button>}
      {data.missingTiles.length > 0 && (
        <div className="peaks-fetch">
          <p className="small">
            {s.length ? 'Nog niet overal gezocht: ' : ''}Je wandelde, rende of fietste in {fmt0(data.tiles)} gebieden van ±25 km. Voor {fmt0(data.missingTiles.length)} daarvan
            haalt de app de bergtoppen (met naam en hoogte) op bij OpenStreetMap. Alleen die gebieden gaan mee, niet je routes; het vergelijken met
            je tochten gebeurt in je eigen browser.
          </p>
          <label className="small"><input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); localStorage.setItem(PEAKS_CONSENT_KEY, e.target.checked ? '1' : '0') }} /> Ik vind het goed dat de app toppen opvraagt bij OpenStreetMap</label>
          <button disabled={!consent || !!busy} onClick={fetchAll}>{busy ? `Toppen ophalen… ${busy}` : '⛰️ Toppen zoeken'}</button>
          {err && <p className="status error">{err}</p>}
        </div>
      )}
      {!s.length && !data.missingTiles.length && <p className="muted small">Nog geen toppen gevonden op je tochten. Een top telt als je tocht er binnen ±60 m langs kwam.</p>}
    </section>
  )
}

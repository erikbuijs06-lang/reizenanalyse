import { useEffect, useMemo, useState } from 'react'
import { db } from '../db'
import type { MapsItem, Trip, Wish } from '../types'
import { useAchievementData } from '../achievements/useAchievementData'
import { geocode } from '../lib/geocode'
import { indexPoints, suggestions, visitedAt } from '../lib/wishlist'
import { date } from '../lib/format'

const CONSENT = 'mijn-reizen:verlanglijst-zoeken'

/** Verlanglijst: plekken en toppen die je nog wilt bezoeken; de app ziet vanzelf wanneer je er was. */
export function WishlistCard({ allTrips, dataVersion, onShow }: { allTrips: Trip[]; dataVersion: number; onShow: () => void }) {
  const { data } = useAchievementData(allTrips, dataVersion)
  const [wishes, setWishes] = useState<Wish[]>([])
  const [maps, setMaps] = useState<MapsItem[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [consent, setConsent] = useState(() => localStorage.getItem(CONSENT) === '1')
  const [version, setVersion] = useState(0)
  useEffect(() => { db.wishes.orderBy('addedAt').reverse().toArray().then(setWishes); db.maps.toArray().then(setMaps) }, [dataVersion, version])
  const points = data?.points
  const index = useMemo(() => (points ? indexPoints(points) : undefined), [points])
  const status = (w: Wish) => (points && index ? visitedAt(w, points, index) : undefined)
  const ideas = useMemo(() => (points ? suggestions(maps, points, wishes) : []), [maps, points, wishes])
  const add = async (name: string, at?: [number, number]) => {
    setErr(null)
    let pos = at
    if (!pos) {
      setBusy(true)
      pos = await geocode(name).catch(() => undefined)
      setBusy(false)
      if (!pos) { setErr(`"${name}" niet gevonden. Probeer bijv. "Matterhorn" of "Lofoten, Noorwegen".`); return }
    }
    await db.wishes.put({ id: `wish:${Date.now()}`, name, lng: pos[0], lat: pos[1], addedAt: Date.now() })
    setText('')
    setVersion((v) => v + 1)
  }
  const open = wishes.filter((w) => !status(w)), done = wishes.filter((w) => status(w))
  return (
    <section className="card wish-card">
      <div className="card-head"><h2>⭐ Verlanglijst</h2>{wishes.length > 0 && <button className="link small" onClick={onShow}>🗺️ Op de kaart</button>}</div>
      <form className="wish-add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add(text.trim()) }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Plek of top toevoegen, bijv. Lofoten of Matterhorn" aria-label="Plek toevoegen" />
        <button disabled={!consent || busy || !text.trim()}>{busy ? 'Zoeken…' : 'Toevoegen'}</button>
      </form>
      {!consent && <label className="small"><input type="checkbox" onChange={(e) => { setConsent(e.target.checked); localStorage.setItem(CONSENT, e.target.checked ? '1' : '0') }} /> De app mag de plek opzoeken bij OpenStreetMap (alleen de naam die je typt gaat mee)</label>}
      {err && <p className="status error">{err}</p>}
      {open.length > 0 && (
        <ul className="wish-list">
          {open.map((w) => (
            <li key={w.id}><span>☆ <strong>{w.name}</strong> <span className="muted small">· sinds {date(w.addedAt)}</span></span>
              <button className="link small" onClick={async () => { await db.wishes.delete(w.id); setVersion((v) => v + 1) }} aria-label="Verwijderen">✕</button></li>
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <>
          <div className="small muted">Al geweest</div>
          <ul className="wish-list done">
            {done.map((w) => <li key={w.id}><span>✓ <strong>{w.name}</strong> <span className="muted small">· geweest op {date(status(w)!)}</span></span>
              <button className="link small" onClick={async () => { await db.wishes.delete(w.id); setVersion((v) => v + 1) }} aria-label="Verwijderen">✕</button></li>)}
          </ul>
        </>
      )}
      {ideas.length > 0 && (
        <details className="wish-ideas">
          <summary className="small">💡 Ooit opgezocht in Google Maps, nog nooit geweest ({ideas.length})</summary>
          <div className="wish-chips">{ideas.map((s) => <button key={s.name} className="chip" onClick={() => add(s.name, [s.lng, s.lat])} title={`${s.count}× opgezocht`}>+ {s.name}</button>)}</div>
        </details>
      )}
      {!wishes.length && !ideas.length && <p className="muted small">Zet hier plekken en toppen die je nog wilt zien. Zodra je er bent geweest, vinkt de app ze vanzelf af.</p>}
    </section>
  )
}

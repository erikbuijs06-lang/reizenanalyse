import { useEffect, useRef, useState } from 'react'
import type { StoryMoment } from '../map/story'
import type { Photo } from '../types'
import { largeUrl } from '../lib/thumbs'

/** Hoe lang één foto in beeld blijft: lang genoeg om de tekst ernaast te lezen. */
function photoMs(m: StoryMoment) {
  const read = (m.text?.length ?? 0) * 55
  return Math.max(4500, Math.min(14000, read / Math.max(1, m.photos.length)))
}
const textMs = (m: StoryMoment) => Math.min(30000, Math.max(6000, (m.text?.length ?? 0) * 55))

function useLarge(photo?: Photo) {
  const [src, setSrc] = useState<{ id: string; url?: string }>()
  useEffect(() => {
    if (!photo) return
    let ok = true
    largeUrl(photo.id).then((url) => { if (ok) setSrc({ id: photo.id, url }) })
    return () => { ok = false }
  }, [photo])
  return photo && src?.id === photo.id ? src.url : undefined
}

/**
 * Een moment uit je reis op volledig scherm: de foto zo groot mogelijk (nooit afgesneden), je tekst ernaast of
 * eronder, en altijd zichtbare knoppen. Tik links/rechts op de foto (of ← →) voor de vorige/volgende foto,
 * spatie pauzeert, Esc stopt.
 */
export function StoryCard({ m, km, onNext, onStop }: { m: StoryMoment; km?: string; onNext: () => void; onStop: () => void }) {
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const n = m.photos.length
  const per = n ? photoMs(m) : textMs(m)
  const photo = n ? m.photos[Math.min(i, n - 1)] : undefined
  const src = useLarge(photo)
  const nextRef = useRef(onNext)
  useEffect(() => { nextRef.current = onNext })

  const go = (to: number) => {
    if (to >= Math.max(1, n)) { nextRef.current(); return }
    setI(Math.max(0, to)); setElapsed(0)
  }
  const goRef = useRef(go)
  useEffect(() => { goRef.current = go })

  // Klok: per foto (of voor de tekst) aftellen, daarna vanzelf verder
  useEffect(() => {
    if (paused) return
    const t = setInterval(() => setElapsed((e) => e + 100), 100)
    return () => clearInterval(t)
  }, [paused])
  useEffect(() => { if (elapsed >= per) goRef.current(i + 1) }, [elapsed, per, i])

  // De volgende foto alvast laden
  useEffect(() => { if (i + 1 < n) largeUrl(m.photos[i + 1].id).then((u) => { if (u) new Image().src = u }) }, [i, n, m])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goRef.current(i + 1)
      else if (e.key === 'ArrowLeft') goRef.current(i - 1)
      else if (e.key === ' ') { e.preventDefault(); setPaused((p) => !p) }
      else if (e.key === 'Escape') onStop()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [i, onStop])

  const when = new Date(m.t).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const segs = Math.max(1, n)
  const controls = (
    <div className="moment-controls">
      <button onClick={() => go(i - 1)} disabled={i === 0} aria-label="Vorige foto">◀</button>
      <button onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Verder' : 'Pauze'}>{paused ? '▶' : '❚❚'}</button>
      <button className="primary" onClick={() => nextRef.current()}>Verder met de reis ▶▶</button>
    </div>
  )
  const progress = (
    <div className="moment-segs" aria-hidden>
      {Array.from({ length: Math.min(segs, 30) }, (_, k) => (
        <span key={k}><span style={{ width: k < i ? '100%' : k === i ? `${Math.min(100, (elapsed / per) * 100)}%` : '0%' }} /></span>
      ))}
    </div>
  )

  if (!photo) {
    return (
      <div className="moment-note" key={m.key}>
        {progress}
        <div className="moment-title">📍 {m.title}</div>
        <div className="moment-when">{when}{km && <> · {km}</>}</div>
        {m.text && <p className="moment-text">{m.text}</p>}
        {controls}
      </div>
    )
  }
  return (
    <div className="moment-full" key={m.key}>
      {src && <div className="moment-bg" style={{ backgroundImage: `url(${src})` }} />}
      <div className="moment-top">
        {progress}
        <div className="moment-head">
          <div>
            <div className="moment-title">📍 {m.title}</div>
            <div className="moment-when">{when}{km && <> · {km}</>}</div>
          </div>
          <button className="moment-close" onClick={onStop} aria-label="Stoppen">✕</button>
        </div>
      </div>
      <div className="moment-photo">
        {src ? <img key={photo.id} src={src} alt={photo.name} style={{ animationDuration: `${per + 1500}ms` }} /> : <div className="moment-loading" />}
        <button className="moment-tap left" onClick={() => go(i - 1)} aria-label="Vorige foto" />
        <button className="moment-tap right" onClick={() => go(i + 1)} aria-label="Volgende foto" />
        {paused && <div className="moment-paused">❚❚ Gepauzeerd</div>}
        {n > 1 && <div className="moment-count">{i + 1} / {n}</div>}
      </div>
      <div className="moment-side">
        {m.text && <p className="moment-text">{m.text}</p>}
        {controls}
      </div>
    </div>
  )
}

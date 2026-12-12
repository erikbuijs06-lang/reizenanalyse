import { useEffect, useState } from 'react'
import type { StoryMoment } from '../map/story'
import type { Photo } from '../types'
import { thumbUrl } from '../lib/thumbs'

function Slide({ photo }: { photo: Photo }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => { let ok = true; thumbUrl(photo.id).then((u) => { if (ok) setSrc(u) }); return () => { ok = false } }, [photo.id])
  return src ? <img src={src} alt={photo.name} /> : <div className="story-noimg">📷</div>
}

/**
 * Grote kaart tijdens het herbeleven: foto's als diavoorstelling en je volledige tekst, goed leesbaar.
 * `progress` (0-1) loopt af tot het verhaal verder gaat.
 */
export function StoryCard({ m, progress, paused, onPause, onNext }: { m: StoryMoment; progress: number; paused: boolean; onPause: () => void; onNext: () => void }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (m.photos.length < 2 || paused) return
    const t = setInterval(() => setI((n) => (n + 1) % m.photos.length), 2800)
    return () => clearInterval(t)
  }, [m, paused])
  const photo = m.photos.length ? m.photos[i % m.photos.length] : undefined
  return (
    <div className={`story-card ${photo ? '' : 'text-only'}`} key={m.key}>
      {photo && (
        <div className="story-slide">
          <Slide key={photo.id} photo={photo} />
          {m.photos.length > 1 && (
            <div className="story-dots">{m.photos.slice(0, 20).map((p, n) => <button key={p.id} className={n === i % m.photos.length ? 'on' : ''} onClick={() => setI(n)} aria-label={`Foto ${n + 1}`} />)}</div>
          )}
        </div>
      )}
      <div className="story-content">
        <div className="story-title">📍 {m.title}</div>
        <div className="story-when">{new Date(m.t).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        {m.text && <p className="story-text">{m.text}</p>}
        <div className="story-controls">
          <div className="story-timer"><span style={{ width: `${progress * 100}%` }} /></div>
          <button onClick={onPause}>{paused ? '▶ Verder' : '⏸ Pauze'}</button>
          <button className="primary" onClick={onNext}>Volgende ▶</button>
        </div>
      </div>
    </div>
  )
}

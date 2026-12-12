import { useEffect, useMemo, useState } from 'react'
import type { JournalStep, Photo } from '../types'
import type { ReplayLeg } from '../map/replay'
import { thumbUrl } from '../lib/thumbs'

const DAY = 86400000
const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }

function Img({ photo }: { photo: Photo }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => { thumbUrl(photo.id).then(setSrc) }, [photo.id])
  return src ? <img src={src} alt={photo.name} /> : <div className="relive-noimg">📷</div>
}

/**
 * Tijdens het herbeleven van een reis: een kaartje met de dag en plek, de foto's van dat moment (wisselend)
 * en wat je in Polarsteps schreef.
 */
export function ReliveOverlay({ relive, legIndex, photos, steps }: { relive: { from: number; label: string; legs: ReplayLeg[] }; legIndex: number; photos: Photo[]; steps: JournalStep[] }) {
  const leg = relive.legs[Math.min(legIndex, relive.legs.length - 1)]
  const day = dayStart(leg.start)
  const dayNr = Math.round((day - dayStart(relive.from)) / DAY) + 1
  const next = relive.legs[legIndex + 1]?.start ?? leg.start + 6 * 3600000
  // Foto's van dit stuk; anders van de hele dag
  const now = useMemo(() => {
    const during = photos.filter((p) => p.takenAt >= leg.start - 1800000 && p.takenAt < next)
    return during.length ? during : photos.filter((p) => p.takenAt >= day && p.takenAt < day + DAY)
  }, [photos, leg.start, next, day])
  const step = useMemo(() => {
    const today = steps.filter((s) => s.start >= day && s.start < day + DAY)
    return today.filter((s) => s.start <= next).pop() ?? today[0]
  }, [steps, day, next])
  const [i, setI] = useState(0)
  useEffect(() => {
    if (now.length < 2) return
    const t = setInterval(() => setI((n) => (n + 1) % now.length), 2600)
    return () => clearInterval(t)
  }, [now])
  const place = step?.name || step?.place || leg.label.replace(/^\S+\s/, '')
  return (
    <>
      <div className="relive-day" key={day}>
        <div className="relive-daynr">Dag {dayNr}</div>
        <div className="relive-date">{new Date(day).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        {place && <div className="relive-place">{place}</div>}
      </div>
      {now.length > 0 && (
        <div className="relive-photo" key={now[i % now.length].id}>
          <Img photo={now[i % now.length]} />
          {now.length > 1 && <span className="relive-count">{(i % now.length) + 1}/{now.length}</span>}
        </div>
      )}
      {step?.description && (
        <div className="relive-note" key={step.id}>
          <strong>📍 {step.name || step.place}</strong>
          <p>{step.description.length > 260 ? `${step.description.slice(0, 260)}…` : step.description}</p>
        </div>
      )}
    </>
  )
}

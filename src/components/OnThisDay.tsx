import { useEffect, useMemo, useRef, useState } from 'react'
import { db } from '../db'
import type { Photo, Trip } from '../types'
import { MODES } from '../modes'
import { fillThumbs } from '../lib/thumbs'
import { km } from '../lib/format'

/** Zelfde dag en maand als `today`, maar in een eerder jaar. */
const sameDayEarlierYear = (ms: number, today: Date) => {
  const d = new Date(ms)
  return d.getDate() === today.getDate() && d.getMonth() === today.getMonth() && d.getFullYear() < today.getFullYear()
}

/** Wat deed je op deze datum in eerdere jaren? Foto's en verplaatsingen. */
export function OnThisDay({ trips, dataVersion }: { trips: Trip[]; dataVersion: number }) {
  const [photos, setPhotos] = useState<Photo[]>([])
  const ref = useRef<HTMLDivElement>(null)
  const [today] = useState(() => new Date())

  useEffect(() => { db.photos.filter((p) => sameDayEarlierYear(p.takenAt, today)).toArray().then(setPhotos) }, [dataVersion, today])

  const years = useMemo(() => {
    const m = new Map<number, { trips: Trip[]; photos: Photo[] }>()
    const get = (y: number) => m.get(y) ?? m.set(y, { trips: [], photos: [] }).get(y)!
    for (const t of trips) if (sameDayEarlierYear(t.start, today) && t.distanceM > 500) get(new Date(t.start).getFullYear()).trips.push(t)
    for (const p of photos) get(new Date(p.takenAt).getFullYear()).photos.push(p)
    return [...m].sort((a, b) => b[0] - a[0])
  }, [trips, photos, today])

  useEffect(() => { if (ref.current) fillThumbs(ref.current) }, [years])
  if (!years.length) return null

  return (
    <section className="card" ref={ref}>
      <div className="card-head"><h2>📅 Op deze dag <span className="muted small">{today.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}</span></h2></div>
      <div className="otd">
        {years.map(([y, v]) => {
          const ago = today.getFullYear() - y
          const byMode = new Map<Trip['mode'], number>()
          for (const t of v.trips) byMode.set(t.mode, (byMode.get(t.mode) ?? 0) + t.distanceM / 1000)
          return (
            <div key={y} className="otd-year">
              <strong>{ago === 1 ? '1 jaar' : `${ago} jaar`} geleden</strong> <span className="muted small">({y})</span>
              {byMode.size > 0 && (
                <div className="small">{[...byMode].map(([m, d]) => `${MODES[m].emoji} ${km(d)}`).join(' · ')}</div>
              )}
              {v.photos.length > 0 && (
                <div className="thumb-row">
                  {v.photos.sort((a, b) => a.takenAt - b.takenAt).slice(0, 8).map((p) => (
                    <a key={p.id} href={p.url} target="_blank" rel="noreferrer" title={p.name} className="thumb">
                      <img data-thumb={p.id} alt={p.name} loading="lazy" />
                    </a>
                  ))}
                  {v.photos.length > 8 && <span className="muted small">+{v.photos.length - 8}</span>}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

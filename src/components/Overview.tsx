import { useEffect, useMemo, useState } from 'react'
import type { JournalStep, Photo, Trip, Visit } from '../types'
import { db } from '../db'
import { useAchievementData } from '../achievements/useAchievementData'
import { computeAchievements } from '../achievements/compute'
import { tiers } from '../achievements/tiers'
import { detectJourneys, guessHome, withPolarsteps } from '../journeys'
import { yearReview } from '../wrapped'
import { Cover } from './JourneysView'
import { placeName } from '../lib/placeName'
import { Medal } from './Medal'
import { OnThisDay } from './OnThisDay'
import { date, fmt0, km } from '../lib/format'

type Go = 'map' | 'journeys' | 'knowledge' | 'achievements' | 'stats'

/** Startpagina: je laatste reis groot, dit jaar in een oogopslag, op deze dag, recente medailles en wat je kunt ontdekken. */
export default function Overview({ allTrips, dataVersion, onOpenJourney, onRelive, onWrapped, onGo }: {
  allTrips: Trip[]; dataVersion: number
  onOpenJourney: (id: string) => void
  onRelive: (r: { from: number; to: number; label: string }) => void
  onWrapped: (year: number) => void
  onGo: (to: Go) => void
}) {
  const { data } = useAchievementData(allTrips, dataVersion)
  const [visits, setVisits] = useState<Visit[]>([])
  const [photos, setPhotos] = useState<Photo[]>([])
  const [steps, setSteps] = useState<JournalStep[]>([])
  useEffect(() => {
    db.visits.toArray().then((v) => setVisits(v as Visit[]))
    db.photos.orderBy('takenAt').toArray().then(setPhotos)
    db.steps.orderBy('start').toArray().then(setSteps).catch(() => {})
  }, [dataVersion])
  const home = useMemo(() => data ? data.extremes.home ?? guessHome(allTrips, data.points) : undefined, [data, allTrips])
  const journeys = useMemo(() => withPolarsteps(detectJourneys(allTrips, visits, home, photos, data?.points), steps, allTrips, photos, home), [allTrips, visits, home, photos, data, steps])
  const latest = useMemo(() => [...journeys].sort((a, b) => b.from - a.from)[0], [journeys])
  const year = useMemo(() => Math.max(...allTrips.map((t) => new Date(t.start).getFullYear()), new Date(latest?.from ?? 0).getFullYear()), [allTrips, latest])
  const achievements = useMemo(() => (data ? computeAchievements({ trips: allTrips, regions: data.regions, tiles: data.tiles }) : []), [allTrips, data])
  const review = useMemo(() => yearReview(allTrips, year, { regions: data?.regions, achievements, journeys }), [allTrips, year, data, achievements, journeys])
  const tierOf = useMemo(() => tiers(achievements), [achievements])
  const recent = achievements.filter((a) => a.achieved && a.achievedAt).sort((a, b) => b.achievedAt! - a.achievedAt!).slice(0, 4)
  const latestTitle = latest ? latest.name ?? (data ? placeName(latest.farthest, data.regionsData) : `Reis van ${date(latest.from)}`) : ''
  const latestPics = latest ? photos.filter((p) => p.takenAt >= latest.from && p.takenAt <= latest.to) : []
  return (
    <div className="overview">
      {latest && (
        <section className="card ov-hero">
          <div className="ov-kicker">Je laatste reis</div>
          <Cover photos={latestPics} title={latestTitle} sub={`${date(latest.from)} – ${date(latest.to)} · ${latest.days.length} dagen${latest.km ? ` · ${km(latest.km)}` : ''}`} />
          <div className="ov-actions">
            <button className="relive-btn" onClick={() => onRelive({ from: latest.from, to: latest.to, label: latestTitle })}>▶ Herbeleef deze reis</button>
            <button className="ov-secondary" onClick={() => onOpenJourney(latest.id)}>📖 Lees het verhaal</button>
          </div>
          {journeys.length > 1 && <button className="link small" onClick={() => onGo('journeys')}>Alle {journeys.length} reizen →</button>}
        </section>
      )}

      <section className="card">
        <div className="card-head"><h2>{year} tot nu toe</h2><button className="link small" onClick={() => onWrapped(year)}>🎁 Jouw jaar in beeld</button></div>
        <div className="ov-stats">
          <div><span className="ov-num">{km(review.km)}</span><span className="muted small">afgelegd</span></div>
          <div><span className="ov-num">{fmt0(review.activeDays)}</span><span className="muted small">dagen onderweg</span></div>
          <div><span className="ov-num">{fmt0(review.journeys.length)}</span><span className="muted small">{review.journeys.length === 1 ? 'reis' : 'reizen'}</span></div>
          <div><span className="ov-num">{fmt0(review.newCountries.length + review.newGemeenten.length)}</span><span className="muted small">nieuwe gebieden</span></div>
        </div>
      </section>

      <OnThisDay trips={allTrips} dataVersion={dataVersion} />

      {recent.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>Laatst behaald</h2><button className="link small" onClick={() => onGo('achievements')}>Alle prestaties →</button></div>
          <div className="ov-medals">
            {recent.map((a) => (
              <div key={a.id} className="ov-medal"><Medal icon={a.icon} tier={tierOf.get(a.id) ?? 'silver'} size={52} /><strong className="small">{a.title}</strong><span className="muted small">{date(a.achievedAt!)}</span></div>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <h2>Ontdekken</h2>
        <div className="ov-explore">
          <button onClick={() => onGo('map')}><span>🗺️</span><strong>Je kaart</strong><span className="muted small">Alle routes, foto's en lagen</span></button>
          <button onClick={() => onGo('knowledge')}><span>⛰️</span><strong>Toppen en verlanglijst</strong><span className="muted small">Wat je beklom en nog wilt zien</span></button>
          <button onClick={() => onGo('knowledge')}><span>🎓</span><strong>Hoe goed ken je…</strong><span className="muted small">Kennisscore, wegen en straten</span></button>
          <button onClick={() => onGo('stats')}><span>📊</span><strong>Statistiek</strong><span className="muted small">Grafieken, records, OV</span></button>
        </div>
      </section>
    </div>
  )
}

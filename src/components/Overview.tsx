import { useEffect, useMemo, useState } from 'react'
import type { JournalStep, Photo, Trip, Visit } from '../types'
import { db } from '../db'
import { useAchievementData } from '../achievements/useAchievementData'
import { computeAchievements } from '../achievements/compute'
import { tiers } from '../achievements/tiers'
import { detectJourneys, guessHome, withPolarsteps, type Journey } from '../journeys'
import { yearReview } from '../wrapped'
import { placeName } from '../lib/placeName'
import { largeUrl, thumbUrl } from '../lib/thumbs'
import { Medal } from './Medal'
import { OnThisDay } from './OnThisDay'
import { Icon, type IconName } from './Icon'
import { date, fmt0, km } from '../lib/format'

type Go = 'map' | 'journeys' | 'knowledge' | 'achievements' | 'stats'

const range = (a: number, b: number) => {
  const A = new Date(a), B = new Date(b)
  const sameMonth = A.getMonth() === B.getMonth() && A.getFullYear() === B.getFullYear()
  const f = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('nl-NL', o)
  return sameMonth ? `${A.getDate()}–${f(B, { day: 'numeric', month: 'long', year: 'numeric' })}` : `${f(A, { day: 'numeric', month: 'short' })} – ${f(B, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

/** Verspreid over de reis een paar foto's kiezen. */
function spread(photos: Photo[], n: number) {
  const pick = photos.filter((p) => !p.video && p.hasThumb)
  if (pick.length <= n) return pick
  if (n === 1) return [pick[Math.floor(pick.length / 2)]]
  return Array.from({ length: n }, (_, i) => pick[Math.floor((i * (pick.length - 1)) / (n - 1))])
}

/** Grote omslag met je eigen foto's die langzaam in elkaar overvloeien. */
function HeroPhotos({ photos }: { photos: Photo[] }) {
  const [urls, setUrls] = useState<string[]>([])
  const [i, setI] = useState(0)
  useEffect(() => {
    let ok = true
    Promise.all(photos.map((p) => largeUrl(p.id))).then((u) => { if (ok) setUrls(u.filter(Boolean) as string[]) })
    return () => { ok = false }
  }, [photos])
  useEffect(() => {
    if (urls.length < 2) return
    const t = setInterval(() => setI((n) => (n + 1) % urls.length), 6000)
    return () => clearInterval(t)
  }, [urls])
  return <>{urls.map((u, n) => <div key={u} className={`hero-photo ${n === i ? 'on' : ''}`} style={{ backgroundImage: `url(${u})` }} />)}</>
}

function CardPhoto({ photo }: { photo?: Photo }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => { if (photo) thumbUrl(photo.id).then(setSrc) }, [photo])
  return <div className={`trip-card-photo ${src ? '' : 'empty'}`} style={src ? { backgroundImage: `url(${src})` } : undefined} />
}

/** Startpagina: je laatste reis groot, je reizen om doorheen te bladeren, dit jaar, op deze dag en je medailles. */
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
  const journeys = useMemo(() => withPolarsteps(detectJourneys(allTrips, visits, home, photos, data?.points), steps, allTrips, photos, home)
    .sort((a, b) => b.from - a.from), [allTrips, visits, home, photos, data, steps])
  const titleOf = (j: Journey) => j.name ?? (data ? placeName(j.farthest, data.regionsData) : `Reis van ${date(j.from)}`)
  const photosOf = (j: Journey) => photos.filter((p) => p.takenAt >= j.from && p.takenAt <= j.to)
  const latest = journeys[0]
  const heroPhotos = useMemo(() => (latest ? spread(photos.filter((p) => p.takenAt >= latest.from && p.takenAt <= latest.to), 5) : []), [latest, photos])
  const year = useMemo(() => Math.max(0, ...allTrips.map((t) => new Date(t.start).getFullYear()), ...journeys.slice(0, 1).map((j) => new Date(j.from).getFullYear())), [allTrips, journeys])
  const achievements = useMemo(() => (data ? computeAchievements({ trips: allTrips, regions: data.regions, tiles: data.tiles }) : []), [allTrips, data])
  const review = useMemo(() => yearReview(allTrips, year, { regions: data?.regions, achievements, journeys }), [allTrips, year, data, achievements, journeys])
  const tierOf = useMemo(() => tiers(achievements), [achievements])
  const recent = achievements.filter((a) => a.achieved && a.achievedAt).sort((a, b) => b.achievedAt! - a.achievedAt!).slice(0, 6)

  const explore: { icon: IconName; title: string; sub: string; to: Go }[] = [
    { icon: 'map', title: 'Je kaart', sub: "Alle routes, foto's en plekken", to: 'map' },
    { icon: 'mountain', title: 'Toppen en verlanglijst', sub: 'Wat je beklom en nog wilt zien', to: 'knowledge' },
    { icon: 'compass', title: 'Hoe goed ken je…', sub: 'Je buurt, regio en land', to: 'knowledge' },
    { icon: 'chart', title: 'Statistiek', sub: 'Grafieken, records en OV', to: 'stats' },
  ]

  return (
    <div className="overview">
      {latest ? (
        <section className={`cover-hero ${heroPhotos.length ? '' : 'no-photo'}`}>
          <HeroPhotos photos={heroPhotos} />
          <div className="hero-shade" />
          <div className="hero-body">
            <div className="hero-kicker">Je laatste reis</div>
            <h2 className="hero-title">{titleOf(latest)}</h2>
            <div className="hero-meta">{range(latest.from, latest.to)} · {latest.days.length} dagen{latest.km >= 1 ? ` · ${km(latest.km)}` : ''}</div>
            <div className="hero-actions">
              <button className="btn-light" onClick={() => onRelive({ from: latest.from, to: latest.to, label: titleOf(latest) })}><Icon name="play" size={18} /> Herbeleef</button>
              <button className="btn-glass" onClick={() => onOpenJourney(latest.id)}><Icon name="book" size={18} /> Lees het verhaal</button>
            </div>
          </div>
        </section>
      ) : null}

      {journeys.length > 1 && (
        <section className="ov-section">
          <div className="ov-head"><h2>Je reizen</h2><button className="link-arrow" onClick={() => onGo('journeys')}>Alle {journeys.length} <Icon name="arrow" size={16} /></button></div>
          <div className="trip-rail">
            {journeys.slice(1, 13).map((j) => {
              const pics = spread(photosOf(j), 1)
              return (
                <button key={j.id} className="trip-card" onClick={() => onOpenJourney(j.id)}>
                  <CardPhoto photo={pics[0]} />
                  <div className="trip-card-text">
                    <strong>{titleOf(j)}</strong>
                    <span>{range(j.from, j.to)}</span>
                    <span>{j.days.length} dagen{j.km >= 1 ? ` · ${km(j.km)}` : ''}</span>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}

      <section className="ov-section">
        <div className="ov-head"><h2>{year} in cijfers</h2><button className="link-arrow" onClick={() => onWrapped(year)}><Icon name="gift" size={16} /> Jouw jaar in beeld</button></div>
        <div className="ov-stats">
          <div><span className="ov-num">{fmt0(review.km)}</span><span className="ov-unit">kilometer</span></div>
          <div><span className="ov-num">{fmt0(review.activeDays)}</span><span className="ov-unit">dagen onderweg</span></div>
          <div><span className="ov-num">{fmt0(review.journeys.length)}</span><span className="ov-unit">{review.journeys.length === 1 ? 'reis' : 'reizen'}</span></div>
          <div><span className="ov-num">{fmt0(review.newCountries.length + review.newGemeenten.length)}</span><span className="ov-unit">nieuwe gebieden</span></div>
        </div>
      </section>

      <OnThisDay trips={allTrips} dataVersion={dataVersion} />

      {recent.length > 0 && (
        <section className="ov-section">
          <div className="ov-head"><h2>Laatst behaald</h2><button className="link-arrow" onClick={() => onGo('achievements')}>Alle prestaties <Icon name="arrow" size={16} /></button></div>
          <div className="ov-medals">
            {recent.map((a) => (
              <div key={a.id} className="ov-medal"><Medal icon={a.icon} tier={tierOf.get(a.id) ?? 'silver'} size={56} /><strong>{a.title}</strong><span>{date(a.achievedAt!)}</span></div>
            ))}
          </div>
        </section>
      )}

      <section className="ov-section">
        <div className="ov-head"><h2>Ontdekken</h2></div>
        <div className="ov-explore">
          {explore.map((e) => (
            <button key={e.title} onClick={() => onGo(e.to)}>
              <span className="ov-explore-icon"><Icon name={e.icon} size={22} /></span>
              <strong>{e.title}</strong><span>{e.sub}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import type { JourneyEdit, JournalStep, Photo, Trip, Visit } from '../types'
import { db } from '../db'
import { useAchievementData } from '../achievements/useAchievementData'
import { computeAchievements } from '../achievements/compute'
import { tiers } from '../achievements/tiers'
import { applyJourneyEdits, detectJourneys, guessHome, withPolarsteps, type Journey } from '../journeys'
import { yearReview } from '../wrapped'
import { journeyTitle, placeName } from '../lib/placeName'
import { largeUrl, thumbUrl } from '../lib/thumbs'
import { Medal } from './Medal'
import { OnThisDay } from './OnThisDay'
import { Icon, type IconName } from './Icon'
import { RouteSketch } from './RouteSketch'
import { date, fmt0, fmt1, km } from '../lib/format'
import { change, findInsights, sameTimeLastYear, type Insight } from '../lib/insights'

const INSIGHT_ICON: Record<Insight['kind'], IconName> = { 'trend-up': 'trend-up', 'trend-down': 'trend-down', routine: 'repeat', peak: 'chart', shift: 'swap' }

/** Klein verschil met vorig jaar onder een getal. */
function Delta({ now, before }: { now: number; before?: number }) {
  const c = before === undefined ? undefined : change(now, before)
  if (c === undefined) return null
  return <span className={`ov-delta ${c > 0 ? 'up' : c < 0 ? 'down' : ''}`}>{c > 0 ? '▲' : c < 0 ? '▼' : '='} {Math.abs(c)}% <span>t.o.v. vorig jaar</span></span>
}

type Go = 'map' | 'journeys' | 'knowledge' | 'achievements' | 'stats' | 'game' | 'plates'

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

function CardPhoto({ photo }: { photo: Photo }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => { thumbUrl(photo.id).then(setSrc) }, [photo])
  return <div className="trip-card-photo" style={src ? { backgroundImage: `url(${src})` } : undefined} />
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
  const [jEdits, setJEdits] = useState<JourneyEdit[]>([])
  useEffect(() => { db.journeyEdits.toArray().then(setJEdits).catch(() => {}) }, [dataVersion])
  const journeys = useMemo(() => applyJourneyEdits(withPolarsteps(detectJourneys(allTrips, visits, home, photos, data?.points), steps, allTrips, photos, home), jEdits, allTrips, photos, home)
    .sort((a, b) => b.from - a.from), [allTrips, visits, home, photos, data, steps, jEdits])
  const titleOf = (j: Journey) => j.name ?? (data ? journeyTitle(j, data.regionsData) : `Reis van ${date(j.from)}`)
  const photosOf = (j: Journey) => photos.filter((p) => p.takenAt >= j.from && p.takenAt <= j.to)
  const latest = journeys[0]
  const heroPhotos = useMemo(() => (latest ? spread(photos.filter((p) => p.takenAt >= latest.from && p.takenAt <= latest.to), 5) : []), [latest, photos])
  const year = useMemo(() => Math.max(0, ...allTrips.map((t) => new Date(t.start).getFullYear()), ...journeys.slice(0, 1).map((j) => new Date(j.from).getFullYear())), [allTrips, journeys])
  const achievements = useMemo(() => (data ? computeAchievements({ trips: allTrips, regions: data.regions, tiles: data.tiles }) : []), [allTrips, data])
  const review = useMemo(() => yearReview(allTrips, year, { regions: data?.regions, achievements, journeys }), [allTrips, year, data, achievements, journeys])
  const tierOf = useMemo(() => tiers(achievements), [achievements])
  const [now] = useState(() => Date.now())
  // Vergelijken met vorig jaar: tot dezelfde datum als het dit jaar is, anders het hele vorige jaar
  const before = useMemo(() => {
    const cut = year === new Date(now).getFullYear() ? sameTimeLastYear(now).lastTo : new Date(year - 1, 11, 31, 23, 59).getTime()
    const r = yearReview(allTrips.filter((t) => t.start <= cut), year - 1, { journeys: journeys.filter((j) => j.from <= cut) })
    return r.km > 0 ? r : undefined
  }, [allTrips, journeys, year, now])
  const insights = useMemo(() => {
    const out = findInsights(allTrips, now)
    const { thisFrom, lastFrom, lastTo } = sameTimeLastYear(now)
    // Dagen op reis (ver van huis), vergeleken met vorig jaar rond deze tijd
    const daysIn = (from: number, to: number) => journeys.reduce((a, j) => a + j.days.filter((d) => d.start >= from && d.start <= to).length, 0)
    const a = daysIn(thisFrom, now), b = daysIn(lastFrom, lastTo)
    if (a + b >= 5 && a !== b) out.push({ key: 'away', kind: a > b ? 'trend-up' : 'trend-down', weight: 1.2, text: `Je was dit jaar ${a} ${a === 1 ? 'dag' : 'dagen'} op reis, ver van huis. Vorig jaar rond deze tijd waren dat er ${b}.` })
    // Waar je buiten je woonplaats de meeste tijd doorbrengt (uit je Google-bezoeken)
    if (data && home) {
      const homeName = placeName(home, data.regionsData)
      const hours = new Map<string, number>()
      for (const v of visits) {
        if (v.start < thisFrom || v.lat == null) continue
        const n = placeName({ lat: v.lat, lng: v.lng }, data.regionsData)
        if (n === homeName || n === 'onbekend') continue
        hours.set(n, (hours.get(n) ?? 0) + (v.end - v.start) / 3600000)
      }
      const top = [...hours].filter(([, h]) => h >= 10).sort((x, y) => y[1] - x[1]).slice(0, 3)
      if (top.length) out.push({ key: 'places', kind: 'routine', weight: 1.1, text: `Buiten ${homeName} was je dit jaar het meest in ${top.map(([n, h]) => `${n} (${fmt0(h)} uur)`).join(', ').replace(/, ([^,]*)$/, ' en $1')}.` })
    }
    return out.sort((x, y) => y.weight - x.weight).slice(0, 5)
  }, [allTrips, now, journeys, data, home, visits])
  // Bijna binnen: medailles waar je dichtbij zit
  const almost = achievements.filter((a) => !a.achieved && a.progress.target > 0 && a.progress.current / a.progress.target >= 0.75)
    .sort((a, b) => b.progress.current / b.progress.target - a.progress.current / a.progress.target).slice(0, 4)
  const recent = achievements.filter((a) => a.achieved && a.achievedAt).sort((a, b) => b.achievedAt! - a.achievedAt!).slice(0, 6)

  const explore: { icon: IconName; title: string; sub: string; to: Go }[] = [
    { icon: 'map', title: 'Je kaart', sub: "Alle routes, foto's en plekken", to: 'map' },
    { icon: 'mountain', title: 'Toppen en verlanglijst', sub: 'Wat je beklom en nog wilt zien', to: 'knowledge' },
    { icon: 'compass', title: 'Hoe goed ken je…', sub: 'Je buurt, regio en land', to: 'knowledge' },
    { icon: 'chart', title: 'Statistiek', sub: 'Grafieken, records en OV', to: 'stats' },
    { icon: 'plate', title: 'Nummerborden', sub: 'Kentekens die je zag, tot op de regio', to: 'plates' },
    { icon: 'pin', title: 'Waar was dit?', sub: 'Raad waar je foto’s en straatbeelden van je reizen zijn', to: 'game' },
  ]

  return (
    <div className="overview">
      {latest ? (
        <section className="latest">
          <div className="latest-media">
            {heroPhotos.length ? <HeroPhotos photos={heroPhotos} /> : <RouteSketch points={latest.points} days={latest.days.map((d) => d.far)} far={latest.farthest} />}
          </div>
          <div className="latest-body">
            <p className="latest-label">Laatste reis</p>
            <h2 className="latest-title">{titleOf(latest)}</h2>
            <p className="latest-meta">{range(latest.from, latest.to)}</p>
            <dl className="latest-facts">
              <div><dt>dagen</dt><dd>{latest.days.length}</dd></div>
              {latest.km >= 1 && <div><dt>kilometer</dt><dd>{fmt0(latest.km)}</dd></div>}
              {latest.photos > 0 && <div><dt>foto's</dt><dd>{fmt0(latest.photos)}</dd></div>}
            </dl>
            <div className="latest-actions">
              <button className="btn-primary" onClick={() => onRelive({ from: latest.from, to: latest.to, label: titleOf(latest) })}><Icon name="play" size={16} /> Herbeleef</button>
              <button className="btn-text" onClick={() => onOpenJourney(latest.id)}>Lees het verhaal</button>
            </div>
          </div>
        </section>
      ) : null}

      {journeys.length > 1 && (
        <section className="ov-section">
          <div className="ov-head"><h2>Eerdere reizen</h2><button className="btn-text" onClick={() => onGo('journeys')}>Alle {journeys.length} reizen</button></div>
          <div className="trip-rail">
            {journeys.slice(1, 13).map((j) => {
              const pics = spread(photosOf(j), 1)
              return (
                <button key={j.id} className="trip-card" onClick={() => onOpenJourney(j.id)}>
                  {pics[0] ? <CardPhoto photo={pics[0]} /> : <div className="trip-card-photo"><RouteSketch points={j.points} days={j.days.map((d) => d.far)} far={j.farthest} /></div>}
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
        <div className="ov-head"><h2>{year} in cijfers</h2><button className="btn-text" onClick={() => onWrapped(year)}>Jaaroverzicht afspelen</button></div>
        {before && <p className="ov-note">Vergeleken met {year - 1}{year === new Date(now).getFullYear() ? ' tot dezelfde datum' : ''}.</p>}
        <div className="ov-stats">
          <div><span className="ov-num">{fmt0(review.km)}</span><span className="ov-unit">kilometer</span><Delta now={review.km} before={before?.km} /></div>
          <div><span className="ov-num">{fmt0(review.activeDays)}</span><span className="ov-unit">dagen onderweg</span><Delta now={review.activeDays} before={before?.activeDays} /></div>
          <div><span className="ov-num">{fmt0(review.journeys.length)}</span><span className="ov-unit">{review.journeys.length === 1 ? 'reis' : 'reizen'}</span>{before && <span className="ov-delta">vorig jaar {before.journeys.length}</span>}</div>
          <div><span className="ov-num">{fmt0(review.newCountries.length + review.newGemeenten.length)}</span><span className="ov-unit">nieuwe gebieden</span></div>
        </div>
      </section>

      {insights.length > 0 && (
        <section className="ov-section">
          <div className="ov-head"><h2>Wat opvalt</h2><button className="btn-text" onClick={() => onGo('stats')}>Naar de statistiek</button></div>
          <ul className="insights">
            {insights.map((i) => <li key={i.key} className={`insight ${i.kind}`}><Icon name={INSIGHT_ICON[i.kind]} size={20} /><span>{i.text}</span></li>)}
          </ul>
        </section>
      )}

      {almost.length > 0 && (
        <section className="ov-section">
          <div className="ov-head"><h2>Bijna binnen</h2><button className="btn-text" onClick={() => onGo('achievements')}>Alle prestaties</button></div>
          <ul className="almost">
            {almost.map((a) => {
              const left = a.progress.target - a.progress.current
              const unit = a.progress.unit ? ` ${a.progress.unit}` : ''
              return (
                <li key={a.id}>
                  <Medal icon={a.icon} tier={tierOf.get(a.id) ?? 'bronze'} size={40} />
                  <div>
                    <strong>{a.title}</strong>
                    <span>Nog {left >= 10 ? fmt0(left) : fmt1(left)}{unit} · {fmt0(a.progress.current)} van {fmt0(a.progress.target)}{unit}</span>
                    <div className="almost-bar"><span style={{ width: `${Math.min(100, (a.progress.current / a.progress.target) * 100)}%` }} /></div>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <OnThisDay trips={allTrips} dataVersion={dataVersion} />

      {recent.length > 0 && (
        <section className="ov-section">
          <div className="ov-head"><h2>Laatst behaald</h2><button className="btn-text" onClick={() => onGo('achievements')}>Alle prestaties</button></div>
          <div className="ov-medals">
            {recent.map((a) => (
              <div key={a.id} className="ov-medal"><Medal icon={a.icon} tier={tierOf.get(a.id) ?? 'silver'} size={56} /><strong>{a.title}</strong><span>{date(a.achievedAt!)}</span></div>
            ))}
          </div>
        </section>
      )}

      <section className="ov-section">
        <div className="ov-head"><h2>Verder kijken</h2></div>
        <ul className="ov-explore">
          {explore.map((e) => (
            <li key={e.title}><button onClick={() => onGo(e.to)}>
              <Icon name={e.icon} size={20} />
              <span><strong>{e.title}</strong><span>{e.sub}</span></span>
            </button></li>
          ))}
        </ul>
      </section>
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { db } from '../db'
import type { JourneyEdit, JournalStep, Photo, Trip, Visit } from '../types'
import { useAchievementData } from '../achievements/useAchievementData'
import type { Regions } from '../achievements/regions'
import { journeyTitle, placeName } from '../lib/placeName'
import { applyJourneyEdits, detectJourneys, guessHome, withPolarsteps, type Journey } from '../journeys'
import { MODES, MODE_ORDER } from '../modes'
import { date, fmt0, km } from '../lib/format'
import { RouteSketch } from './RouteSketch'
import { JourneyEditor } from './JourneyEditor'
import { thumbUrl } from '../lib/thumbs'

const flag = (code: string) =>
  /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '🏳️'

function countriesOf(j: Journey, r: Regions) {
  const seen = new Map<string, string>()
  for (const p of j.points) {
    const c = r.countries.lookupNear(p.lng, p.lat)
    if (c && !seen.has(c.properties.code)) seen.set(c.properties.code, c.properties.name)
  }
  return [...seen.entries()]
}

export function Thumb({ photo }: { photo: Photo }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => { thumbUrl(photo.id).then(setSrc) }, [photo.id])
  return (
    <a className={`thumb ${src ? '' : 'no-thumb'}`} href={photo.url} target="_blank" rel="noreferrer" title={photo.name}>
      {src && <img src={src} alt="" />}
    </a>
  )
}

/** Een stap uit Polarsteps met je beschrijving (lange teksten inklapbaar). */
export function StepNote({ st, photos = [] }: { st: JournalStep; photos?: Photo[] }) {
  const mine = photos.filter((p) => p.step === st.id)
  const long = st.description.length > 280
  return (
    <div className="step-note">
      <div className="small"><strong>📍 {st.name || st.place}</strong> <span className="muted">· {new Date(st.start).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
      {st.description && (long
        ? <details><summary className="small">{st.description.slice(0, 280)}…</summary><p className="small">{st.description}</p></details>
        : <p className="small">{st.description}</p>)}
      {mine.length > 0 && <div className="thumb-row">{mine.slice(0, 8).map((p) => <Thumb key={p.id} photo={p} />)}{mine.length > 8 && <span className="muted small">+{mine.length - 8}</span>}</div>}
    </div>
  )
}

function ModeBar({ modes }: { modes: Map<string, number> }) {
  const total = [...modes.values()].reduce((a, b) => a + b, 0) || 1
  return (
    <div className="mode-bar" aria-hidden>
      {MODE_ORDER.filter((m) => modes.get(m)).map((m) => (
        <span key={m} style={{ width: `${(modes.get(m)! / total) * 100}%`, background: MODES[m].color.light }} title={`${MODES[m].label}: ${km(modes.get(m)!)}`} />
      ))}
    </div>
  )
}

/** Tab "Reizen": automatisch herkende reizen (meerdere dagen ver van huis), met een pagina per reis. */
/** Mozaïek van de mooiste foto's van een reis, als omslag. */
export function Cover({ photos, title, sub, journey }: { photos: Photo[]; title: string; sub: string; journey?: Journey }) {
  const pick = photos.filter((p) => !p.video && p.hasThumb)
  // Verspreid over de reis kiezen in plaats van de eerste vijf
  const chosen = pick.length <= 5 ? pick : [0, 1, 2, 3, 4].map((i) => pick[Math.floor((i * (pick.length - 1)) / 4)])
  return (
    <div className={`journey-cover n${chosen.length} ${chosen.length ? '' : 'sketch'}`}>
      {chosen.map((p) => <CoverImg key={p.id} photo={p} />)}
      {!chosen.length && journey && <RouteSketch points={journey.points} days={journey.days.map((d) => d.far)} far={journey.farthest} />}
      <div className="journey-cover-text"><h2>{title}</h2><div>{sub}</div></div>
    </div>
  )
}
/** Kaartje van één dag: de hele reis vaag, die dag duidelijk, en je Polarsteps-stappen als stip. */
function DayMap({ lines, context, points }: { lines: [number, number][][]; context: [number, number][][]; points: [number, number][] }) {
  const all = lines.length ? lines.flat() : points.length ? points : context.flat()
  if (!all.length) return <div className="story-map empty" />
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of all) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  const pad = Math.max(x1 - x0, y1 - y0, 0.02) * 0.15
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad
  const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180)
  const w = (x1 - x0) * k, h = y1 - y0, size = Math.max(w, h)
  const W = 300, H = 220, s = Math.min(W / size, H / size)
  const ox = (W - w * s) / 2, oy = (H - h * s) / 2
  const pt = ([x, y]: [number, number]) => `${(ox + (x - x0) * k * s).toFixed(1)},${(oy + (y1 - y) * s).toFixed(1)}`
  const path = (l: [number, number][]) => `M${l.map(pt).join('L')}`
  return (
    <svg className="story-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Kaartje van deze dag">
      {context.map((l, i) => <path key={`c${i}`} d={path(l)} className="ctx" />)}
      {lines.map((l, i) => <path key={i} d={path(l)} className="day" />)}
      {points.map((p, i) => { const [cx, cy] = pt(p).split(','); return <circle key={i} cx={cx} cy={cy} r={4} className="stop" /> })}
    </svg>
  )
}

/** Omslagfoto van een reiskaartje: een foto uit het midden van de reis. */
function CardCover({ photos, journey }: { photos: Photo[]; journey: Journey }) {
  const inTrip = photos.filter((p) => p.takenAt >= journey.from && p.takenAt <= journey.to && p.hasThumb && !p.video)
  if (!inTrip.length) return <div className="card-cover empty"><RouteSketch points={journey.points} days={journey.days.map((d) => d.far)} far={journey.farthest} /></div>
  return <div className="card-cover"><CoverImg photo={inTrip[Math.floor(inTrip.length / 2)]} /></div>
}

function CoverImg({ photo }: { photo: Photo }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => { thumbUrl(photo.id).then(setSrc) }, [photo.id])
  return <div className="cover-cell" style={src ? { backgroundImage: `url(${src})` } : undefined} />
}

export default function JourneysView({ allTrips, dataVersion, onShowOnMap, onRelive, initialOpen, onPlay }: {
  allTrips: Trip[]; dataVersion: number; onShowOnMap: (range: { from: number; to: number; label: string }) => void
  onRelive: (range: { from: number; to: number; label: string }) => void
  /** Meteen deze reis openen (vanaf het overzicht) */
  initialOpen?: string | null
  /** "Waar was dit?" spelen met deze reis */
  onPlay?: (journeyId: string) => void
}) {
  const { data, loading, error } = useAchievementData(allTrips, dataVersion)
  const [visits, setVisits] = useState<Visit[]>([])
  const [photos, setPhotos] = useState<Photo[]>([])
  const [steps, setSteps] = useState<JournalStep[]>([])
  const [open, setOpen] = useState<string | null>(initialOpen ?? null)
  /** Formulier open: een nieuwe reis toevoegen, of de geopende reis aanpassen */
  const [editing, setEditing] = useState<'new' | 'sel' | null>(null)
  const doneEditing = async (id?: string | null) => { await reloadEdits(); setEditing(null); if (id !== undefined) setOpen(id) }
  useEffect(() => {
    db.visits.toArray().then((v) => setVisits(v as Visit[]))
    db.photos.orderBy('takenAt').toArray().then(setPhotos)
    db.steps.orderBy('start').toArray().then(setSteps).catch(() => {})
  }, [dataVersion])

  const home = useMemo(() => data?.extremes.home ?? guessHome(allTrips, data?.points), [data, allTrips])
  const [jEdits, setJEdits] = useState<JourneyEdit[]>([])
  const reloadEdits = () => db.journeyEdits.toArray().then(setJEdits).catch(() => {})
  useEffect(() => { reloadEdits() }, [dataVersion])
  const journeys = useMemo(() => applyJourneyEdits(withPolarsteps(detectJourneys(allTrips, visits, home, photos, data?.points), steps, allTrips, photos, home), jEdits, allTrips, photos, home), [allTrips, visits, home, photos, data, steps, jEdits])
  // Lijnen van de ritten in de geopende reis (over de weg gelegd als dat er is, anders je eigen route)
  const [geom, setGeom] = useState<Map<string, number[]>>(new Map())
  useEffect(() => {
    const j = journeys.find((x) => x.id === open)
    if (!j) return
    const ids = j.trips.map((t) => t.id)
    Promise.all([db.roads.bulkGet(ids), db.routes.bulkGet(ids)]).then(([roads, routes]) => {
      const m = new Map<string, number[]>()
      ids.forEach((id, i) => { const c = roads[i]?.coords ?? routes[i]?.coords; if (c && c.length >= 4) m.set(id, c) })
      setGeom(m)
    })
  }, [open, journeys])
  const dayLines = (trips: Trip[]): [number, number][][] => trips.flatMap((t) => {
    const c = geom.get(t.id)
    if (c) { const out: [number, number][] = []; for (let i = 0; i + 1 < c.length; i += 2) out.push([c[i], c[i + 1]]); return [out] }
    return t.startLat != null && t.endLat != null && t.mode !== 'flight' ? [[[t.startLng!, t.startLat], [t.endLng!, t.endLat!]] as [number, number][]] : []
  })

  if (error) return <p className="card status error">{error}</p>
  if (loading || !data) return <p className="card muted">Reizen zoeken…</p>
  if (!journeys.length) return (
    <section className="card">
      <p className="muted">{home ? 'Nog geen reizen gevonden: dat zijn minstens twee dagen achter elkaar meer dan 75 km van huis.' : 'Ik weet nog niet waar je woont. Importeer je Google Tijdlijn of label "Thuis" in Google Maps, dan herken ik je reizen.'}</p>
      {editing === 'new' ? <JourneyEditor onDone={doneEditing} /> : <button className="btn-primary" onClick={() => setEditing('new')}>＋ Zelf een reis toevoegen</button>}
    </section>
  )

  const r = data.regionsData
  const sel = journeys.find((j) => j.id === open)
  const journeyLines = sel ? dayLines(sel.trips) : []
  if (sel) {
    const title = journeyTitle(sel, r)
    const pics = photos.filter((p) => p.takenAt >= sel.from && p.takenAt <= sel.to)
    return (
      <>
        <section className="card journey-detail">
          <div className="journeys-actions">
            <button className="link small" onClick={() => { setOpen(null); setEditing(null) }}>← Alle reizen</button>
            {editing !== 'sel' && <button className="btn-text" onClick={() => setEditing('sel')}>Reis aanpassen</button>}
            {sel.edited && <span className="muted small">door jou aangepast</span>}
          </div>
          {editing === 'sel' && (() => {
            // Samenvoegen kan met de reis die erna komt (binnen twee maanden)
            const later = journeys.filter((j) => j.from > sel.from && j.from - sel.to < 60 * 86400000).sort((a, b) => a.from - b.from)[0]
            return <JourneyEditor key={sel.id} journey={sel} title={title} next={later ? { j: later, title: journeyTitle(later, r) } : undefined} onDone={doneEditing} />
          })()}
          <Cover photos={pics} journey={sel} title={title} sub={`${date(sel.from)} – ${date(sel.to)} · ${sel.days.length} dagen · ${countriesOf(sel, r).map(([c, n]) => `${flag(c)} ${n}`).join(', ')}`} />
          <button className="relive-btn" onClick={() => onRelive({ from: sel.from, to: sel.to, label: title })}>▶ Herbeleef deze reis</button>
          <div className="tiles">
            <div className="card tile"><div className="muted small">Afgelegd</div><div className="tile-value">{km(sel.km)}</div></div>
            <div className="card tile"><div className="muted small">Verst van huis</div><div className="tile-value">{km(sel.farthest.km)}</div></div>
            <div className="card tile"><div className="muted small">Ritten</div><div className="tile-value">{fmt0(sel.trips.length)}</div></div>
            <div className="card tile"><div className="muted small">Foto's</div><div className="tile-value">{fmt0(pics.length)}</div></div>
          </div>
          <ModeBar modes={sel.modes} />
          <div className="mode-legend small">
            {MODE_ORDER.filter((m) => sel.modes.get(m)).map((m) => <span key={m}>{MODES[m].emoji} {MODES[m].label} {km(sel.modes.get(m)!)}</span>)}
          </div>
          <div className="import-actions">
            <button onClick={() => onShowOnMap({ from: sel.from, to: sel.to, label: title })}>🗺️ Toon op de kaart</button>
            {onPlay && <button onClick={() => onPlay(sel.id)}>📍 Speel „Waar was dit?” met deze reis</button>}
          </div>
        </section>
        <section className="card story">
          <div className="card-head">
            <h2>Het verhaal, dag voor dag</h2>
            <button className="link small no-print" onClick={() => window.print()}>🖨️ Opslaan als pdf / afdrukken</button>
          </div>
          {sel.days.map((d, i) => {
            // Rustige dagen (geen ritten, stappen of foto's) achter elkaar: samen één korte regel
            const quiet = (k: number) => {
              const x = sel.days[k]
              if (!x || x.trips.length) return false
              const e = x.start + 86400000
              return !pics.some((p) => p.takenAt >= x.start && p.takenAt < e) && !steps.some((st) => st.start >= x.start && st.start < e)
            }
            if (quiet(i)) {
              if (i > 0 && quiet(i - 1)) return null
              let j = i
              while (quiet(j + 1)) j++
              const where = placeName(d.far, r)
              return (
                <article key={d.key} className="story-day quiet">
                  <span className="story-daynr">{j > i ? `Dag ${i + 1}–${j + 1}` : `Dag ${i + 1}`}</span>
                  <p>{j > i ? `${j - i + 1} rustige dagen` : 'Een rustige dag'}{where !== 'onbekend' ? ` in ${where}` : ''}, zonder ritten.</p>
                </article>
              )
            }
            const end = d.start + 86400000
            const dayPics = pics.filter((p) => p.takenAt >= d.start && p.takenAt < end)
            const daySteps = steps.filter((st) => st.start >= d.start && st.start < end)
            const stepPhotoIds = new Set(pics.filter((p) => p.step && daySteps.some((st) => st.id === p.step)).map((p) => p.id))
            const loose = dayPics.filter((p) => !stepPhotoIds.has(p.id))
            const dayKm = d.trips.reduce((a, t) => a + t.distanceM / 1000, 0)
            const place = daySteps[0]?.name || (d.maxKm === 0 ? (i === 0 ? 'Heenreis' : 'Terugreis') : placeName(d.far, r))
            return (
              <article key={d.key} className="story-day">
                <header className="story-day-head">
                  <span className="story-daynr">Dag {i + 1}</span>
                  <h3>{place}</h3>
                  <span className="muted small">{new Date(d.start).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{dayKm ? ` · ${km(dayKm)}` : ''}{d.trips.length ? ` · ${[...new Set(d.trips.map((t) => MODES[t.mode].emoji))].join(' ')}` : ''}</span>
                </header>
                <div className="story-body">
                  <DayMap lines={dayLines(d.trips)} context={journeyLines} points={daySteps.map((st) => [st.lng, st.lat] as [number, number])} />
                  <div className="story-text">
                    {daySteps.map((st) => <StepNote key={st.id} st={st} photos={pics} />)}
                    {d.trips.length > 0 && (
                      <ul className="story-trips small">
                        {d.trips.map((t) => <li key={t.id}>{MODES[t.mode].emoji} {t.name || t.subtype} <span className="muted">· {km(t.distanceM / 1000)} · {new Date(t.start).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}</span></li>)}
                      </ul>
                    )}
                  </div>
                </div>
                {loose.length > 0 && <div className="story-photos">{loose.slice(0, 12).map((p) => <Thumb key={p.id} photo={p} />)}{loose.length > 12 && <span className="muted small">+{loose.length - 12}</span>}</div>}
              </article>
            )
          })}
        </section>
      </>
    )
  }

  const byYear = new Map<number, Journey[]>()
  for (const j of journeys) { const y = new Date(j.from).getFullYear(); byYear.set(y, [...(byYear.get(y) ?? []), j]) }
  return (
    <>
      <section className="journeys-head">
        <div>
          <h2>Je reizen</h2>
          <p className="small">Automatisch herkend: minstens twee dagen achter elkaar meer dan 75 km van huis.</p>
        </div>
        <div className="journeys-total">
          <div><button className="btn-text" onClick={() => setEditing(editing === 'new' ? null : 'new')}>＋ Reis toevoegen</button></div>
          <div><strong>{journeys.length}</strong><span>reizen</span></div>
          <div><strong>{fmt0(journeys.reduce((s, j) => s + j.days.length, 0))}</strong><span>dagen op pad</span></div>
          <div><strong>{fmt0(journeys.reduce((s, j) => s + j.km, 0))}</strong><span>kilometer</span></div>
        </div>
      </section>
      {editing === 'new' && <JourneyEditor onDone={doneEditing} />}
      {[...byYear.entries()].map(([y, js]) => (
        <section key={y} className="journey-year">
          <h2>{y}</h2>
          <div className="journey-grid">
            {js.map((j) => {
              const countries = countriesOf(j, r)
              return (
                <button key={j.id} className="journey-card" onClick={() => { setOpen(j.id); window.scrollTo({ top: 0 }) }}>
                  <CardCover photos={photos} journey={j} />
                  {countries.length > 0 && <div className="journey-flags">{countries.map(([c]) => flag(c)).join(" ")}</div>}
                  <strong>{journeyTitle(j, r)}</strong>
                  <span className="muted small">{date(j.from)} · {j.days.length} dagen</span>
                  <ModeBar modes={j.modes} />
                  <span className="small">{km(j.km)}{j.photos ? ` · 📷 ${fmt0(j.photos)}` : ''}</span>
                </button>
              )
            })}
          </div>
        </section>
      ))}
      {jEdits.some((e) => e.hidden && !e.manual) && (
        <details className="hidden-journeys small">
          <summary>Verwijderde reizen ({jEdits.filter((e) => e.hidden && !e.manual).length})</summary>
          <ul>
            {jEdits.filter((e) => e.hidden && !e.manual).map((e) => (
              <li key={e.id}>{e.name ?? `Reis vanaf ${e.id}`} <button className="btn-text" onClick={async () => { await db.journeyEdits.delete(e.id); await reloadEdits() }}>Terughalen</button></li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

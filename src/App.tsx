import { saveSafetyCopy } from './lib/backup'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { db } from './db'
import type { Mode, Route, Trip, TripEdit, Visit } from './types'
import { applyEdits } from './lib/edits'
import { localizeTrip } from './lib/subtype'
import { MODES, MODE_ORDER } from './modes'
import { applyFilters, comparisons, dedupe, highlights, totals, yearsIn, type Filters } from './stats'
import { useDarkMode } from './lib/theme'
import { fmt0, fmt1, fmt2, km } from './lib/format'
import { date } from './lib/format'
import { ImportPanel } from './components/ImportPanel'
import { BackupReminder } from './components/BackupReminder'
import { RoadMatchPanel } from './components/RoadMatchPanel'
import { ElevationPanel } from './components/ElevationPanel'
import { DistanceOverTime, ModeSplit, WeekHeatmap, YearComparison } from './components/Charts'
import { RecordsTable, TripsTable } from './components/Tables'
import { Search } from './components/Search'
import { Icon } from './components/Icon'
import { ErrorBoundary } from './components/ErrorBoundary'

// De kaart is een groot onderdeel: pas laden als je hem opent.
const MapView = lazy(() => import('./components/MapView'))
const AchievementsView = lazy(() => import('./components/AchievementsView'))
const OvView = lazy(() => import('./components/OvView'))
const MapsHistoryView = lazy(() => import('./components/MapsHistoryView'))
const JourneysView = lazy(() => import('./components/JourneysView'))
const KnowledgeView = lazy(() => import('./components/KnowledgeView'))
const RegionPage = lazy(() => import('./components/RegionPage'))
const Overview = lazy(() => import('./components/Overview'))
const PlatesView = lazy(() => import('./components/PlatesView'))
const GuessGame = lazy(() => import('./components/GuessGame'))
const Wrapped = lazy(() => import('./components/Wrapped').then((m) => ({ default: m.Wrapped })))

export default function App() {
  const [trips, setTrips] = useState<Trip[] | null>(null)
  const [filters, setFilters] = useState<Filters>({ year: null, modes: new Set(MODE_ORDER), includeVirtual: true })
  const dark = useDarkMode()
  const [view, setViewRaw] = useState<'overview' | 'stats' | 'map' | 'journeys' | 'knowledge' | 'ov' | 'maps' | 'achievements' | 'region'>('overview')
  /** Van tabblad wisselen: bovenaan de pagina beginnen */
  const setView = (v: typeof view) => { setViewRaw(v); if (v !== view) window.scrollTo({ top: 0 }) }
  const [dataOpen, setDataOpen] = useState(false)
  /** Het spel "Waar was dit?" (eventueel met één reis) */
  const [game, setGame] = useState<{ journeyId?: string } | null>(null)
  /** Nummerborden bijhouden (ook rechtstreeks via de snelkoppeling op je beginscherm: ?nummerborden) */
  // Een gedeelde stand komt binnen als link met #nb=…: dan meteen Nummerborden → Vergelijken
  const readIncoming = () => location.hash.match(/nb=((?:NB1|NBG1)\.[A-Za-z0-9_-]+)/)?.[1]
  const [incomingPlates, setIncomingPlates] = useState(readIncoming)
  const [platesOpen, setPlatesOpen] = useState(() => !!incomingPlates || new URLSearchParams(location.search).has('nummerborden'))
  useEffect(() => {
    if (incomingPlates) history.replaceState(null, '', location.pathname + location.search)
    // Staat de app al open en komt er een nieuwe link binnen, dan verandert alleen het deel na #
    const onHash = () => { const c = readIncoming(); if (c) { setIncomingPlates(c); setPlatesOpen(true); history.replaceState(null, '', location.pathname + location.search) } }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [incomingPlates])
  const closePlates = () => { setPlatesOpen(false); if (location.search.includes('nummerborden')) history.replaceState(null, '', location.pathname) }
  const [backupStale, setBackupStale] = useState(false)
  /** Reis die het reizen-tabblad meteen openklapt (vanaf het overzicht) */
  const [openJourney, setOpenJourney] = useState<{ id: string; at: number } | null>(null)
  const [regionPage, setRegionPage] = useState<{ id: string; score?: number; back: typeof view } | null>(null)
  const [mapFocus, setMapFocus] = useState<{ kind: 'streets'; code: string; at: number } | { kind: 'knowledge' | 'motorways' | 'peaks' | 'wishes' | 'tiles' | 'regions'; at: number } | { kind: 'relive'; from: number; to: number; label: string; at: number } | { kind: 'editRoute'; tripId: string; at: number } | null>(null)
  // Een reis op de kaart tonen: alleen ritten in die periode
  const [wrappedYear, setWrappedYear] = useState<number | null>(null)
  const [mapRange, setMapRange] = useState<{ from: number; to: number; label: string; day?: boolean } | null>(null)
  /** Telt op bij elke import, zodat de kaart weet dat hij routes opnieuw moet laden. */
  const [dataVersion, setDataVersion] = useState(0)
  /** Telt op als er nieuwe wegen zijn gevonden, zodat de kaart ze laat zien. */
  const [roadsVersion, setRoadsVersion] = useState(0)
  useEffect(() => { import('./lib/backup').then(({ backupIsStale }) => setBackupStale(backupIsStale(Date.now()))) }, [dataVersion, dataOpen])

  const [photoCount, setPhotoCount] = useState(0)
  /** Je eigen aanpassingen aan ritten (vervoer, naam, verbergen, samenvoegen) */
  const [edits, setEdits] = useState<TripEdit[]>([])
  const [mapsCount, setMapsCount] = useState(0)
  useEffect(() => {
    db.trips.toArray().then(setTrips)
    db.edits.toArray().then(setEdits)
    db.photos.count().then(setPhotoCount)
    db.maps.count().then(setMapsCount)
    // Oudere NS-imports: afstanden eenmalig over het echte spoor herberekenen.
    import('./lib/ovUpgrade').then(({ upgradeNsDistances }) => upgradeNsDistances()).then(async (n) => {
      if (n) { setTrips(await db.trips.toArray()); setDataVersion((v) => v + 1) }
    }).catch(() => {})
    // Polarsteps: alleen stappen, geen route-punten (die van een eerdere import opruimen)
    db.visits.filter((v) => v.id.startsWith('polarsteps-loc:')).delete().then(async (n) => {
      if (n) setDataVersion((v) => v + 1)
    }).catch(() => {})
    // Eerder toegevoegde OV-reizen die over de weg lagen: eenmalig over het spoor leggen
    import('./lib/ovRoute').then(({ repairOvTrips }) => repairOvTrips()).then(async (n) => {
      if (n) { setTrips(await db.trips.toArray()); setDataVersion((v) => v + 1) }
    }).catch(() => {})
  }, [])

  async function handleImport(
    data: { trips: Trip[]; visits?: Visit[]; routes?: Route[] },
    replaceSource?: Trip['source'],
    replaceRange?: { source: Trip['source']; from: number; to: number },
  ) {
    const { stampImport } = await import('./lib/sources')
    for (const src of new Set([...data.trips.map((t) => t.source), ...(data.visits ?? []).map((v) => v.source)])) stampImport(src)
    await db.transaction('rw', db.trips, db.visits, db.routes, async () => {
      if (replaceRange) {
        // Bijv. een nieuwe NS-export: oude reizen van die bron in dezelfde periode vervangen.
        await db.trips.where('start').between(replaceRange.from, replaceRange.to, true, true)
          .filter((t) => t.source === replaceRange.source).delete()
      }
      if (replaceSource) {
        await db.trips.where('source').equals(replaceSource).delete()
        await db.visits.where('source').equals(replaceSource).delete()
        await db.routes.where('source').equals(replaceSource).delete()
      }
      await db.trips.bulkPut(data.trips)
      if (data.visits?.length) await db.visits.bulkPut(data.visits)
      if (data.routes?.length) await db.routes.bulkPut(data.routes)
    })
    setTrips(await db.trips.toArray())
    setDataVersion((v) => v + 1)
  }

  async function handleChanged() {
    setTrips(await db.trips.toArray())
    setEdits(await db.edits.toArray())
    setPhotoCount(await db.photos.count())
    setMapsCount(await db.maps.count())
    setDataVersion((v) => v + 1)
  }

  async function handleClear() {
    await saveSafetyCopy('clear')
    await db.transaction('rw', [db.trips, db.visits, db.routes, db.photos, db.thumbs, db.roads, db.maps, db.edits, db.steps, db.wishes, db.large, db.journeyEdits, db.plates, db.plateRounds, db.plateFriends], async () => {
      await Promise.all([db.trips.clear(), db.visits.clear(), db.routes.clear(), db.photos.clear(), db.thumbs.clear(), db.roads.clear(), db.maps.clear(), db.edits.clear(), db.steps.clear(), db.wishes.clear(), db.large.clear(), db.journeyEdits.clear(), db.plates.clear(), db.plateRounds.clear(), db.plateFriends.clear()])
    })
    setEdits([])
    setMapsCount(0)
    setTrips([])
    setPhotoCount(0)
    setDataVersion((v) => v + 1)
  }

  const deduped = useMemo(() => dedupe(applyEdits(trips ?? [], edits).map(localizeTrip)), [trips, edits])
  const all = deduped.trips
  const sources = useMemo(() => [...new Set(all.map((t) => t.source))], [all])
  const years = useMemo(() => yearsIn(all), [all])
  const presentModes = useMemo(() => MODE_ORDER.filter((m) => all.some((t) => t.mode === m)), [all])
  const hasVirtual = all.some((t) => t.virtual)
  const hasOv = all.some((t) => t.ov)
  const filtered = useMemo(() => applyFilters(all, filters), [all, filters])
  const tot = useMemo(() => totals(filtered), [filtered])
  const hl = useMemo(() => highlights(filtered), [filtered])

  const toggleMode = (m: Mode) => {
    const next = new Set(filters.modes)
    if (next.has(m)) next.delete(m)
    else next.add(m)
    setFilters({ ...filters, modes: next })
  }

  const hasData = all.length > 0 || photoCount > 0 || mapsCount > 0
  const sourceNames = sources.map((s) => ({ strava: 'Strava', google: 'Google Tijdlijn', komoot: 'Komoot', gpx: 'GPX-bestanden', maps: 'Google Maps (aangevinkt)', manual: 'Handmatig ingetekend', ns: 'NS / OV-chipkaart', demo: 'Demodata', polarsteps: 'Polarsteps' })[s]).join(', ')

  if (trips === null) return <main className="app"><p className="muted">Laden…</p></main>

  return (
    <main className={`app view-${view}`}>
      <header className="top">
        <div className="brand">
          <h1>Mijn Reizen</h1>
          {!hasData && <span className="muted">Waar je allemaal bent geweest, en hoe.</span>}
        </div>
        {hasData && <Search allTrips={all} dataVersion={dataVersion} onOpen={(r) => { setMapFocus(null); setMapRange({ ...r, day: true }); setView('map') }} onOpenRegion={(id) => { setRegionPage({ id, back: view }); setView('region') }} />}
        {hasData && <button className="data-btn" onClick={() => setDataOpen(true)} title={`Bronnen: ${sourceNames}${deduped.removed > 0 ? ` · ${fmt0(deduped.removed)} dubbele activiteiten weggelaten` : ''}`}><Icon name="plus" size={18} /><span className="data-btn-label">Gegevens</span>{backupStale && <span className="data-btn-dot" aria-label="Nog geen recente back-up" />}</button>}
      </header>

      <ImportPanel hasData={hasData} open={dataOpen} onOpenChange={setDataOpen} onImport={handleImport} onChanged={handleChanged} onClear={handleClear} hiddenCount={edits.filter((e) => e.hidden).length} />
      {view === 'overview' && <BackupReminder hasData={hasData} dataVersion={dataVersion} />}
      {platesOpen && <ErrorBoundary title="Nummerborden liep vast" onClose={closePlates}><Suspense fallback={null}><PlatesView onClose={closePlates} incoming={incomingPlates} /></Suspense></ErrorBoundary>}
      {game && <ErrorBoundary title="Het spel liep vast" onClose={() => setGame(null)}><Suspense fallback={<div className="game"><p className="game-setup">Spel laden…</p></div>}><GuessGame allTrips={all} dataVersion={dataVersion} journeyId={game.journeyId} onClose={() => setGame(null)} /></Suspense></ErrorBoundary>}
      {wrappedYear !== null && (
        <Suspense fallback={null}><Wrapped allTrips={all} dataVersion={dataVersion} year={wrappedYear} onClose={() => setWrappedYear(null)} /></Suspense>
      )}

      {hasData && (
        <>
          <div className="sticky-bar">
          <nav className="tabs" role="tablist">
            <button role="tab" aria-selected={view === 'overview'} onClick={() => setView('overview')}><span className="tab-ico"><Icon name="home" size={22} /></span><span className="tab-label">Overzicht</span></button>
            <button role="tab" aria-selected={view === 'map'} onClick={() => { setMapRange(null); setMapFocus(null); setView('map') }}><span className="tab-ico"><Icon name="map" size={22} /></span><span className="tab-label">Kaart</span></button>
            <button role="tab" aria-selected={view === 'journeys'} onClick={() => { setOpenJourney(null); setView('journeys') }}><span className="tab-ico"><Icon name="suitcase" size={22} /></span><span className="tab-label">Reizen</span></button>
            <button role="tab" aria-selected={view === 'knowledge' || view === 'region'} onClick={() => setView('knowledge')}><span className="tab-ico"><Icon name="compass" size={22} /></span><span className="tab-label">Ontdekken</span></button>
            <button role="tab" aria-selected={view === 'achievements'} onClick={() => setView('achievements')}><span className="tab-ico"><Icon name="trophy" size={22} /></span><span className="tab-label">Prestaties</span></button>
            <button role="tab" aria-selected={view === 'stats' || view === 'ov' || view === 'maps'} onClick={() => setView('stats')}><span className="tab-ico"><Icon name="chart" size={22} /></span><span className="tab-label">Statistiek</span></button>
          </nav>
          {(view === 'stats' || view === 'ov' || view === 'maps') && (hasOv || mapsCount > 0) && (
            <div className="segmented subnav" role="tablist" aria-label="Soort statistiek">
              <button role="tab" aria-pressed={view === 'stats'} onClick={() => setView('stats')}>Alles</button>
              {hasOv && <button role="tab" aria-pressed={view === 'ov'} onClick={() => setView('ov')}>🚆 OV</button>}
              {mapsCount > 0 && <button role="tab" aria-pressed={view === 'maps'} onClick={() => setView('maps')}>🔎 Google Maps</button>}
            </div>
          )}

          {(view === 'stats' || view === 'ov' || view === 'maps' || view === 'map') && !(view === 'map' && mapRange) && <div className="filters" role="toolbar" aria-label="Filters">
            <select value={filters.year ?? ''} onChange={(e) => setFilters({ ...filters, year: e.target.value ? +e.target.value : null })} aria-label="Jaar">
              <option value="">Alle jaren</option>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            {view !== 'ov' && view !== 'maps' && presentModes.map((m) => (
              <button key={m} className="chip" aria-pressed={filters.modes.has(m)} onClick={() => toggleMode(m)}>
                <span className="dot" style={{ background: MODES[m].color[dark ? 'dark' : 'light'] }} />
                {MODES[m].label}
              </button>
            ))}
            {hasVirtual && view !== 'ov' && view !== 'maps' && (
              <label className="chip">
                <input type="checkbox" checked={filters.includeVirtual} onChange={(e) => setFilters({ ...filters, includeVirtual: e.target.checked })} />
                Virtuele ritten
              </label>
            )}
            {view === 'stats' && years.length > 0 && (
              <button className="wrapped-open" onClick={() => setWrappedYear(filters.year ?? years[0])}>🎁 Jouw {filters.year ?? years[0]} in beeld</button>
            )}
          </div>}
          </div>

          {view === 'overview' ? (
            <Suspense fallback={<p className="card muted">Laden…</p>}>
              <Overview allTrips={all} dataVersion={dataVersion}
                onOpenJourney={(id) => { setOpenJourney({ id, at: Date.now() }); setView('journeys') }}
                onRelive={(r) => { setMapRange(r); setMapFocus({ kind: 'relive', ...r, at: Date.now() }); setView('map') }}
                onWrapped={(y) => setWrappedYear(y)}
                onGo={(to) => { if (to === 'game') { setGame({}); return } if (to === 'plates') { setPlatesOpen(true); return } if (to === 'map') { setMapRange(null); setMapFocus(null) } setView(to) }} />
            </Suspense>
          ) : view === 'maps' ? (
            <Suspense fallback={<p className="card muted">Laden…</p>}>
              <MapsHistoryView year={filters.year} allTrips={all} dark={dark} dataVersion={dataVersion} onChanged={handleChanged} />
            </Suspense>
          ) : view === 'ov' ? (
            <Suspense fallback={<p className="card muted">Laden…</p>}>
              <OvView trips={filters.year === null ? all : all.filter((t) => new Date(t.start).getFullYear() === filters.year)} dark={dark} />
            </Suspense>
          ) : view === 'journeys' ? (
            <Suspense fallback={<p className="card muted">Laden…</p>}>
              <JourneysView key={openJourney?.at ?? 'reizen'} initialOpen={openJourney?.id} allTrips={all} dataVersion={dataVersion} onShowOnMap={(r) => { setMapRange(r); setView('map') }}
                onRelive={(r) => { setMapRange(r); setMapFocus({ kind: 'relive', ...r, at: Date.now() }); setView('map') }}
                onPlay={(id) => setGame({ journeyId: id })} />
            </Suspense>
          ) : view === 'region' && regionPage ? (
            <Suspense fallback={<p className="card muted">Laden…</p>}>
              <RegionPage id={regionPage.id} score={regionPage.score} allTrips={all} dataVersion={dataVersion}
                onBack={() => setView(regionPage.back === 'region' ? 'knowledge' : regionPage.back)}
                onOpenDay={(r) => { setMapFocus(null); setMapRange({ ...r, day: true }); setView('map') }} />
            </Suspense>
          ) : view === 'knowledge' ? (
            <Suspense fallback={<p className="card muted">Laden…</p>}>
              <section className="game-invite">
                <div><h2>Waar was dit?</h2><p>Raad op de kaart waar je eigen foto's en straatbeelden langs je routes gemaakt zijn. Hoe dichterbij, hoe meer punten.</p></div>
                <button className="btn-primary" onClick={() => setGame({})}>Spelen</button>
              </section>
              <section className="game-invite plates-invite">
                <div><h2>Nummerborden</h2><p>Houd bij welke buitenlandse kentekens je zag, tot op de regio (Duitse kentekencodes, Franse departementen…), en vergelijk met vrienden.</p></div>
                <button className="btn-primary" onClick={() => setPlatesOpen(true)}>Invoeren</button>
              </section>
              <KnowledgeView allTrips={all} dataVersion={dataVersion} dark={dark}
                onShowStreets={(code) => { setMapRange(null); setMapFocus({ kind: 'streets', code, at: Date.now() }); setView('map') }}
                onShowKnowledgeMap={() => { setMapRange(null); setMapFocus({ kind: 'knowledge', at: Date.now() }); setView('map') }}
                onOpenRegion={(id, score) => { setRegionPage({ id, score, back: 'knowledge' }); setView('region') }}
                onShowWishes={() => { setMapRange(null); setMapFocus({ kind: 'wishes', at: Date.now() }); setView('map') }}
                onShowPeaks={() => { setMapRange(null); setMapFocus({ kind: 'peaks', at: Date.now() }); setView('map') }}
                onShowMotorways={() => { setMapRange(null); setMapFocus({ kind: 'motorways', at: Date.now() }); setView('map') }} />
            </Suspense>
          ) : view === 'achievements' ? (
            <Suspense fallback={<p className="card muted">Laden…</p>}>
              <AchievementsView allTrips={all} dataVersion={dataVersion} onGo={(go) => {
                if (go === 'knowledge') setView('knowledge')
                else if (go === 'import') setDataOpen(true)
                else if (go === 'trips') setView('stats')
                else { setMapRange(null); setMapFocus({ kind: go, at: Date.now() }); setView('map') }
              }} />
            </Suspense>
          ) : view === 'map' ? (
            <Suspense fallback={<p className="card muted">Kaart laden…</p>}>
              <RoadMatchPanel dataVersion={dataVersion} onBatch={() => setRoadsVersion((v) => v + 1)} />
              {mapRange && (
                <div className="card range-banner">
                  <span>{mapRange.day ? <>📅 <strong>{mapRange.label}</strong> · {mapRange.to - mapRange.from > 86400000 ? 'alles in deze periode' : 'alles van die dag'}</> : <>🧳 Reis naar <strong>{mapRange.label}</strong> · {date(mapRange.from)} – {date(mapRange.to)}</>}</span>
                  <span>
                    {!mapRange.day && <><button className="link small" onClick={() => setView('journeys')}>← Terug naar de reis</button>{' · '}</>}
                    <button className="link small" onClick={() => setMapRange(null)}>Alles tonen</button>
                  </span>
                </div>
              )}
              <MapView focus={mapFocus} fitKey={mapRange ? `${mapRange.from}` : 'all'} roadsVersion={roadsVersion} trips={mapRange ? all.filter((t) => t.start >= mapRange.from && t.start <= mapRange.to) : filtered} allTrips={all} year={filters.year} dark={dark} dataVersion={dataVersion} onChanged={handleChanged} />
            </Suspense>
          ) : filtered.length === 0 ? (
            <p className="card muted">Geen activiteiten met deze filters.</p>
          ) : (
            <>
              <section className="tiles">
                <Tile label="Afstand" value={km(tot.distanceKm)} />
                <Tile label="Tijd onderweg" value={`${fmt0(tot.hours)} uur`} sub={`${fmt1(tot.hours / 24)} dagen`} />
                <Tile label="Verplaatsingen" value={fmt0(tot.count)} sub={`op ${fmt0(tot.activeDays)} dagen`} />
                {tot.elevationM > 0 && <Tile label="Hoogtemeters" value={`${fmt0(tot.elevationM)} m`} sub={`${tot.elevationM / 8849 < 1 ? fmt2(tot.elevationM / 8849) : fmt1(tot.elevationM / 8849)}× de Mount Everest${filtered.some((t) => t.elevationEstimated) ? ' · deels geschat' : ''}`} />}
                <Tile label="CO₂ bespaard" value={`${fmt0(tot.co2SavedKg)} kg`} sub="door te fietsen/lopen i.p.v. de auto" />
                {tot.co2EmittedKg > 0 && <Tile label="CO₂-uitstoot" value={`${fmt0(tot.co2EmittedKg)} kg`} sub="auto, OV, vliegen en boot (schatting)" />}
              </section>

              <section className="tiles">
                {hl.busiest && <Tile small label="Drukste dag" value={km(hl.busiest.km)} sub={new Date(hl.busiest.day).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })} />}
                <Tile small label="Langste reeks" value={`${hl.longestStreak} dagen`} sub="achter elkaar actief" />
                {comparisons(tot.distanceKm).slice(0, 3).map((c) => (
                  <Tile small key={c.label} label="Dat is…" value={`${c.value < 10 ? fmt2(c.value) : fmt0(c.value)}×`} sub={c.label.replace(/^keer /, '')} />
                ))}
              </section>

              <ElevationPanel dataVersion={dataVersion} onBatch={handleChanged} />
              <DistanceOverTime trips={filtered} dark={dark} />
              <div className="two-col">
                <ModeSplit trips={filtered} dark={dark} />
                <WeekHeatmap trips={filtered} dark={dark} />
              </div>
              {filters.year === null && years.length > 1 && <YearComparison trips={filtered} dark={dark} />}
              <RecordsTable trips={filtered} />
              <TripsTable trips={filtered} all={all} onChanged={handleChanged} onEditRoute={(id) => { setMapRange(null); setMapFocus({ kind: 'editRoute', tripId: id, at: Date.now() }); setView('map') }} />
            </>
          )}
        </>
      )}
      <footer className="app-version muted small">Mijn Reizen · versie {__APP_VERSION__}</footer>
    </main>
  )
}

function Tile({ label, value, sub, small }: { label: string; value: string; sub?: string; small?: boolean }) {
  return (
    <div className={`card tile ${small ? 'small' : ''}`}>
      <div className="muted small">{label}</div>
      <div className="tile-value">{value}</div>
      {sub && <div className="muted small">{sub}</div>}
    </div>
  )
}

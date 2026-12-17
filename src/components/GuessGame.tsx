import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { Photo, Trip } from '../types'
import { db } from '../db'
import { useJourneyList } from '../lib/useJourneyList'
import { travelPhotoIds } from '../lib/travelPhotos'
import { forgetThumbUrl, largeUrl } from '../lib/thumbs'
import { BASEMAPS, resolveBasemap } from '../map/styles'
import { useDarkMode } from '../lib/theme'
import { distanceKm, formatDistance, scaleKm, score } from '../game/score'
import { pickPhotos, pointsAlongRoutes, streetImageNear, type StreetImage } from '../game/sources'
import { PanoView } from './PanoView'
import { MODES } from '../modes'
import { fmt0 } from '../lib/format'

maplibregl.setWorkerUrl(new URL(workerUrl, window.location.href).href)

const ROUNDS = 5
const CONSENT = 'mijn-reizen:straatbeeld-toestemming'
const BEST = 'mijn-reizen:waar-was-dit-beste'
const STREET_MODES = new Set(['car', 'cycling', 'walking', 'running', 'transit', 'other'])

type Source = 'photos' | 'street' | 'mix'
type Round =
  | { kind: 'photo'; lat: number; lng: number; t: number; photo: Photo; src?: string }
  | { kind: 'street'; lat: number; lng: number; t: number; img: StreetImage; trip?: Trip }
interface Guess { lat: number; lng: number; km: number; points: number }

const when = (t: number) => new Date(t).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/** "Waar was dit?": raad op de kaart waar een foto of straatbeeld uit je eigen reizen gemaakt is. */
export default function GuessGame({ allTrips, dataVersion, journeyId, onClose }: { allTrips: Trip[]; dataVersion: number; journeyId?: string; onClose: () => void }) {
  const dark = useDarkMode()
  const { journeys, titleOf, photos, home, ready } = useJourneyList(allTrips, dataVersion)
  const [scope, setScope] = useState<string>(journeyId ?? 'all')
  const [source, setSource] = useState<Source>('mix')
  const [consent, setConsent] = useState(() => localStorage.getItem(CONSENT) === 'ja')
  const [phase, setPhase] = useState<'setup' | 'loading' | 'play' | 'reveal' | 'done'>('setup')
  const [status, setStatus] = useState('')
  const [rounds, setRounds] = useState<Round[]>([])
  const [idx, setIdx] = useState(0)
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null)
  const [guesses, setGuesses] = useState<Guess[]>([])
  const [mapBig, setMapBig] = useState(false)

  const journey = journeys.find((j) => j.id === scope)
  const inScope = useMemo(() => {
    const from = journey?.from ?? -Infinity, to = journey?.to ?? Infinity
    const ph = photos.filter((p) => p.takenAt >= from && p.takenAt <= to)
    // Alles: liefst reisfoto's (ver van huis), anders gewoon alle foto's
    const travel = journey ? ph : (() => { const ids = travelPhotoIds(ph); const t = ph.filter((p) => ids.has(p.id)); return t.length >= ROUNDS ? t : ph })()
    const trips = journey ? journey.trips : journeys.length ? journeys.flatMap((j) => j.trips) : allTrips
    return { photos: travel.filter((p) => !p.video && p.hasThumb), trips: trips.filter((t) => !t.virtual && STREET_MODES.has(t.mode)) }
  }, [journey, journeys, photos, allTrips])
  const canPhotos = inScope.photos.length >= 1
  const canStreet = inScope.trips.length >= 1
  const effSource: Source = !canPhotos ? 'street' : !canStreet ? 'photos' : source
  const needsConsent = effSource !== 'photos' && !consent
  const scopeKey = `${scope}|${effSource}`
  const best = Number(JSON.parse(localStorage.getItem(BEST) ?? '{}')[scopeKey] ?? 0)

  // ---------- rondes klaarzetten ----------
  async function start() {
    setPhase('loading'); setStatus('Rondes klaarzetten…')
    const wantStreet = effSource === 'street' ? ROUNDS : effSource === 'mix' ? Math.ceil(ROUNDS / 2) : 0
    // Foto's kiezen, en lege of zwarte voorbeelden (mislukte HEIC-foto's) overslaan en meteen opruimen
    const photoRounds: Round[] = []
    if (effSource !== 'street') {
      setStatus('Foto\'s kiezen…')
      const { isBlankImage } = await import('../lib/decodeImage')
      for (const p of pickPhotos(inScope.photos, ROUNDS * 3)) {
        if (photoRounds.length >= ROUNDS) break
        const src = await largeUrl(p.id)
        const blob = src ? await fetch(src).then((r) => r.blob()).catch(() => undefined) : undefined
        if (!src || !blob || (await isBlankImage(blob))) {
          await Promise.all([db.thumbs.delete(p.id), db.large.delete(p.id), db.photos.update(p.id, { hasThumb: undefined })])
          forgetThumbUrl(p.id)
          continue
        }
        photoRounds.push({ kind: 'photo', lat: p.lat, lng: p.lng, t: p.takenAt, photo: p, src })
      }
    }
    const streetRounds: Round[] = []
    if (wantStreet) {
      // Routes van de ritten: zelf aangepast > over de weg gelegd > eigen GPS
      const ids = inScope.trips.map((t) => t.id)
      const [roads, routes] = await Promise.all([db.roads.bulkGet(ids), db.routes.bulkGet(ids)])
      const tripById = new Map(inScope.trips.map((t) => [t.id, t]))
      const flats = inScope.trips.map((t, i) => ({ tripId: t.id, start: t.start, flat: t.editedRoute ?? (roads[i]?.status === 'ok' ? roads[i]?.coords : undefined) ?? routes[i]?.coords ?? [] }))
        .filter((r) => r.flat.length >= 4)
        // Over de weg (auto, bus) is de kans op een straatbeeld het grootst: die tellen drie keer mee
        .flatMap((r) => (['car', 'transit'].includes(tripById.get(r.tripId)?.mode ?? '') ? [r, r, r] : [r]))
      // Niet vlak bij huis: daar ken je alles al
      const far = (p: { lat: number; lng: number }) => !home || distanceKm(p, home) > 40
      const candidates = pointsAlongRoutes(flats, 150).filter(far)
      const seen = new Set<string>()
      // Steeds drie plekken tegelijk proberen; hoogstens 36 vragen, dan stoppen we (en vullen aan met foto's)
      let asked = 0
      for (let k = 0; k < candidates.length && streetRounds.length < wantStreet && asked < 36; k += 3) {
        const batch = candidates.slice(k, k + 3).filter((c) => !streetRounds.some((r) => distanceKm(r, c) < 1))
        if (!batch.length) continue
        asked += batch.length
        setStatus(`Straatbeelden zoeken langs je routes… ${streetRounds.length} van ${wantStreet}`)
        const found = await Promise.all(batch.map((c) => streetImageNear(c.lng, c.lat, 400).then((img) => ({ c, img })).catch(() => ({ c, img: undefined }))))
        for (const { c, img } of found) {
          if (!img || seen.has(img.id) || streetRounds.length >= wantStreet || streetRounds.some((r) => distanceKm(r, img) < 1)) continue
          seen.add(img.id)
          streetRounds.push({ kind: 'street', lat: img.lat, lng: img.lng, t: c.t, img, trip: tripById.get(c.tripId) })
        }
      }
    }
    // Afwisselen, en aanvullen met foto's als er te weinig straatbeelden zijn
    const out: Round[] = []
    const ph = [...photoRounds], st = [...streetRounds]
    while (out.length < ROUNDS && (ph.length || st.length)) {
      const takeStreet = effSource === 'street' || (effSource === 'mix' && out.length % 2 === 1)
      const next = (takeStreet ? st.shift() ?? ph.shift() : ph.shift() ?? st.shift())!
      out.push(next)
    }
    if (out.length < ROUNDS) setStatus('')
    if (!out.length) { setStatus(effSource === 'photos' ? 'Geen bruikbare foto\'s met een plek gevonden in deze periode. Zijn het HEIC-foto\'s die eerder zwart zijn opgeslagen? Importeer ze dan nog een keer, dan worden ze hersteld.' : 'Geen straatbeelden gevonden langs je routes. Probeer je eigen foto\'s, of een andere reis.'); setPhase('setup'); return }
    // Alle beelden alvast laden, zodat elke ronde meteen in beeld staat (hoogstens 10 seconden wachten)
    setStatus('Beelden laden…')
    const preload = (src?: string) => new Promise<void>((res) => { if (!src) return res(); const im = new Image(); im.onload = im.onerror = () => res(); im.src = src; setTimeout(res, 10000) })
    await Promise.all(out.map((r) => preload(r.kind === 'photo' ? r.src : r.img.url)))
    setRounds(out); setGuesses([]); setIdx(0); setPin(null); setStatus(''); setPhase('play')
  }

  // ---------- de kaart om op te gokken ----------
  const mapEl = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const markers = useRef<maplibregl.Marker[]>([])
  const pinRef = useRef(setPin)
  const phaseRef = useRef(phase)
  useEffect(() => { phaseRef.current = phase })
  const area = useMemo(() => {
    const pts = rounds.map((r) => ({ lat: r.lat, lng: r.lng }))
    if (journey) pts.push(...journey.points.slice(0, 500))
    return pts
  }, [rounds, journey])
  const scale = useMemo(() => scaleKm(area), [area])
  const fitArea = () => {
    const m = map.current
    if (!m || !area.length) return
    const b = area.reduce((acc, p) => acc.extend([p.lng, p.lat]), new maplibregl.LngLatBounds([area[0].lng, area[0].lat], [area[0].lng, area[0].lat]))
    m.fitBounds(b, { padding: 40, maxZoom: 9, duration: 0 })
  }
  useEffect(() => {
    if ((phase !== 'play' && phase !== 'reveal') || map.current || !mapEl.current) return
    const style = BASEMAPS[resolveBasemap('auto', dark)].style
    const m = new maplibregl.Map({ container: mapEl.current, style, center: [5, 50], zoom: 3, attributionControl: { compact: true } })
    m.on('click', (e) => { if (phaseRef.current === 'play') pinRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng }) })
    m.once('load', fitArea)
    map.current = m
  })
  useEffect(() => () => { map.current?.remove(); map.current = null }, [])
  useEffect(() => { const t = setTimeout(() => map.current?.resize(), 250); return () => clearTimeout(t) }, [mapBig, phase])

  // Spelden en de lijn tussen gok en antwoord
  useEffect(() => {
    const m = map.current
    if (!m) return
    for (const mk of markers.current) mk.remove()
    markers.current = []
    const add = (p: { lat: number; lng: number }, cls: string) => {
      const el = document.createElement('div'); el.className = `guess-pin ${cls}`
      markers.current.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(m))
    }
    const line = (coords: [number, number][]) => {
      const data = { type: 'FeatureCollection' as const, features: coords.length ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } }] : [] }
      const src = m.getSource('guess-line') as maplibregl.GeoJSONSource | undefined
      if (src) src.setData(data)
      else if (m.isStyleLoaded()) {
        m.addSource('guess-line', { type: 'geojson', data })
        m.addLayer({ id: 'guess-line', type: 'line', source: 'guess-line', paint: { 'line-color': '#16191d', 'line-width': 2.5, 'line-dasharray': [2, 2] } })
      }
    }
    if (phase === 'play') { if (pin) add(pin, 'mine'); line([]) }
    if (phase === 'reveal') {
      const r = rounds[idx], g = guesses[idx]
      if (r && g) {
        add(g, 'mine'); add(r, 'answer'); line([[g.lng, g.lat], [r.lng, r.lat]])
        const b = new maplibregl.LngLatBounds([g.lng, g.lat], [g.lng, g.lat]).extend([r.lng, r.lat])
        m.fitBounds(b, { padding: 70, maxZoom: 13, duration: 900 })
      }
    }
  }, [pin, phase, idx, rounds, guesses])

  const guess = () => {
    const r = rounds[idx]
    if (!pin || !r) return
    const km = distanceKm(pin, r)
    setGuesses((g) => [...g, { ...pin, km, points: score(km, scale) }])
    setPhase('reveal'); setMapBig(true)
  }
  /** Ronde overslaan (bijv. als het beeld niet laadt): telt als 0 punten */
  const skip = () => {
    const r = rounds[idx]
    if (!r) return
    setGuesses((g) => [...g, { lat: r.lat, lng: r.lng, km: 0, points: 0 }])
    setPhase('reveal'); setMapBig(true)
  }
  const next = () => {
    if (idx + 1 >= rounds.length) {
      const total = guesses.reduce((a, g) => a + g.points, 0)
      const all = JSON.parse(localStorage.getItem(BEST) ?? '{}')
      if (total > (all[scopeKey] ?? 0)) localStorage.setItem(BEST, JSON.stringify({ ...all, [scopeKey]: total }))
      setPhase('done'); return
    }
    setIdx(idx + 1); setPin(null); setMapBig(false); setPhase('play')
    setTimeout(fitArea, 50)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const total = guesses.reduce((a, g) => a + g.points, 0)
  const r = rounds[idx]
  const g = guesses[idx]
  const memory = (x: Round) => {
    const j = journeys.find((jj) => x.t >= jj.from && x.t <= jj.to)
    const trip = x.kind === 'street' ? x.trip : undefined
    return { date: when(x.t), journey: j ? titleOf(j) : undefined, trip: trip ? `${MODES[trip.mode].label.toLowerCase()}: ${trip.name || trip.subtype}` : undefined }
  }

  return (
    <div className="game" role="dialog" aria-modal="true" aria-label="Waar was dit?">
      <header className="game-top">
        <strong>Waar was dit?</strong>
        {(phase === 'play' || phase === 'reveal') && <span className="game-round">Ronde {idx + 1} van {rounds.length} · {fmt0(total)} punten</span>}
        <button className="game-close" onClick={onClose} aria-label="Sluiten">✕</button>
      </header>

      {(phase === 'setup' || phase === 'loading') && (
        <div className="game-setup">
          <h2>Waar was dit?</h2>
          <p>Je krijgt {ROUNDS} beelden uit je eigen reizen. Zet een speld op de kaart waar je denkt dat het was: hoe dichterbij, hoe meer punten (maximaal 5.000 per ronde).</p>
          <label>Welke reizen
            <select value={scope} onChange={(e) => setScope(e.target.value)} disabled={phase === 'loading'}>
              <option value="all">Al mijn reizen</option>
              {journeys.map((j) => <option key={j.id} value={j.id}>{titleOf(j)} ({new Date(j.from).getFullYear()})</option>)}
            </select>
          </label>
          <fieldset disabled={phase === 'loading'}>
            <legend>Beelden</legend>
            <label><input type="radio" checked={effSource === 'mix'} disabled={!canPhotos || !canStreet} onChange={() => setSource('mix')} /> Afwisselend mijn foto's en straatbeelden</label>
            <label><input type="radio" checked={effSource === 'photos'} disabled={!canPhotos} onChange={() => setSource('photos')} /> Alleen mijn eigen foto's {canPhotos ? <span className="muted">({fmt0(inScope.photos.length)})</span> : <span className="muted">(geen foto's met een plek)</span>}</label>
            <label><input type="radio" checked={effSource === 'street'} disabled={!canStreet} onChange={() => setSource('street')} /> Alleen straatbeelden van waar ik reed of liep</label>
          </fieldset>
          {effSource !== 'photos' && (
            <label className="small game-consent">
              <input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); localStorage.setItem(CONSENT, e.target.checked ? 'ja' : 'nee') }} />
              {' '}De app mag straatbeelden opvragen bij Panoramax, een open Europese verzameling straatfoto's. Daarvoor gaan losse punten langs je routes naar hun server (niet je ritten, namen of data).
            </label>
          )}
          {status && <p className="game-status" role="status">{phase === 'loading' && <span className="spinner" aria-hidden />}{status}</p>}
          <div className="game-actions">
            <button className="btn-primary" disabled={!ready || phase === 'loading' || needsConsent || (!canPhotos && !canStreet)} onClick={start}>Start</button>
            {best > 0 && <span className="muted small">Je beste score hier: {fmt0(best)} van {fmt0(ROUNDS * 5000)}</span>}
          </div>
          {!ready && <p className="muted small">Je reizen worden geladen…</p>}
        </div>
      )}

      {(phase === 'play' || phase === 'reveal') && r && (
        <div className={`game-stage ${mapBig ? 'map-big' : ''}`}>
          <div className="game-view">
            {r.kind === 'photo'
              ? <PanoView key={r.photo.id} src={r.src} pano={false} alt="Een van je foto's" onSkip={skip} />
              : <PanoView key={r.img.id} src={r.img.url} pano={r.img.pano} alt="Straatbeeld" onSkip={skip} />}
            {r.kind === 'street' && <div className="game-credit small">Beeld: Panoramax{r.img.by ? ` · ${r.img.by}` : ''} · CC BY-SA 4.0</div>}
          </div>
          <div className="game-map">
            <div ref={mapEl} className="game-map-canvas" />
            {phase === 'play' && (
              <div className="game-map-bar">
                <button className="btn-text" onClick={() => setMapBig(!mapBig)}>{mapBig ? 'Kaart kleiner' : 'Kaart groter'}</button>
                <button className="btn-text" onClick={skip}>Overslaan</button>
                <button className="btn-primary" disabled={!pin} onClick={guess}>{pin ? 'Raad' : 'Zet een speld op de kaart'}</button>
              </div>
            )}
          </div>
          {phase === 'reveal' && g && (() => {
            const mem = memory(r)
            return (
              <div className="game-reveal">
                <div className="game-points"><strong>{fmt0(g.points)}</strong> punten</div>
                <p>Je zat er <strong>{formatDistance(g.km)}</strong> naast.</p>
                <p className="game-memory">{r.kind === 'photo' ? 'Deze foto maakte je' : 'Hier kwam je langs'} op {mem.date}{mem.journey ? `, tijdens „${mem.journey}”` : ''}.{mem.trip ? ` (${mem.trip})` : ''}</p>
                <button className="btn-primary" onClick={next}>{idx + 1 >= rounds.length ? 'Naar de uitslag' : 'Volgende ronde'}</button>
              </div>
            )
          })()}
        </div>
      )}

      {phase === 'done' && (
        <div className="game-setup game-done">
          <h2>{fmt0(total)} <span className="muted">van {fmt0(rounds.length * 5000)} punten</span></h2>
          {rounds.length < ROUNDS && <p className="muted small">Er waren maar {rounds.length} beelden te vinden in deze reis. Met meer foto's, of straatbeelden erbij, worden het {ROUNDS} rondes.</p>}
          <p>{total >= rounds.length * 4000 ? 'Je kent je reizen op je duimpje.' : total >= rounds.length * 2500 ? 'Mooi: de meeste plekken herkende je.' : 'Sommige plekken waren lastig. Nog een keer?'}{total >= best && total > 0 ? ' Nieuwe beste score!' : ''}</p>
          <ol className="game-results">
            {rounds.map((x, i) => (
              <li key={i}><span>{x.kind === 'photo' ? 'Foto' : 'Straatbeeld'} · {memory(x).date}</span><span>{formatDistance(guesses[i]?.km ?? 0)}</span><strong>{fmt0(guesses[i]?.points ?? 0)}</strong></li>
            ))}
          </ol>
          <div className="game-actions">
            <button className="btn-primary" onClick={() => { map.current?.remove(); map.current = null; setPhase('setup') }}>Nog een keer</button>
            <button className="btn-text" onClick={onClose}>Sluiten</button>
          </div>
        </div>
      )}
    </div>
  )
}

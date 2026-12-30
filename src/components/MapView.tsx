import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, GeoJSONSource, LngLatBoundsLike } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { Feature, FeatureCollection, LineString, Point } from 'geojson'
import { RegionInfoSheet } from './RegionInfo'
import type { InfoTarget } from '../lib/regionInfo'
import { db } from '../db'
import type { JournalStep, MapsItem, Mode, Photo, Trip, Visit, Wish } from '../types'
import { fillThumbs } from '../lib/thumbs'
import { aggregatePlaces } from '../lib/places'
import { useAchievementData, useKnowledge, usePeaks, useRoadCoverage } from '../achievements/useAchievementData'
import { guessHome } from '../journeys'
import { levelOf } from '../knowledge/score'
import type { StreetArea } from '../knowledge/streets'
import { tileToLngLat } from '../achievements/points'
import { GROUP_NAMES } from '../achievements/regions'
import { stationStats } from '../ov'
import { loadEuropeRailNetwork, loadRailNetwork, needsEuropeRail, railRoutesFor, wantsRail } from '../lib/rail'
import { cleanFlat } from '../lib/pathclean'
import { MODES, MODE_ORDER } from '../modes'
import { flatten, greatCircle, simplify, unflatten } from '../lib/geo'
import { insertIndex, pickWaypoints, splitAt } from '../lib/routeEdit'
import { date, duration, fmt0, km } from '../lib/format'
import { BASEMAPS, DEM_SOURCE, resolveBasemap, type Basemap } from '../map/styles'
import { loadDetailShapes, type DetailShapes } from '../map/regionDetail'
import { esc, fogPolygon, PLACE_TYPES, photoStrip, photosDuring, yearColorExpression, YEAR_RAMP_CSS } from '../map/helpers'
import { MapControls, type ColorMode, type Layers } from './MapControls'
import { DrawPanel, type DrawState } from './DrawPanel'
import { TripEditor } from './TripEditor'
import { createRoot } from 'react-dom/client'
import { flightArcs } from '../map/arcs'
import { clearReplay, dimRoutes, playSegment, startReplay, type ReplayLeg, type ReplayStats } from '../map/replay'
import { StoryCard } from './StoryCard'
import { buildStory, routeHop, type StoryMoment } from '../map/story'
import { ElevationProfile } from './ElevationProfile'
import { deleteManualTrip, lineLengthM, saveManualTrip, segment } from '../lib/manualRoutes'
import { ROAD_VERSION, hasConsent, longestSegmentM, PROFILES, setConsent } from '../lib/roads'

// MapLibre zoekt zijn achtergrondproces (worker) normaal naast zijn eigen bestand;
// na het bundelen staat dat elders, dus we vertellen waar het staat.
maplibregl.setWorkerUrl(new URL(workerUrl, window.location.href).href)

interface Props {
  trips: Trip[]
  /** Alle verplaatsingen (zonder filters), voor gebieden, tegels en de kraskaart. */
  allTrips: Trip[]
  year: number | null
  dark: boolean
  dataVersion: number
  /** Verandert als er ritten op de weg zijn gelegd. */
  roadsVersion?: number
  /** Na het intekenen of verwijderen van een rit: alles opnieuw laden. */
  onChanged?: () => Promise<void>
  /** Verandert als er op een andere selectie (bijv. één reis) moet worden ingezoomd. */
  fitKey?: string
  /** Vanuit het tabblad Kennis: een laag aanzetten en erheen gaan */
  focus?: { kind: 'streets'; code: string; at: number } | { kind: 'knowledge' | 'motorways' | 'peaks' | 'wishes' | 'tiles' | 'regions'; at: number } | { kind: 'relive'; from: number; to: number; label: string; at: number } | { kind: 'editRoute'; tripId: string; at: number } | null
}

const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }

/** Instellingen van de kaart onthouden tussen bezoeken. */
const SETTINGS_KEY = 'mijn-reizen:kaart'
interface Settings { basemap: Basemap; globe: boolean; terrain: boolean; arcs: boolean; color: ColorMode; layers: Layers }
const DEFAULT_SETTINGS: Settings = {
  basemap: 'auto', globe: false, terrain: false, arcs: true, color: 'mode',
  layers: { routes: true, places: true, photos: true, stations: true, heat: false, regions: false, tiles: false, fog: false, unmatched: false, maps: false, knowledge: false, streets: false, motorways: false, steps: true, peaks: false, wishes: true },
}
function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>
    return { ...DEFAULT_SETTINGS, ...s, layers: { ...DEFAULT_SETTINGS.layers, ...s.layers } }
  } catch { return DEFAULT_SETTINGS }
}

const TOUCH = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

/** Knop "volledig scherm" voor browsers zonder echte schermvullende modus (iPhone): vult het venster. */
class PseudoFullscreen implements maplibregl.IControl {
  private el?: HTMLDivElement
  private target: () => HTMLElement | null
  constructor(target: () => HTMLElement | null) { this.target = target }
  onAdd(m: maplibregl.Map) {
    this.el = document.createElement('div')
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group'
    const b = document.createElement('button')
    b.type = 'button'; b.className = 'maplibregl-ctrl-fullscreen'; b.title = 'Volledig scherm'
    b.innerHTML = '<span class="maplibregl-ctrl-icon" aria-hidden="true"></span>'
    b.onclick = () => {
      const t = this.target()
      if (!t) return
      const on = t.classList.toggle('pseudo-fs')
      document.body.classList.toggle('no-scroll', on)
      b.className = on ? 'maplibregl-ctrl-shrink' : 'maplibregl-ctrl-fullscreen'
      setTimeout(() => m.resize(), 50)
    }
    this.el.appendChild(b)
    return this.el
  }
  onRemove() { this.el?.remove() }
}

// Omgerekende lijnen per routebestand bewaren: bij een ander filter hoeft niet alles opnieuw.
const geomCache = new WeakMap<number[], { coords: [number, number][]; longest: number }>()

/** Knop in een pop-up die het venster met informatie over het gebied opent */
const infoButton = (t: InfoTarget) => `<div><button class="link small popup-info" data-info="${esc(JSON.stringify(t))}">ℹ️ Over ${esc(t.name)}</button></div>`

type KnowLevel = 'auto' | 'land' | 'regio' | 'gem'
const KNOW_LEVEL_KEY = 'mijn-reizen:kennis-niveau'
const KNOW_LEVELS: [KnowLevel, string][] = [['auto', 'Automatisch'], ['land', 'Landen'], ['regio', "Regio's en provincies"], ['gem', 'Gemeenten']]

export default function MapView({ trips, allTrips, year, dark, dataVersion, roadsVersion = 0, onChanged, fitKey, focus }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const { layers, color, globe, terrain, arcs } = settings
  const update = (s: Partial<Settings>) => setSettings((cur) => {
    const next = { ...cur, ...s, layers: { ...cur.layers, ...s.layers } }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
    return next
  })
  const basemap = resolveBasemap(settings.basemap, dark)
  const darkBase = BASEMAPS[basemap].dark

  const [routes, setRoutes] = useState<Map<string, number[]> | null>(null)
  const [roads, setRoads] = useState<Map<string, number[]>>(new Map())
  /** Ritten waarvoor na alle pogingen geen weg is gevonden */
  const [noRoad, setNoRoad] = useState<Set<string>>(new Set())
  const [visits, setVisits] = useState<Visit[]>([])
  const [photos, setPhotos] = useState<Photo[]>([])
  const [mapsItems, setMapsItems] = useState<MapsItem[]>([])
  const [styleReady, setStyleReady] = useState(0)
  const fitted = useRef(false)
  const lastFitKey = useRef(fitKey)
  // ---------- ritten intekenen ----------
  const [draw, setDraw] = useState<DrawState | null>(null)
  const [drawConsent, setDrawConsent] = useState(hasConsent)
  const drawRef = useRef<DrawState | null>(null)
  const onChangedRef = useRef(onChanged)
  const allTripsRef = useRef(allTrips)
  useEffect(() => { drawRef.current = draw; onChangedRef.current = onChanged; allTripsRef.current = allTrips }, [draw, onChanged, allTrips])
  // Tijdens het intekenen: snel twee keer tikken zet twee punten, in plaats van in te zoomen
  const drawing = !!draw
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (drawing) m.doubleClickZoom.disable(); else m.doubleClickZoom.enable()
    // Andere routes even op de achtergrond, zodat je ziet wat je tekent of aanpast
    if (m.getLayer('routes-solid')) dimRoutes(m, drawing)
  }, [drawing])
  const drawLine = useMemo<[number, number][]>(() => {
    if (!draw || !draw.points.length) return []
    const out: [number, number][] = [draw.points[0]]
    for (let i = 1; i < draw.points.length; i++) out.push(...(draw.segments[i] ?? [draw.points[i - 1], draw.points[i]]).slice(1))
    return out
  }, [draw])
  const drawBusy = !!draw && draw.points.slice(1).some((_, i) => !draw.segments[i + 1])
  /** Stukje lijn naar punt `i` (opnieuw) zoeken en invullen, als dat punt er dan nog is. */
  const routeTo = (d: DrawState, i: number) => {
    const a = d.points[i - 1], b = d.points[i]
    segment(d.mode, a, b, d.follow && (d.mode === 'train' || d.mode === 'water' || hasConsent())).then((line) =>
      setDraw((cur) => {
        if (!cur || cur.points[i] !== b || cur.points[i - 1] !== a || cur.mode !== d.mode || cur.follow !== d.follow) return cur
        const segments = [...cur.segments]
        segments[i] = line
        return { ...cur, segments }
      }))
  }
  const addPointRef = useRef<(p: [number, number]) => void>(() => {})
  const movePointRef = useRef<(i: number, p: [number, number]) => void>(() => {})
  useEffect(() => {
    // Buiten de state-update om: zo wordt elk stukje route maar één keer opgevraagd
    addPointRef.current = (p) => {
      const cur = drawRef.current
      if (!cur) return
      if (cur.edit && cur.points.length >= 2) {
        // Route aanpassen: een tussenpunt op de goede plek invoegen; alleen de stukken eromheen opnieuw
        const i = insertIndex(cur.points, p)
        const points = [...cur.points.slice(0, i), p, ...cur.points.slice(i)]
        const segments = [...cur.segments]
        if (i === 0) { segments.splice(1, 0, undefined) } else if (i === cur.points.length) { segments.push(undefined) } else { segments.splice(i, 1, undefined, undefined) }
        const next = { ...cur, points, segments, selected: undefined, changed: true }
        drawRef.current = next
        setDraw(next)
        for (const k of [i, i + 1]) if (k >= 1 && k < points.length && !segments[k]) routeTo(next, k)
        return
      }
      const next = { ...cur, points: [...cur.points, p], segments: [...cur.segments, undefined] }
      drawRef.current = next
      setDraw(next)
      if (next.points.length > 1) routeTo(next, next.points.length - 1)
    }
    movePointRef.current = (j, p) => {
      const cur = drawRef.current
      if (!cur || !cur.points[j]) return
      const points = cur.points.map((x, k) => (k === j ? p : x))
      const segments = cur.segments.map((x, k) => (k === j || k === j + 1 ? undefined : x))
      const next = { ...cur, points, segments, changed: true }
      drawRef.current = next
      setDraw(next)
      for (const k of [j, j + 1]) if (k >= 1 && k < points.length) routeTo(next, k)
    }
  })
  const [notice, setNotice] = useState<string | null>(null)
  // Meldingen verdwijnen na een paar seconden vanzelf
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 10000); return () => clearTimeout(t) }, [notice])
  const startDrawing = () => {
    const now = new Date()
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset())
    setDraw({ points: [], segments: [], mode: 'car', follow: true, name: '', when: now.toISOString().slice(0, 16), returnTrip: false })
  }
  const changeDraw = (p: Partial<DrawState>) => {
    const cur = drawRef.current
    if (!cur) return
    const next = { ...cur, ...p }
    // Ander vervoer of wel/niet wegen volgen: alle stukken opnieuw
    const reroute = (p.mode && p.mode !== cur.mode) || (p.follow !== undefined && p.follow !== cur.follow)
    if (reroute) next.segments = next.points.map(() => undefined)
    drawRef.current = next
    setDraw(next)
    if (reroute) for (let i = 1; i < next.points.length; i++) routeTo(next, i)
  }
  /** Het gekozen punt weghalen; de stukken ervoor en erna worden één nieuw stuk. */
  const removeSelected = () => {
    const cur = drawRef.current
    if (!cur || cur.selected === undefined || cur.points.length <= 2) return
    const j = cur.selected
    const points = cur.points.filter((_, k) => k !== j)
    const segments = [...cur.segments]
    if (j === 0) { segments.splice(1, 1); segments[0] = undefined } else if (j === cur.points.length - 1) { segments.splice(j, 1) } else { segments.splice(j, 2, undefined) }
    const next = { ...cur, points, segments, selected: undefined, changed: true }
    drawRef.current = next
    setDraw(next)
    if (j > 0 && j < points.length) routeTo(next, j)
  }
  /** Route van een bestaande rit aanpassen: punten om te slepen, de rest van de lijn blijft zoals hij was. */
  const startRouteEdit = (t: Trip, coords: [number, number][]) => {
    if (coords.length < 2) return
    const idx = pickWaypoints(coords, 14)
    const parts = splitAt(coords, idx)
    setDraw({ points: idx.map((i) => coords[i]), segments: parts.map((p, i) => (i ? p : undefined)), mode: t.mode, follow: true, name: t.name || t.subtype, when: '', returnTrip: false,
      edit: { tripId: t.id, manual: t.source === 'manual', hadRoute: !!t.editedRoute } })
    map.current?.fitBounds(coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0])), { padding: 80, maxZoom: 15, duration: 800 })
  }
  const editRouteRef = useRef(startRouteEdit)
  useEffect(() => { editRouteRef.current = startRouteEdit })
  const saveRouteEdit = async () => {
    const cur = drawRef.current
    if (!cur?.edit || drawLine.length < 2) return
    setDraw({ ...cur, saving: true })
    const line = simplify(drawLine, 0.00002) as [number, number][]
    const meters = Math.round(lineLengthM(line))
    if (cur.edit.manual) {
      await db.transaction('rw', db.trips, db.routes, async () => {
        await db.routes.put({ tripId: cur.edit!.tripId, source: 'manual', coords: flatten(line) })
        const t = await db.trips.get(cur.edit!.tripId)
        if (t) await db.trips.put({ ...t, distanceM: meters, startLng: line[0][0], startLat: line[0][1], endLng: line[line.length - 1][0], endLat: line[line.length - 1][1] })
      })
    } else {
      const { saveEdit } = await import('../lib/edits')
      await saveEdit(cur.edit.tripId, { route: flatten(line), distanceM: meters })
    }
    setDraw(null)
    await onChanged?.()
  }
  const resetRouteEdit = async () => {
    const cur = drawRef.current
    if (!cur?.edit) return
    const { saveEdit } = await import('../lib/edits')
    await saveEdit(cur.edit.tripId, { route: undefined, distanceM: undefined })
    setDraw(null)
    await onChanged?.()
  }
  const saveDrawing = async () => {
    if (draw?.edit) return saveRouteEdit()
    if (!draw || draw.points.length < 2) return
    setDraw({ ...draw, saving: true })
    const start = draw.when ? new Date(draw.when).getTime() : Date.now()
    const line = drawLine
    await saveManualTrip({ line, mode: draw.mode, start, name: draw.name.trim() || `${MODES[draw.mode].label} (ingetekend)`, returnTrip: draw.returnTrip })
    setDraw(null)
    await onChanged?.()
    // Even naar de nieuwe rit, zodat je hem meteen ziet
    if (map.current && line.length > 1) {
      const b = line.reduce((acc, c) => acc.extend(c), new maplibregl.LngLatBounds(line[0], line[0]))
      map.current.fitBounds(b, { padding: 60, maxZoom: 14, duration: 900 })
    }
    // Valt hij buiten het gekozen jaar, zeg dat dan
    if (year !== null && new Date(start).getFullYear() !== year) setNotice(`Opgeslagen, maar de rit valt in ${new Date(start).getFullYear()} en je kijkt nu naar ${year}. Kies "Alle jaren" om hem te zien.`)
  }

  /** Na een stijlwissel moeten alle gegevens opnieuw in de (nieuwe) bronnen. */
  const dataDirty = useRef(true)
  const lastData = useRef<Record<string, unknown>>({})
  const ach = useAchievementData(allTrips, dataVersion, layers.regions || layers.tiles || layers.fog || layers.knowledge || layers.wishes)
  // Gebiedskennis (alleen uitrekenen als de laag aan staat)
  const knowHome = useMemo(() => ach.data ? ach.data.extremes.home ?? guessHome(allTrips, ach.data.points) : undefined, [ach.data, allTrips])
  const know = useKnowledge(allTrips, dataVersion, knowHome, layers.knowledge && !!ach.data)
  // Hoogteprofiel van één tocht
  const [profileOf, setProfileOf] = useState<{ trip: Trip; coords: [number, number][] } | null>(null)
  const profileRef = useRef<(t: Trip) => void>(() => {})
  // Beklommen toppen
  const peaksData = usePeaks(allTrips, dataVersion, layers.peaks || focus?.kind === 'peaks' || !!profileOf)
  const peakPoints = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: (layers.peaks ? peaksData.data?.summits ?? [] : []).map((p, i) => ({ type: 'Feature' as const, properties: { i, ele: p.ele ?? 0 }, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] } })),
  }), [peaksData.data, layers.peaks])
  const peaksRef = useRef(peaksData.data)
  useEffect(() => { peaksRef.current = peaksData.data }, [peaksData.data])
  // Verlanglijst
  const [wishes, setWishes] = useState<Wish[]>([])
  useEffect(() => { db.wishes.toArray().then(setWishes).catch(() => {}) }, [dataVersion, focus])
  const wishPoints = useMemo<FeatureCollection>(() => {
    const pts = ach.data?.points
    return {
      type: 'FeatureCollection',
      features: wishes.map((w, i) => {
        const done = pts ? pts.some((p) => Math.abs(p.lat - w.lat) < 0.009 && Math.abs(p.lng - w.lng) < 0.014) : false
        return { type: 'Feature' as const, properties: { i, done }, geometry: { type: 'Point' as const, coordinates: [w.lng, w.lat] } }
      }),
    }
  }, [wishes, ach.data])
  const wishesRef = useRef(wishes)
  useEffect(() => { wishesRef.current = wishes }, [wishes])
  // Polarsteps-stappen
  const [steps, setSteps] = useState<JournalStep[]>([])
  useEffect(() => { db.steps.orderBy('start').toArray().then(setSteps).catch(() => {}) }, [dataVersion])
  const stepPoints = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: steps.filter((st) => year === null || new Date(st.start).getFullYear() === year)
      .map((st, i) => ({ type: 'Feature' as const, properties: { i: steps.indexOf(st), text: st.description ? 1 : 0, n: i }, geometry: { type: 'Point' as const, coordinates: [st.lng, st.lat] } })),
  }), [steps, year])
  const stepsRef = useRef(steps)
  useEffect(() => { stepsRef.current = steps }, [steps])
  // Snelwegen en N-wegen
  const roadCov = useRoadCoverage(allTrips, dataVersion, layers.motorways || focus?.kind === 'motorways')
  const motorwayShapes = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: (layers.motorways ? roadCov.data?.lines ?? [] : []).map((l) => ({ type: 'Feature' as const, properties: { n: l.n, seen: l.seen, a: l.n[0] === 'A' }, geometry: { type: 'LineString' as const, coordinates: unflatten(l.c) } })),
  }), [roadCov.data, layers.motorways])
  const roadCovRef = useRef(roadCov.data)
  useEffect(() => { roadCovRef.current = roadCov.data }, [roadCov.data])
  // Ontdekte straten uit de database (de worker rekent ze uit op het tabblad Kennis)
  const [streetAreas, setStreetAreas] = useState<StreetArea[]>([])
  useEffect(() => {
    if (!layers.streets && focus?.kind !== 'streets') return
    let cancelled = false
    db.streets.toArray().then((s) => { if (!cancelled) setStreetAreas(s) })
    return () => { cancelled = true }
  }, [layers.streets, focus, dataVersion])
  const streetShapes = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: streetAreas.flatMap((a) => [
      ...(a.openLines ?? []).map((l) => ({ type: 'Feature' as const, properties: { seen: false }, geometry: { type: 'LineString' as const, coordinates: unflatten(l) } })),
      ...(a.seenLines ?? []).map((l) => ({ type: 'Feature' as const, properties: { seen: true }, geometry: { type: 'LineString' as const, coordinates: unflatten(l) } })),
    ]),
  }), [streetAreas])
  // Vanuit Kennis: laag aan, routes even uit (anders zie je de laag niet) en erheen
  const lastFocus = useRef(0)
  const pendingFit = useRef<LngLatBoundsLike | null>(null)
  useEffect(() => {
    if (!focus || focus.at === lastFocus.current) return
    lastFocus.current = focus.at
    if (focus.kind === 'relive' || focus.kind === 'editRoute') return
    const on = focus.kind === 'streets' ? { streets: true, routes: false } : focus.kind === 'motorways' ? { motorways: true, routes: false } : focus.kind === 'peaks' ? { peaks: true } : focus.kind === 'wishes' ? { wishes: true } : focus.kind === 'tiles' ? { tiles: true } : focus.kind === 'regions' ? { regions: true } : { knowledge: true, routes: false }
    const kind = focus.kind
    queueMicrotask(() => {
    setSettings((cur) => {
      const next = { ...cur, layers: { ...cur.layers, ...on } }
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
      return next
    })
    setNotice(focus.kind === 'streets'
      ? 'Oranje = straten die je al zag, grijs = nog te ontdekken. Je routes staan even uit; zet ze terug via ☰ Kaart → Routes.'
      : focus.kind === 'wishes'
        ? 'Oranje = op je verlanglijst, groen = daar ben je al geweest.'
        : focus.kind === 'peaks'
        ? 'Bruine stippen = bergtoppen waar je tochten langs kwamen. Tik op een top voor de naam en hoogte.'
        : focus.kind === 'motorways'
        ? 'Rood = snelwegen die je reed, geel = N-wegen die je reed, grijs = nog te rijden. Tik op een weg voor het percentage. Je routes staan even uit.'
        : 'Hoe donkerder, hoe beter je een gebied kent. Tik op een gebied voor de score. Je routes staan even uit; zet ze terug via ☰ Kaart → Routes.')
    void kind
    })
    pendingFit.current = null
  }, [focus])


  // ---------- gegevens laden ----------
  useEffect(() => {
    let cancelled = false
    Promise.all([db.routes.toArray(), db.visits.toArray(), db.photos.orderBy('takenAt').toArray(), db.maps.toArray()]).then(([r, v, ph, mi]) => {
      if (cancelled) return
      setMapsItems(mi.filter((i) => i.lat != null && i.kind !== 'use' && i.kind !== 'explore'))
      // Google-punten opschonen (uitschieters), ook voor eerder geïmporteerde gegevens
      setRoutes(new Map(r.map((x) => [x.tripId, x.source === 'google' ? cleanFlat(x.coords) : x.coords])))
      setVisits(v)
      setPhotos(ph)
    })
    return () => { cancelled = true }
  }, [dataVersion])

  // Ritten die over echte wegen zijn gelegd
  useEffect(() => {
    let cancelled = false
    db.roads.toArray().then((r) => {
      if (cancelled) return
      setRoads(new Map(r.filter((x) => x.status === 'ok' && x.coords).map((x) => [x.tripId, x.coords!])))
      setNoRoad(new Set(r.filter((x) => x.status === 'failed' && (x.v ?? 1) >= ROAD_VERSION).map((x) => x.tripId)))
    })
    return () => { cancelled = true }
  }, [dataVersion, roadsVersion])

  // NS-reizen over het echte spoor (spoornet wordt alleen geladen als er OV-reizen zijn).
  const [railRoutes, setRailRoutes] = useState<Map<string, number[]>>(new Map())
  useEffect(() => {
    if (!allTrips.some(wantsRail)) return
    let cancelled = false
    Promise.all([
      loadRailNetwork(),
      allTrips.some(needsEuropeRail) ? loadEuropeRailNetwork().catch(() => undefined) : Promise.resolve(undefined),
    ]).then(([net, europe]) => { if (!cancelled) setRailRoutes(railRoutesFor(allTrips, net, europe)) }).catch(() => {})
    return () => { cancelled = true }
  }, [allTrips])

  // Bootritten met alleen een begin- en eindpunt (bijv. uit Google Tijdlijn): over het water in plaats van een rechte lijn
  const [waterRoutes, setWaterRoutes] = useState<Map<string, number[]>>(new Map())
  useEffect(() => {
    if (!routes) return
    const todo = allTrips.filter((t) => t.mode === 'water' && !t.virtual && t.source !== 'manual' && t.startLat != null && t.endLat != null && (routes.get(t.id)?.length ?? 0) <= 4).slice(0, 300)
    if (!todo.length) return
    let cancelled = false
    import('../lib/seaRoute').then(async ({ waterRoute }) => {
      const out = new Map<string, number[]>()
      for (const t of todo) {
        if (cancelled) return
        const r = await waterRoute([t.startLng!, t.startLat!], [t.endLng!, t.endLat!]).catch(() => undefined)
        if (r) out.set(t.id, r.flat())
      }
      if (!cancelled && out.size) setWaterRoutes(out)
    })
    return () => { cancelled = true }
  }, [allTrips, routes])

  const tripById = useMemo(() => new Map(trips.map((t) => [t.id, t])), [trips])

  // ---------- routes ----------
  const { lines, hiddenUnmatched } = useMemo(() => {
    const features: FeatureCollection<LineString>['features'] = []
    const hiddenIds: string[] = []
    if (!routes) return { lines: { type: 'FeatureCollection', features } as FeatureCollection<LineString>, hiddenUnmatched: 0 }
    // Eerst "overig", dan omgekeerde vaste volgorde, zodat fiets/lopen bovenop liggen.
    const order = new Map([...MODE_ORDER].reverse().map((m, i) => [m, i]))
    const sorted = [...trips].filter((t) => !t.virtual).sort((a, b) => order.get(a.mode)! - order.get(b.mode)! || a.start - b.start)
    const roadsWanted = hasConsent()
    for (const t of sorted) {
      // Volgorde: over de weg gelegd → over het spoor (treinen) → eigen GPS-punten
      const road = roads.get(t.id)
      const flat = t.editedRoute ?? road ?? (t.mode === 'train' ? railRoutes.get(t.id) : undefined) ?? waterRoutes.get(t.id) ?? routes.get(t.id) ?? railRoutes.get(t.id)
      let cached = flat ? geomCache.get(flat) : undefined
      if (flat && !cached) {
        const c = unflatten(flat)
        cached = { coords: c, longest: longestSegmentM(c) }
        geomCache.set(flat, cached)
      }
      let coords: [number, number][] | undefined = cached?.coords
      let estimated = false
      if (!coords && t.startLat != null && t.endLat != null) {
        coords = [[t.startLng!, t.startLat], [t.endLng!, t.endLat!]]
        estimated = true
      }
      if (!coords || coords.length < 2) continue
      // Geen weg gevonden, of (vangnet) een rit over land zonder weg en zonder eigen GPS met een recht stuk
      // van kilometers: rommelige lijn. Verbergen (als je wegen laat zoeken), tenzij "Ritten zonder weg" aan staat.
      const overLand = !!PROFILES[t.mode] && t.source !== 'strava' && t.source !== 'komoot' && t.source !== 'demo'
      // Zelf ingetekend of zelf aangevinkt (Google Maps): die lijn klopt, nooit verbergen
      const userMade = t.source === 'manual' || t.source === 'maps' || !!t.editedRoute
      const unmatched = !userMade && (noRoad.has(t.id) || (roadsWanted && overLand && !road && (cached?.longest ?? longestSegmentM(coords)) > 3000))
      if (unmatched && !layers.unmatched) { hiddenIds.push(t.id); continue }
      if (t.mode === 'flight') {
        const [a, b] = [coords[0], coords[coords.length - 1]]
        coords = greatCircle(a[0], a[1], b[0], b[1])
      }
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: {
          id: t.id, mode: t.mode, t: t.start, year: new Date(t.start).getFullYear(),
          color: MODES[t.mode].color[darkBase ? 'dark' : 'light'],
          dashed: t.mode === 'flight' || estimated || unmatched,
        },
      })
    }
    return { lines: { type: 'FeatureCollection', features } as FeatureCollection<LineString>, hiddenUnmatched: hiddenIds.length }
  }, [trips, routes, roads, noRoad, layers.unmatched, railRoutes, waterRoutes, darkBase])

  const years = useMemo(() => {
    const ys = lines.features.map((f) => f.properties!.year as number)
    return ys.length ? { min: Math.min(...ys), max: Math.max(...ys) } : { min: 0, max: 0 }
  }, [lines])

  // ---------- tijdlijn ----------
  const timeline = useMemo(() => {
    const ts = lines.features.map((f) => f.properties!.t as number).sort((a, b) => a - b)
    return ts.length ? { min: ts[0], max: ts[ts.length - 1] } : null
  }, [lines])
  // Het gekozen moment hoort bij één tijdlijn; verandert die (ander jaar gekozen), dan weer "alles".
  const tlKey = timeline ? `${timeline.min}-${timeline.max}` : ''
  const [timeState, setTimeState] = useState<{ key: string; end: number | null; playing: boolean }>({ key: '', end: null, playing: false })
  const timeEnd = timeState.key === tlKey ? timeState.end : null
  const playing = timeState.key === tlKey && timeState.playing
  const setTimeEnd = (end: number | null) => setTimeState((s) => ({ key: tlKey, end, playing: s.key === tlKey && s.playing }))
  const setPlaying = (p: boolean) => setTimeState((s) => ({ key: tlKey, end: s.key === tlKey ? s.end : null, playing: p }))
  useEffect(() => {
    if (!playing || !timeline) return
    const step = (timeline.max - timeline.min) / 360 // ±15 seconden voor alles
    const id = setInterval(() => {
      setTimeState((s) => {
        const next = (s.end ?? timeline.min) + step
        return next >= timeline.max ? { ...s, end: null, playing: false } : { ...s, end: next }
      })
    }, 40)
    return () => clearInterval(id)
  }, [playing, timeline])
  const kmUntil = useMemo(() => {
    if (timeEnd === null) return undefined
    return trips.reduce((s, t) => (t.start <= timeEnd && !t.virtual ? s + t.distanceM / 1000 : s), 0)
  }, [trips, timeEnd])

  // ---------- plekken, foto's, stations ----------
  const places = useMemo(() => aggregatePlaces(year === null ? visits : visits.filter((v) => new Date(v.start).getFullYear() === year)), [visits, year])
  const placePoints = useMemo<FeatureCollection<Point>>(() => ({
    type: 'FeatureCollection',
    features: places.map((p) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { key: p.key, count: p.count, hours: p.hours },
    })),
  }), [places])
  const placeByKey = useMemo(() => new Map(places.map((p) => [p.key, p])), [places])

  const shownPhotos = useMemo(() => (year === null ? photos : photos.filter((p) => new Date(p.takenAt).getFullYear() === year)), [photos, year])
  const photoPoints = useMemo<FeatureCollection<Point>>(() => ({
    type: 'FeatureCollection',
    // `i` = index, zodat een groep (cluster) via 'max' naar zijn nieuwste foto kan verwijzen.
    features: shownPhotos.map((p, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { i } })),
  }), [shownPhotos])

  // Google Maps-geschiedenis: stippen (zoeken, routes, plekken, labels) en een hittekaart van bekeken gebieden
  const mapsShown = useMemo(() => mapsItems.filter((i) => i.kind === 'label' || year === null || new Date(i.time).getFullYear() === year), [mapsItems, year])
  const mapsPoints = useMemo<FeatureCollection<Point>>(() => ({
    type: 'FeatureCollection',
    features: mapsShown.filter((i) => i.kind !== 'area').map((i, k) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [i.lng!, i.lat!] }, properties: { k, kind: i.kind, exact: !!i.exact } })),
  }), [mapsShown])
  const mapsAreas = useMemo<FeatureCollection<Point>>(() => ({
    type: 'FeatureCollection',
    features: mapsShown.filter((i) => i.kind === 'area' || !i.exact).map((i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [i.lng!, i.lat!] }, properties: {} })),
  }), [mapsShown])
  const mapsPointItems = useMemo(() => mapsShown.filter((i) => i.kind !== 'area'), [mapsShown])

  const stationList = useMemo(() => stationStats(trips).filter((s) => s.code && s.lat != null), [trips])
  const stationPoints = useMemo<FeatureCollection<Point>>(() => ({
    type: 'FeatureCollection',
    features: stationList.map((s, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lng!, s.lat!] }, properties: { i, count: s.count } })),
  }), [stationList])

  // ---------- gebieden, tegels, kraskaart ----------
  // Gedetailleerde grenzen (alleen voor bezochte landen), om de gebiedenlaag mooi te tekenen
  const [detail, setDetail] = useState<DetailShapes | null>(null)
  useEffect(() => {
    const d = ach.data
    if (!(layers.regions || layers.knowledge) || !d) return
    let cancelled = false
    const visited = [...d.regions.countries.keys()]
    loadDetailShapes(visited, visited.filter((c) => d.regions.admin1Totals.has(c))).then((r) => { if (!cancelled) setDetail(r) })
    return () => { cancelled = true }
  }, [layers.regions, layers.knowledge, ach.data])

  const regionShapes = useMemo(() => {
    const d = ach.data
    if (!d) return { gem: empty, countries: empty, admin1: empty }
    const visitedCountries = new Set(d.regions.countries.keys())
    // Gedetailleerd waar beschikbaar; anders (of voor ontbrekende stukken) de compacte grenzen
    const withFallback = <T extends { code: string }>(detailed: Feature[] | undefined, coarse: { properties: T; geometry: unknown }[], keep: (p: T) => boolean) => {
      const have = new Set((detailed ?? []).map((f) => (f.properties as { code: string }).code))
      return [
        ...(detailed ?? []).map((f) => ({ type: 'Feature' as const, properties: f.properties as T, geometry: f.geometry })),
        ...coarse.filter((f) => keep(f.properties) && !have.has(f.properties.code)).map((f) => ({ type: 'Feature' as const, properties: f.properties, geometry: f.geometry as Feature['geometry'] })),
      ]
    }
    const gem = withFallback(detail?.gemeenten, d.regionsData.gemeenten.features, () => true)
    const countries = withFallback(detail?.countries, d.regionsData.countries.features, (p) => visitedCountries.has(p.code))
    const admin1 = withFallback(detail?.admin1, d.regionsData.admin1.features, (p) => visitedCountries.has(p.country))
    return {
      gem: { type: 'FeatureCollection', features: gem.map((f) => ({ ...f, properties: { ...f.properties, visited: d.regions.gemeenten.has(f.properties.code), first: d.regions.gemeenten.get(f.properties.code)?.first ?? 0 } })) } as FeatureCollection,
      countries: { type: 'FeatureCollection', features: countries.filter((f) => visitedCountries.has(f.properties.code)).map((f) => ({ ...f, properties: { ...f.properties, first: d.regions.countries.get(f.properties.code)?.first ?? 0 } })) } as FeatureCollection,
      admin1: { type: 'FeatureCollection', features: admin1.map((f) => ({ ...f, properties: { ...f.properties, visited: d.regions.admin1.has(f.properties.code), first: d.regions.admin1.get(f.properties.code)?.first ?? 0 } })) } as FeatureCollection,
    }
  }, [ach.data, detail])

  // Gebiedskennis: dezelfde vormen, met de score erbij (gemeenten in NL, regio's of anders het hele land elders)
  const [infoTarget, setInfoTarget] = useState<InfoTarget | null>(null)
  const openInfoRef = useRef(setInfoTarget)
  const [knowLevel, setKnowLevel] = useState<KnowLevel>(() => (localStorage.getItem(KNOW_LEVEL_KEY) as KnowLevel) || 'auto')
  const chooseKnowLevel = (l: KnowLevel) => { setKnowLevel(l); localStorage.setItem(KNOW_LEVEL_KEY, l) }
  const knowShapes = useMemo(() => {
    const k = know.data
    if (!k || !layers.knowledge) return { gem: empty, countries: empty, admin1: empty }
    const byId = new Map(k.regions.map((r) => [r.id, r]))
    const withScore = (fc: FeatureCollection, kind: string) => ({
      type: 'FeatureCollection' as const,
      features: fc.features.flatMap((f) => {
        const r = byId.get(`${kind}:${(f.properties as { code: string }).code}`)
        return r ? [{ ...f, properties: { ...f.properties, kid: r.id, score: r.score, name: r.name } }] : []
      }),
    })
    const admin1 = withScore(regionShapes.admin1, 'regio')
    if (knowLevel === 'land') return { gem: empty, admin1: empty, countries: withScore(regionShapes.countries, 'land') }
    if (knowLevel === 'gem') return { gem: withScore(regionShapes.gem, 'gem'), admin1: empty, countries: empty }
    if (knowLevel === 'regio') {
      const prov = withScore({ type: 'FeatureCollection', features: (ach.data?.regionsData.provincies ?? []) as unknown as Feature[] }, 'prov')
      return { gem: empty, countries: empty, admin1: { type: 'FeatureCollection' as const, features: [...admin1.features, ...prov.features] } }
    }
    const withAdmin1 = new Set(admin1.features.map((f) => (f.properties as unknown as { country: string }).country))
    const countries = withScore(regionShapes.countries, 'land')
    countries.features = countries.features.filter((f) => { const c = (f.properties as unknown as { code: string }).code; return c !== 'NL' && !withAdmin1.has(c) })
    return { gem: withScore(regionShapes.gem, 'gem'), admin1, countries }
  }, [know.data, layers.knowledge, regionShapes, knowLevel, ach.data])
  const knowRef = useRef(know.data)
  useEffect(() => { knowRef.current = know.data }, [know.data])

  const fitNow = (b: LngLatBoundsLike) => {
    const m = map.current
    // Pas inzoomen als de kaart klaar is met laden, anders onderbreekt het tekenen de beweging
    if (m && styleReady) { fitted.current = true; pendingFit.current = null; m.once('idle', () => m.fitBounds(b, { padding: { top: 70, bottom: 110, left: 50, right: 60 }, duration: 900, maxZoom: 14 })); m.triggerRepaint() }
    else pendingFit.current = b
  }
  const focusBoundsDone = useRef(0)
  useEffect(() => {
    if (!focus || focusBoundsDone.current === focus.at) return
    let flat: number[] = []
    if (focus.kind === 'relive' || focus.kind === 'editRoute' || focus.kind === 'tiles' || focus.kind === 'regions') return
    if (focus.kind === 'streets') flat = streetAreas.find((x) => x.code === focus.code)?.ways.flat() ?? []
    else if (focus.kind === 'motorways') flat = [3.3, 50.75, 7.2, 53.55]
    else if (focus.kind === 'peaks') flat = (peaksData.data?.summits ?? []).flatMap((p) => [p.lng, p.lat])
    else if (focus.kind === 'wishes') flat = wishes.flatMap((w) => [w.lng, w.lat])
    else {
      // Waar je gebieden kent, zonder de verre uitschieters: gemeenten als je die hebt, anders regio's en landen
      const fc = knowShapes.gem.features.length ? knowShapes.gem : { type: 'FeatureCollection', features: [...knowShapes.admin1.features, ...knowShapes.countries.features] } as FeatureCollection
      for (const f of fc.features) {
        const g = f.geometry as { type: string; coordinates: number[][][] | number[][][][] }
        const rings = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as number[][][][]
        for (const poly of rings) for (const [x, y] of poly[0]) flat.push(x, y)
      }
    }
    if (flat.length < 4) return
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let i = 0; i < flat.length; i += 2) { x0 = Math.min(x0, flat[i]); x1 = Math.max(x1, flat[i]); y0 = Math.min(y0, flat[i + 1]); y1 = Math.max(y1, flat[i + 1]) }
    focusBoundsDone.current = focus.at
    fitNow([[x0, y0], [x1, y1]])
  })

  const tileShapes = useMemo<FeatureCollection>(() => {
    const d = ach.data
    if (!d) return empty
    const square = (x: number, y: number, size = 1, props: Record<string, unknown> = {}) => {
      const [x0, y0] = tileToLngLat(x, y), [x1, y1] = tileToLngLat(x + size, y + size)
      return { type: 'Feature' as const, properties: props, geometry: { type: 'Polygon' as const, coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] } }
    }
    const features = [...d.tiles.tiles.keys()].map((k) => { const [x, y] = k.split(',').map(Number); return square(x, y) })
    const ms = d.tiles.maxSquare
    if (ms.size > 0) features.push(square(ms.x, ms.y, ms.size, { max: true }))
    return { type: 'FeatureCollection', features }
  }, [ach.data])

  const flights = useMemo(() => lines.features.filter((f) => f.properties?.mode === 'flight'), [lines])
  const arcShapes = useMemo<FeatureCollection>(() => (arcs && flights.length ? flightArcs(flights) : empty), [arcs, flights])

  const fog = useMemo<FeatureCollection>(() => (ach.data ? { type: 'FeatureCollection', features: [fogPolygon(ach.data.points)] } : empty), [ach.data])

  // ---------- refs voor event-handlers (die worden maar één keer per stijl gezet) ----------
  const tripByIdRef = useRef(tripById)
  const placeByKeyRef = useRef(placeByKey)
  const photosRef = useRef(shownPhotos)
  const allPhotosRef = useRef(photos)
  const stationsRef = useRef(stationList)
  const mapsRef = useRef(mapsPointItems)
  const linesRef = useRef(lines)
  useEffect(() => { linesRef.current = lines }, [lines])

  // ---------- afspelen ----------
  const [replay, setReplay] = useState<(ReplayStats & { done: boolean }) | null>(null)
  const stopReplayRef = useRef<(() => void) | null>(null)
  const playRef = useRef<(t: Trip, wholeDay: boolean) => void>(() => {})
  useEffect(() => {
    playRef.current = (t, wholeDay) => {
      const m = map.current
      if (!m) return
      stopReplayRef.current?.()
      clearReplay(m)
      const day = new Date(t.start).toDateString()
      const feats = linesRef.current.features
        .filter((f) => wholeDay ? new Date(f.properties!.t as number).toDateString() === day : f.properties!.id === t.id)
        .sort((a, b) => (a.properties!.t as number) - (b.properties!.t as number))
      const legs: ReplayLeg[] = feats.map((f) => {
        const trip = tripByIdRef.current.get(f.properties!.id as string)
        return {
          coords: f.geometry.coordinates as [number, number][],
          color: f.properties!.color as string,
          label: trip ? `${MODES[trip.mode].emoji} ${trip.name || trip.subtype}` : '',
          start: f.properties!.t as number,
        }
      })
      setReplay({ label: legs[0]?.label ?? '', legIndex: 0, legs: legs.length, doneM: 0, totalM: 0, at: t.start, progress: 0, done: false })
      stopReplayRef.current = startReplay(m, legs, (st) => setReplay({ ...st, done: false }), () => {
        stopReplayRef.current = null
        setReplay((r) => (r ? { ...r, progress: 1, doneM: r.totalM, done: true } : r))
      })
    }
  })
  useEffect(() => {
    profileRef.current = (t) => {
      const f = linesRef.current.features.find((x) => x.properties!.id === t.id)
      if (f) setProfileOf({ trip: t, coords: f.geometry.coordinates as [number, number][] })
    }
  })
  const setProfileCursor = (p?: [number, number]) => {
    const src = map.current?.getSource('profile-cursor') as GeoJSONSource | undefined
    src?.setData({ type: 'FeatureCollection', features: p ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }] : [] })
  }
  const closeReplay = () => {
    stopReplayRef.current?.()
    if (map.current) clearReplay(map.current)
    setReplay(null)
    setRelive(null)
  }

  // ---------- reis herbeleven (als verhaal) ----------
  const [relive, setRelive] = useState<{ from: number; label: string; legs: ReplayLeg[] } | null>(null)
  const [story, setStory] = useState<{
    day?: { nr: number; day: number; place: string; km: number }; moment?: StoryMoment; step: number; total: number; label: string
    km: number; totalKm: number; done?: { days: number; photos: number; moments: number }
  } | null>(null)
  const storyCtl = useRef<{ cancelled: boolean; stop?: () => void; next?: () => void }>({ cancelled: false })
  const reliveStarted = useRef('')
  const [reliveRun, setReliveRun] = useState(0)
  // Herbeleven gaat op volledig scherm: kaart opnieuw op maat
  useEffect(() => { const t = setTimeout(() => map.current?.resize(), 60); return () => clearTimeout(t) }, [relive])
  useEffect(() => {
    // Pas beginnen als routes en foto's geladen zijn (die komen tegelijk binnen)
    const runKey = focus?.kind === 'relive' ? `${focus.at}-${reliveRun}` : ''
    if (focus?.kind !== 'relive' || reliveStarted.current === runKey || !styleReady || !map.current || !routes) return
    // Alle ritten in de periode, ook die (nog) zonder gevonden weg: die zoeken we zo nodig onderweg op
    const legs: ReplayLeg[] = []
    for (const t of [...trips].filter((x) => !x.virtual && x.start >= focus.from && x.start <= focus.to).sort((a, b) => a.start - b.start)) {
      const road = roads.get(t.id)
      const flat = t.editedRoute ?? road ?? (t.mode === 'train' ? railRoutes.get(t.id) : undefined) ?? waterRoutes.get(t.id) ?? routes.get(t.id) ?? railRoutes.get(t.id)
      let coords = flat ? unflatten(flat) as [number, number][] : undefined
      if ((!coords || coords.length < 2) && t.startLat != null && t.endLat != null) coords = [[t.startLng!, t.startLat], [t.endLng!, t.endLat!]]
      if (!coords || coords.length < 2) continue
      const overLand = !!PROFILES[t.mode] && t.source !== 'strava' && t.source !== 'komoot' && t.source !== 'demo' && t.source !== 'manual' && t.source !== 'maps'
      const needsRoute = overLand && !road && !t.editedRoute && (coords.length === 2 || longestSegmentM(coords) > 3000)
      if (t.mode === 'flight') coords = greatCircle(coords[0][0], coords[0][1], coords[coords.length - 1][0], coords[coords.length - 1][1])
      legs.push({ coords, color: MODES[t.mode].color.light, label: `${MODES[t.mode].emoji} ${t.name || t.subtype || MODES[t.mode].label}`, start: t.start, km: t.distanceM / 1000, mode: t.mode, needsRoute })
    }
    const events = buildStory(focus.from, focus.to, legs, steps, photos)
    if (!events.some((e) => e.type !== 'day')) return
    reliveStarted.current = runKey
    const m = map.current
    const ctl = { cancelled: false } as { cancelled: boolean; stop?: () => void; next?: () => void }
    storyCtl.current = ctl
    stopReplayRef.current?.()
    clearReplay(m)
    const label = focus.label
    const total = events.length
    const roadsOk = hasConsent()
    const legKm = (l: ReplayLeg) => l.km ?? lineLengthM(l.coords) / 1000
    // Totaal vooraf alleen als alles bekend is (stukken tussen Polarsteps-stappen worden onderweg pas berekend)
    const totalKm = events.some((e) => e.type === 'hop') ? 0 : legs.reduce((a, l) => a + legKm(l), 0)
    let doneKm = 0
    const counted = { days: 0, photos: 0, moments: 0 }
    requestAnimationFrame(() => { setRelive({ from: focus.from, label, legs }); setStory({ step: 0, total, label, km: 0, totalKm }) })
    ;(async () => {
      dimRoutes(m, true)
      const keep: { coords: [number, number][]; color: string }[] = []
      for (let i = 0; i < events.length && !ctl.cancelled; i++) {
        const ev = events[i]
        setStory((s) => s && { ...s, step: i, moment: undefined })
        if (ev.type === 'day') {
          counted.days++
          // Kilometers van die dag (ritten tot de volgende dag)
          let dayKm = 0
          for (let j = i + 1; j < events.length && events[j].type !== 'day'; j++) { const e = events[j]; if (e.type === 'move') dayKm += e.legs.reduce((a, l) => a + legKm(l), 0) }
          setStory((s) => s && { ...s, day: { nr: ev.nr, day: ev.day, place: ev.place, km: dayKm } })
          await new Promise((r) => setTimeout(r, 1400))
        } else if (ev.type === 'move' || ev.type === 'hop') {
          let segLegs = ev.type === 'move' ? ev.legs : []
          if (ev.type === 'hop') {
            const r = await routeHop(ev.from, ev.to, roadsOk)
            const color = r.mode === 'flight' ? MODES.flight.color.light : r.mode === 'water' ? MODES.water.color.light : MODES.car.color.light
            segLegs = [{ coords: r.coords, color, label: ev.label, start: ev.t, km: lineLengthM(r.coords) / 1000 }]
          } else if (roadsOk) {
            // Ritten zonder gevonden weg: nu alsnog over de weg leggen, in plaats van een rechte lijn
            segLegs = await Promise.all(segLegs.map(async (l) => {
              if (!l.needsRoute || !l.mode) return l
              const a = l.coords[0], b = l.coords[l.coords.length - 1]
              const road = await segment(l.mode, a, b, true).catch(() => undefined)
              return road && road.length > 2 ? { ...l, coords: road } : l
            }))
          }
          if (ctl.cancelled) break
          const segKm = segLegs.reduce((a, l) => a + legKm(l), 0)
          const base = doneKm
          await playSegment(m, segLegs, (st) => {
            const f = st.totalM ? st.doneM / st.totalM : 0
            setStory((s) => s && { ...s, km: base + segKm * f })
          }, { perLegZoom: true, maxS: Math.min(30, 6 + segLegs.length * 4), keep: [...keep] }, (stop) => { ctl.stop = stop })
          doneKm = base + segKm
          setStory((s) => s && { ...s, km: doneKm })
          keep.push(...segLegs.map((l) => ({ coords: l.coords, color: l.color })))
        } else {
          counted.moments++; counted.photos += ev.moment.photos.length
          // Eerst naar de plek vliegen, dan het moment groot in beeld
          const hasPhotos = ev.moment.photos.length > 0
          m.flyTo({ center: [ev.moment.lng, ev.moment.lat], zoom: Math.max(m.getZoom(), 12), pitch: 45, duration: 1400, essential: true,
            offset: hasPhotos || window.innerWidth <= 640 ? [0, -window.innerHeight * 0.18] : [0, 0] })
          await new Promise((r) => setTimeout(r, hasPhotos ? 1500 : 600))
          if (ctl.cancelled) break
          setStory((s) => s && { ...s, moment: ev.moment })
          await new Promise<void>((resolve) => { ctl.next = resolve })
        }
      }
      if (!ctl.cancelled) {
        // Slotbeeld: de hele reis in beeld, met een samenvatting
        const all = keep.flatMap((k) => k.coords)
        if (all.length) m.fitBounds(all.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(all[0], all[0])), { padding: 80, pitch: 0, bearing: 0, duration: 2000 })
        setStory((s) => s && { ...s, moment: undefined, day: undefined, done: counted })
      }
    })()
  }, [focus, trips, styleReady, steps, photos, routes, roads, railRoutes, waterRoutes, reliveRun])
  const stopStory = () => {
    storyCtl.current.cancelled = true
    storyCtl.current.stop?.()
    storyCtl.current.next?.()
    if (map.current) { clearReplay(map.current); dimRoutes(map.current, false) }
    setStory(null)
    setRelive(null)
  }
  const restartStory = () => {
    storyCtl.current.cancelled = true
    storyCtl.current.stop?.()
    if (map.current) clearReplay(map.current)
    setStory(null)
    setReliveRun((r) => r + 1)
  }

  useEffect(() => {
    tripByIdRef.current = tripById; placeByKeyRef.current = placeByKey
    photosRef.current = shownPhotos; allPhotosRef.current = photos; stationsRef.current = stationList; mapsRef.current = mapsPointItems
  }, [tripById, placeByKey, shownPhotos, photos, stationList, mapsPointItems])
  // Vanuit de rittentabel: meteen de route van die rit aanpassen (zodra de lijnen er zijn)
  const editFocusDone = useRef(0)
  useEffect(() => {
    if (focus?.kind !== 'editRoute' || editFocusDone.current === focus.at || !styleReady) return
    const f = linesRef.current.features.find((x) => x.properties!.id === focus.tripId)
    const t = tripByIdRef.current.get(focus.tripId)
    if (!f || !t) return
    editFocusDone.current = focus.at
    queueMicrotask(() => editRouteRef.current(t, f.geometry.coordinates as [number, number][]))
  })

  // ---------- kaart aanmaken / stijl wisselen ----------
  useEffect(() => {
    if (!container.current) return
    const style = BASEMAPS[basemap].style
    if (!map.current) {
      map.current = new maplibregl.Map({ container: container.current, style, center: [5.3, 52.2], zoom: 6.5, attributionControl: { compact: true } })
      if (import.meta.env.DEV) (window as unknown as { __map?: unknown }).__map = map.current // voor tests
      map.current.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
      // Je eigen locatie (alleen als je op de knop drukt; de browser vraagt eerst toestemming, er gaat niets naar buiten)
      map.current.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false, showAccuracyCircle: true }), 'top-right')
      if (document.fullscreenEnabled) map.current.addControl(new maplibregl.FullscreenControl({ container: wrap.current ?? undefined }), 'top-right')
      else map.current.addControl(new PseudoFullscreen(() => wrap.current), 'top-right') // iPhone: geen echte schermvullende modus
      map.current.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left')
    } else {
      map.current.setStyle(style)
    }
    const m = map.current
    const onLoad = () => setStyleReady((n) => n + 1)
    m.once('style.load', onLoad)
    return () => { m.off('style.load', onLoad) }
  }, [basemap])

  useEffect(() => () => { map.current?.remove(); map.current = null }, [])

  // Globe en 3D-terrein (ook opnieuw na elke stijlwissel)
  useEffect(() => {
    const m = map.current
    if (!m || !styleReady) return
    try { m.setProjection({ type: globe ? 'globe' : 'mercator' }) } catch { /* oudere browser */ }
    if (terrain) {
      if (!m.getSource('dem')) m.addSource('dem', DEM_SOURCE)
      m.setTerrain({ source: 'dem', exaggeration: 1.4 })
      if (!m.getLayer('hillshade')) {
        const firstOwn = m.getLayer('region-countries') ? 'region-countries' : undefined
        m.addLayer({ id: 'hillshade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': darkBase ? '#000' : '#5a5a5a' } }, firstOwn)
      }
      if (m.getPitch() < 30) m.easeTo({ pitch: 55, duration: 800 })
    } else {
      m.setTerrain(null)
      if (m.getLayer('hillshade')) m.removeLayer('hillshade')
      if (m.getPitch() > 0) m.easeTo({ pitch: 0, duration: 600 })
    }
  }, [globe, terrain, styleReady, darkBase])

  // ---------- eigen lagen toevoegen zodra de stijl er is ----------
  useEffect(() => {
    const m = map.current
    if (!m || !styleReady || m.getSource('routes')) return
    const accent = darkBase ? '#338ced' : '#257de0'
    const ink = darkBase ? '#efefef' : '#191919'
    const add = (id: string, opts: Partial<maplibregl.GeoJSONSourceSpecification> = {}) =>
      m.addSource(id, { type: 'geojson', data: empty, ...opts })
    // Grenzen mogen op lage zoom wat grover (minder punten = sneller tekenen); ingezoomd blijven ze precies
    for (const id of ['region-countries', 'region-admin1', 'region-gem']) add(id, { tolerance: 0.8 })
    for (const id of ['know-countries', 'know-admin1', 'know-gem']) add(id, { tolerance: 0.8 })
    add('streets', { tolerance: 0.3 })
    add('motorways', { tolerance: 0.4 })
    add('steps')
    add('peaks')
    add('profile-cursor')
    add('wishes')
    for (const id of ['arcs', 'tiles', 'fog', 'places', 'stations', 'maps-points', 'maps-areas']) add(id)
    add('routes', { promoteId: 'id', tolerance: 0.5 })
    add('photos', { cluster: true, clusterRadius: 48, clusterMaxZoom: 16, clusterProperties: { newest: ['max', ['get', 'i']] } })

    // Gebieden
    m.addLayer({ id: 'region-countries', type: 'fill', source: 'region-countries', paint: { 'fill-color': accent, 'fill-opacity': 0.12 } })
    m.addLayer({ id: 'region-admin1', type: 'fill', source: 'region-admin1', paint: { 'fill-color': accent, 'fill-opacity': ['case', ['get', 'visited'], 0.3, 0] } })
    m.addLayer({ id: 'region-admin1-line', type: 'line', source: 'region-admin1', paint: { 'line-color': darkBase ? '#6a6a6a' : '#a8a8a8', 'line-width': 0.7 } })
    m.addLayer({ id: 'region-gem', type: 'fill', source: 'region-gem', paint: { 'fill-color': accent, 'fill-opacity': ['case', ['get', 'visited'], 0.35, 0] } })
    m.addLayer({ id: 'region-gem-line', type: 'line', source: 'region-gem', paint: { 'line-color': darkBase ? '#5a5a5a' : '#b5b5b5', 'line-width': 0.5 } })
    // Gebiedskennis: van geel (net geweest) via rood naar diep paars (local)
    const knowColor: ExpressionSpecification = ['interpolate', ['linear'], ['get', 'score'], 0, '#fde68a', 15, '#fbbf24', 30, '#f97316', 50, '#ef4444', 70, '#c026d3', 90, '#4c1d95']
    for (const id of ['know-countries', 'know-admin1', 'know-gem']) {
      m.addLayer({ id, type: 'fill', source: id, paint: { 'fill-color': knowColor, 'fill-opacity': 0.55 } })
      m.addLayer({ id: `${id}-line`, type: 'line', source: id, paint: { 'line-color': darkBase ? '#111' : '#fff', 'line-width': 0.6, 'line-opacity': 0.8 } })
    }
    // Ontdekte straten: gezien fel, nog te ontdekken grijs
    m.addLayer({ id: 'streets-open', type: 'line', source: 'streets', filter: ['!', ['get', 'seen']], layout: { 'line-cap': 'round' },
      paint: { 'line-color': darkBase ? '#555' : '#b8b8b8', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 16, 2.5] } })
    m.addLayer({ id: 'streets-seen', type: 'line', source: 'streets', filter: ['get', 'seen'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': darkBase ? '#ffb347' : '#e8590c', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 16, 4] } })
    // Snelwegen en N-wegen: grijs nog te rijden, rood (A) of geel (N) gereden
    const mwWidth = (a: number, n: number): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], 6, ['case', ['get', 'a'], a, n], 12, ['case', ['get', 'a'], a * 2.5, n * 2.5]]
    m.addLayer({ id: 'motorways-open', type: 'line', source: 'motorways', filter: ['!', ['get', 'seen']], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': darkBase ? '#4b4b4b' : '#c4c4c4', 'line-width': mwWidth(2, 1.2) } })
    m.addLayer({ id: 'motorways-seen', type: 'line', source: 'motorways', filter: ['get', 'seen'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['case', ['get', 'a'], '#e03131', '#f59f00'], 'line-width': mwWidth(2.6, 1.8) } })
    // Verlanglijst: ster (oranje = nog doen, groen = geweest)
    m.addLayer({ id: 'wishes', type: 'circle', source: 'wishes', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 6, 12, 11], 'circle-color': ['case', ['get', 'done'], '#2b8a3e', '#f59f00'],
      'circle-stroke-color': '#fff', 'circle-stroke-width': 3,
    } })
    // Stip die meeloopt met het hoogteprofiel
    m.addLayer({ id: 'profile-cursor', type: 'circle', source: 'profile-cursor', paint: { 'circle-radius': 7, 'circle-color': '#8a5a2b', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } })
    // Beklommen toppen
    m.addLayer({ id: 'peaks', type: 'circle', source: 'peaks', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 3.5, 12, 8], 'circle-color': '#8a5a2b', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
    } })
    // Polarsteps: rondjes, met tekst iets groter
    m.addLayer({ id: 'steps', type: 'circle', source: 'steps', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, ['case', ['==', ['get', 'text'], 1], 4, 3], 12, ['case', ['==', ['get', 'text'], 1], 9, 6]],
      'circle-color': '#e8590c', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2,
    } })
    // Tegels
    m.addLayer({ id: 'tiles', type: 'fill', source: 'tiles', filter: ['!', ['has', 'max']], paint: { 'fill-color': ink, 'fill-opacity': 0.14, 'fill-outline-color': darkBase ? '#9c9c9c' : '#666666' } })
    m.addLayer({ id: 'tiles-max', type: 'line', source: 'tiles', filter: ['has', 'max'], paint: { 'line-color': ink, 'line-width': 2.5 } })
    // Kraskaart: mist over alles waar je nog niet was
    m.addLayer({ id: 'fog', type: 'fill', source: 'fog', paint: { 'fill-color': darkBase ? '#05070a' : '#3b4048', 'fill-opacity': 0.72, 'fill-antialias': false } })
    // Hittekaart van verblijfplekken
    m.addLayer({
      id: 'heat', type: 'heatmap', source: 'places',
      paint: {
        'heatmap-weight': ['min', 1, ['/', ['sqrt', ['get', 'hours']], 10]],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 8, 12, 30],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 12, 2],
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(37,125,224,0)', 0.2, '#9dc8f7', 0.4, '#519ced', 0.6, '#257de0', 0.8, '#1b64be', 1, '#0e3d7e'],
      },
    })
    // Routes: een zachte gloed eronder (voor de gloed-weergave) en de lijnen zelf
    // Breedte hangt af van de zoom; een route onder de muis wordt ruim twee keer zo dik.
    const hover: ExpressionSpecification = ['boolean', ['feature-state', 'hover'], false]
    const width: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 4, ['case', hover, 3, 1.2], 10, ['case', hover, 5, 2], 15, ['case', hover, 9, 4]]
    m.addLayer({ id: 'routes-glow', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
      paint: { 'line-color': darkBase ? '#ffb347' : '#e8590c', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 3, 12, 8], 'line-blur': 4, 'line-opacity': 0.08 } })
    m.addLayer({ id: 'routes-solid', type: 'line', source: 'routes', filter: ['!', ['get', 'dashed']], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': width, 'line-opacity': 0.8 } })
    // Vluchten als 3D-bogen
    m.addLayer({ id: 'arcs', type: 'fill-extrusion', source: 'arcs', paint: {
      'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-opacity': 0.85,
    } })
    m.addLayer({ id: 'routes-dashed', type: 'line', source: 'routes', filter: ['get', 'dashed'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': width, 'line-dasharray': [2, 2], 'line-opacity': 0.65 } })
    // Plekken en stations
    m.addLayer({ id: 'places', type: 'circle', source: 'places', paint: {
      'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'count']], 1, 3, 10, 9, 40, 16],
      'circle-color': ink, 'circle-opacity': 0.75, 'circle-stroke-color': darkBase ? '#191919' : '#ffffff', 'circle-stroke-width': 1.5,
    } })
    m.addLayer({ id: 'stations', type: 'circle', source: 'stations', paint: {
      'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'count']], 1, 4, 10, 8, 30, 13],
      'circle-color': MODES.train.color[darkBase ? 'dark' : 'light'], 'circle-stroke-color': darkBase ? '#191919' : '#ffffff', 'circle-stroke-width': 2,
    } })
    m.addLayer({ id: 'photos-hit', type: 'circle', source: 'photos', paint: { 'circle-radius': 1, 'circle-opacity': 0 } })
    // Voorbeeld tijdens het intekenen van een rit
    add('draw-line'); add('draw-points')
    m.addLayer({ id: 'draw-line', type: 'line', source: 'draw-line', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ink, 'line-width': 4, 'line-opacity': 0.85, 'line-dasharray': [1, 0] } })
    m.addLayer({ id: 'draw-points', type: 'circle', source: 'draw-points',
      paint: { 'circle-radius': 6, 'circle-color': darkBase ? '#191919' : '#ffffff', 'circle-stroke-color': ink, 'circle-stroke-width': 2.5 } })
    m.on('click', (e) => { if (drawRef.current) addPointRef.current([e.lngLat.lng, e.lngLat.lat]) })
    // Google Maps-geschiedenis
    m.addLayer({
      id: 'maps-heat', type: 'heatmap', source: 'maps-areas',
      paint: {
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 6, 12, 24], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 12, 1.2],
        'heatmap-opacity': 0.6,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(242,166,0,0)', 0.3, '#f9d58a', 0.6, '#f2a600', 1, '#b97800'],
      },
    })
    const kindColor = (k: string, light: string, darkC: string) => [k, darkBase ? darkC : light]
    m.addLayer({
      id: 'maps-points', type: 'circle', source: 'maps-points',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['case', ['==', ['get', 'kind'], 'label'], 7, 2.5], 12, ['case', ['==', ['get', 'kind'], 'label'], 9, 5]],
        'circle-color': ['match', ['get', 'kind'], ...kindColor('search', '#257de0', '#338ced'), ...kindColor('route', '#f47230', '#e76624'), ...kindColor('place', '#00b894', '#00a888'), ...kindColor('label', '#191919', '#efefef'), '#8a8a8a'] as unknown as ExpressionSpecification,
        'circle-opacity': ['case', ['get', 'exact'], 0.9, 0.45],
        'circle-stroke-color': darkBase ? '#191919' : '#ffffff', 'circle-stroke-width': ['case', ['==', ['get', 'kind'], 'label'], 2.5, 1],
      },
    })

    // Losse plekken (toppen, Polarsteps, verlanglijst) altijd bovenop de lijnen
    for (const l of ['peaks', 'steps', 'wishes', 'profile-cursor']) if (m.getLayer(l)) m.moveLayer(l)

    // ----- interactie -----
    // Eén pop-up tegelijk. Liggen er op de plek waar je tikte meer dingen (een route én gebiedskennis…),
    // dan toont de pop-up het belangrijkste en staat de rest eronder als "Ook hier".
    type Claim = { key: string; prio: number; label: string; run: () => void }
    const claims = new WeakMap<Event, Claim[]>()
    let shown: { list: Claim[]; i: number } | null = null
    let current: maplibregl.Popup | undefined
    const showClaim = (list: Claim[], i: number) => { shown = { list, i }; list[i].run(); shown = null }
    const claim = (e: maplibregl.MapMouseEvent, c: Omit<Claim, 'run'>, run: () => void) => {
      if (drawRef.current) return // tijdens intekenen of route aanpassen: klikken zet een punt
      const k = e.originalEvent
      let list = claims.get(k)
      if (!list) {
        const l: Claim[] = []
        claims.set(k, l)
        list = l
        // Pas na alle lagen kiezen wat we tonen
        setTimeout(() => { l.sort((a, b) => b.prio - a.prio); if (l.length) showClaim(l, 0) }, 0)
      }
      if (!list.some((x) => x.key === c.key)) list.push({ ...c, run })
    }
    const popup = (at: maplibregl.LngLatLike, html: string, width = '280px') => {
      if (drawRef.current) return undefined // tijdens het intekenen geen pop-ups
      current?.remove()
      const ctx = shown
      const others = ctx ? ctx.list.map((c, j) => ({ c, j })).filter((x) => x.j !== ctx.i) : []
      const footer = others.length ? `<div class="popup-also"><span class="muted small">Ook hier:</span>${others.slice(0, 6).map((x) => `<button class="link small" data-also="${x.j}">${esc(x.c.label)}</button>`).join('')}</div>` : ''
      const p = new maplibregl.Popup({ maxWidth: width }).setLngLat(at).setHTML(html + footer).addTo(m)
      current = p
      p.on('close', () => { if (current === p) current = undefined })
      fillThumbs(p.getElement())
      p.getElement().querySelectorAll<HTMLButtonElement>('[data-info]').forEach((b) => b.addEventListener('click', () => { p.remove(); openInfoRef.current(JSON.parse(b.dataset.info!) as InfoTarget) }))
      if (ctx) p.getElement().querySelectorAll<HTMLButtonElement>('[data-also]').forEach((b) => b.addEventListener('click', () => showClaim(ctx.list, Number(b.dataset.also))))
      return p
    }
    const onTopOf = (e: maplibregl.MapMouseEvent, layers: string[]) =>
      m.queryRenderedFeatures(e.point, { layers: layers.filter((l) => m.getLayer(l) && m.getLayoutProperty(l, 'visibility') !== 'none') }).length > 0

    const showTrip = (e: maplibregl.MapLayerMouseEvent, feat?: maplibregl.MapGeoJSONFeature) => {
      if (drawRef.current) return // tijdens intekenen of route aanpassen: klikken zet een punt
      const f = feat ?? e.features?.[0]
      const t = f ? tripByIdRef.current.get(f.properties?.id as string) : undefined
      if (!t) return
      const end = t.start + Math.max(t.elapsedS, t.durationS) * 1000
      const p = popup(e.lngLat, `
        <strong>${MODES[t.mode].emoji} ${esc(t.name || t.subtype)}</strong><br/>
        ${date(t.start)} · ${esc(t.subtype)}<br/>
        ${km(t.distanceM / 1000)}${t.durationS ? ` · ${duration(t.durationS)}` : ''}${t.ov?.costEur ? ` · € ${t.ov.costEur.toFixed(2).replace('.', ',')}` : ''}
        ${f?.properties?.dashed && t.mode !== 'flight' ? '<br/><span class="muted small">Alleen begin- en eindpunt bekend</span>' : ''}
        ${photoStrip(photosDuring(allPhotosRef.current, t.start, end))}
        <div class="popup-actions"><button class="link small" data-play>▶ Afspelen</button><button class="link small" data-profile>📈 Hoogteprofiel</button><button class="link small" data-day>▶ Hele dag</button><button class="link small" data-edit>✏️ Bewerken</button><button class="link small" data-route>〰️ Route aanpassen</button>
        ${t.source === 'manual' ? `<button class="link small" data-del="${esc(t.id)}">🗑️ Verwijderen</button>` : ''}</div>`, '320px')
      p?.getElement().querySelector('[data-del]')?.addEventListener('click', async () => {
        if (!confirm(`"${t.name ?? 'Deze rit'}" verwijderen?`)) return
        p.remove()
        await deleteManualTrip(t.id)
        await onChangedRef.current?.()
      })
      p?.getElement().querySelector('[data-play]')?.addEventListener('click', () => { p.remove(); playRef.current(t, false) })
      p?.getElement().querySelector('[data-route]')?.addEventListener('click', () => {
        p.remove()
        const f = linesRef.current.features.find((x) => x.properties!.id === t.id)
        if (f) editRouteRef.current(t, f.geometry.coordinates as [number, number][])
      })
      p?.getElement().querySelector('[data-profile]')?.addEventListener('click', () => { p.remove(); profileRef.current(t) })
      p?.getElement().querySelector('[data-day]')?.addEventListener('click', () => { p.remove(); playRef.current(t, true) })
      // Bewerken: dezelfde editor als in de tabel, in de pop-up
      p?.getElement().querySelector('[data-edit]')?.addEventListener('click', (ev) => {
        const holder = (ev.currentTarget as HTMLElement).parentElement!
        const root = createRoot(holder)
        root.render(<TripEditor trip={t} all={allTripsRef.current} onDone={async () => { root.unmount(); p.remove(); await onChangedRef.current?.() }} />)
        p.on('close', () => setTimeout(() => root.unmount()))
      })
    }
    /** Alle routes onder je vinger (hoogstens 6), elk als keuze */
    function claimTrips(e: maplibregl.MapLayerMouseEvent) {
      for (const f of (e.features ?? []).slice(0, 6)) {
        const t = tripByIdRef.current.get(f.properties?.id as string)
        if (t) claim(e, { key: `trip:${t.id}`, prio: 40, label: `${MODES[t.mode].emoji} ${t.name || t.subtype} (${date(t.start)})` }, () => showTrip(e, f))
      }
    }
    // Op een touchscreen een onzichtbare, brede lijn om op te tikken: een dunne lijn raak je met je vinger bijna nooit
    if (TOUCH) {
      m.addLayer({ id: 'routes-hit', type: 'line', source: 'routes', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 22 } })
      for (const l of ['routes-hit', 'arcs']) m.on('click', l, claimTrips)
    } else for (const l of ['routes-solid', 'routes-dashed', 'arcs']) m.on('click', l, claimTrips)

    // Route oplichten onder de muis
    let hovered: string | number | undefined
    const setHover = (id?: string | number) => {
      if (hovered !== undefined) m.setFeatureState({ source: 'routes', id: hovered }, { hover: false })
      hovered = id
      if (id !== undefined) m.setFeatureState({ source: 'routes', id }, { hover: true })
    }
    for (const l of ['routes-solid', 'routes-dashed']) {
      m.on('mousemove', l, (e) => { m.getCanvas().style.cursor = 'pointer'; setHover(e.features?.[0]?.id) })
      m.on('mouseleave', l, () => { m.getCanvas().style.cursor = ''; setHover(undefined) })
    }

    m.on('click', 'places', (e) => {
      const p = placeByKeyRef.current.get(e.features?.[0]?.properties?.key as string)
      if (!p) return
      claim(e, { key: `place:${p.key}`, prio: 55, label: p.type && PLACE_TYPES[p.type] ? PLACE_TYPES[p.type] : '📍 Plek' }, () => popup([p.lng, p.lat], `
        <strong>${p.type && PLACE_TYPES[p.type] ? PLACE_TYPES[p.type] : '📍 Plek'}</strong><br/>
        ${fmt0(p.count)}× bezocht · ${p.hours >= 48 ? `${fmt0(p.hours / 24)} dagen` : `${fmt0(p.hours)} uur`} totaal<br/>
        Eerste keer: ${date(p.first)}<br/>Laatste keer: ${date(p.last)}
        ${photoStrip(allPhotosRef.current.filter((ph) => Math.abs(ph.lat - p.lat) < 0.002 && Math.abs(ph.lng - p.lng) < 0.003))}`))
    })
    m.on('click', 'stations', (e) => {
      const st = stationsRef.current[e.features?.[0]?.properties?.i as number]
      if (st) claim(e, { key: `station:${st.name}`, prio: 54, label: `🚉 ${st.name}` }, () => popup([st.lng!, st.lat!], `<strong>🚉 ${esc(st.name)}</strong><br/>${fmt0(st.count)}× in- of uitgecheckt<br/>Eerste keer: ${date(st.first)}`))
    })
    m.on('click', 'maps-points', (e) => {
      const it = mapsRef.current[e.features?.[0]?.properties?.k as number]
      if (!it) return
      const what = { search: '🔎 Gezocht', route: '🧭 Route opgevraagd', place: '📍 Plek bekeken', label: '🏷️ Gelabelde plaats' }[it.kind as 'search'] ?? it.kind
      const extra = it.kind === 'route'
        ? `<br/><span class="muted small">${it.from ? `Van ${esc(it.from)}` : 'Vanaf je locatie op dat moment'}${it.mode ? ` · ${{ car: 'auto', cycling: 'fiets', walking: 'lopen', transit: 'OV' }[it.mode]}` : ''}</span>`
        : ''
      claim(e, { key: `maps:${it.id}`, prio: 52, label: `${what}: ${it.text}`.slice(0, 50) }, () => popup(e.lngLat, `<strong>${what}</strong><br/>${esc(it.text)}${it.address && it.address !== it.text ? `<br/><span class="muted small">${esc(it.address)}</span>` : ''}${extra}
        ${it.time ? `<br/><span class="muted small">${date(it.time)}</span>` : ''}${it.exact ? '' : '<br/><span class="muted small">(plek = waar de kaart op dat moment stond)</span>'}`))
    })
    m.on('mouseenter', 'maps-points', () => (m.getCanvas().style.cursor = 'pointer'))
    m.on('mouseleave', 'maps-points', () => (m.getCanvas().style.cursor = ''))

    const regionPopup = (e: maplibregl.MapLayerMouseEvent, kind: string) => {
      if (kind !== 'region-gem' && onTopOf(e, ['region-gem'])) return
      const p = e.features?.[0]?.properties as { code: string; name: string; visited?: boolean; first: number; group?: string } | undefined
      if (!p) return
      const infoBtn = infoButton({ key: `${kind === 'region-gem' ? 'gem' : 'regio'}:${p.code}`, name: p.name })
      const group = p.group ? `<br/><span class="muted small">${esc(GROUP_NAMES[p.group] ?? p.group)}</span>` : ''
      claim(e, { key: `region:${kind}:${p.name}`, prio: 20, label: `🗺️ ${p.name}` }, () => popup(e.lngLat, `<strong>${esc(p.name)}</strong>${group}<br/>${p.visited === false ? '<span class="muted">Nog niet bezocht</span>' : `Eerste keer: ${date(p.first)}`}${infoBtn}`, '240px'))
    }
    const knowPopup = (e: maplibregl.MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.kid as string | undefined
      const r = id ? knowRef.current?.regions.find((x) => x.id === id) : undefined
      if (!r) return
      const lv = levelOf(r.score)
      claim(e, { key: `know:${r.id}`, prio: 15, label: `🎓 ${r.name}: ${r.score}/100` }, () => popup(e.lngLat, `<strong>${esc(r.name)}</strong><br/>${lv.emoji} ${lv.title} · <strong>${r.score}</strong>/100<br/>
        <span class="small">${fmt0(r.parts.spread * 100)}% verkend · ${fmt0(r.days)} ${r.days === 1 ? 'dag' : 'dagen'}</span><br/><span class="muted small">💡 ${esc(r.tip)}</span>${infoButton({ key: r.id, name: r.name })}`, '260px'))
    }
    const roadPopup = (e: maplibregl.MapLayerMouseEvent) => {
      const n = e.features?.[0]?.properties?.n as string | undefined
      const r = n ? roadCovRef.current?.roads.find((x) => x.n === n) : undefined
      if (!r) return
      const pct = r.totalM ? (r.seenM / r.totalM) * 100 : 0
      claim(e, { key: `road:${r.n}`, prio: 30, label: `🛣️ ${r.n}: ${fmt0(pct)}%` }, () => popup(e.lngLat, `<span class="road-shield ${r.kind === 'A' ? 'a' : 'n'}">${esc(r.n)}</span> <strong>${fmt0(pct)}% gereden</strong><br/>
        <span class="small">${fmt0(r.seenM / 1000)} van ${fmt0(r.totalM / 1000)} km${r.first ? ` · voor het eerst op ${date(r.first)}` : ''}</span>`, '240px'))
    }
    m.on('click', 'steps', (e) => {
      const st = stepsRef.current[e.features?.[0]?.properties?.i as number]
      if (!st) return
      const text = st.description.length > 700 ? `${st.description.slice(0, 700)}…` : st.description
      claim(e, { key: `step:${st.id}`, prio: 60, label: `📍 ${st.name || st.place || 'Stap'}` }, () => popup([st.lng, st.lat], `<strong>📍 ${esc(st.name || st.place || 'Stap')}</strong><br/>
        <span class="muted small">${date(st.start)} · ${esc(st.trip)}${st.place && st.place !== st.name ? ` · ${esc(st.place)}` : ''}</span>
        ${text ? `<div class="step-text">${esc(text).replace(/\n/g, '<br/>')}</div>` : ''}`, '340px'))
    })
    m.on('click', 'wishes', (e) => {
      const w = wishesRef.current[e.features?.[0]?.properties?.i as number]
      if (!w) return
      const done = e.features?.[0]?.properties?.done
      claim(e, { key: `wish:${w.id}`, prio: 56, label: `☆ ${w.name}` }, () => popup([w.lng, w.lat], `<strong>${done ? '✓' : '☆'} ${esc(w.name)}</strong><br/><span class="small">${done ? 'Hier ben je al geweest' : 'Op je verlanglijst'} · sinds ${date(w.addedAt)}</span>`, '240px'))
    })
    m.on('click', 'peaks', (e) => {
      const p = peaksRef.current?.summits[e.features?.[0]?.properties?.i as number]
      if (!p) return
      claim(e, { key: `peak:${p.name}:${p.lat}`, prio: 58, label: `▲ ${p.name}` }, () => popup([p.lng, p.lat], `<strong>▲ ${esc(p.name)}</strong>${p.ele !== undefined ? ` · ${fmt0(p.ele)} m` : ''}<br/><span class="small">Voor het eerst op ${date(p.first)}${p.count > 1 ? ` · ${p.count}× bovenop` : ''}</span>`, '240px'))
    })
    m.on('mouseenter', 'steps', () => (m.getCanvas().style.cursor = 'pointer'))
    m.on('mouseleave', 'steps', () => (m.getCanvas().style.cursor = ''))
    for (const l of ['motorways-seen', 'motorways-open']) m.on('click', l, roadPopup)
    m.on('click', 'know-gem', knowPopup)
    m.on('click', 'know-admin1', (e) => { if (!onTopOf(e, ['know-gem'])) knowPopup(e) })
    m.on('click', 'know-countries', (e) => { if (!onTopOf(e, ['know-gem', 'know-admin1'])) knowPopup(e) })
    m.on('click', 'region-gem', (e) => regionPopup(e, 'region-gem'))
    m.on('click', 'region-admin1', (e) => { if (!onTopOf(e, ['region-gem'])) regionPopup(e, 'region-admin1') })
    for (const l of ['places', 'stations']) {
      m.on('mouseenter', l, () => (m.getCanvas().style.cursor = 'pointer'))
      m.on('mouseleave', l, () => (m.getCanvas().style.cursor = ''))
    }
    // Nieuwe stijl = nieuwe lagen: gegevens opnieuw invullen
    dataDirty.current = true
  }, [styleReady, darkBase])

  // ---------- fotomarkers (HTML met voorbeeldfoto) ----------
  const markers = useRef(new Map<string, maplibregl.Marker>())
  const showPhotosRef = useRef(layers.photos)
  const updateMarkersRef = useRef<() => void>(() => {})
  useEffect(() => {
    const m = map.current
    if (!m || !styleReady) return
    const clearAll = () => { for (const mk of markers.current.values()) mk.remove(); markers.current.clear() }
    const openPhotos = (list: Photo[], at: [number, number]) => {
      const p = list[0]
      const html = list.length === 1 ? `
        <a class="photo-large" ${p.url ? `href="${esc(p.url)}" target="_blank" rel="noreferrer"` : ''}><img data-thumb="${esc(p.id)}" alt="" /></a>
        <strong>${esc(p.name)}</strong><br/>${p.takenAt ? date(p.takenAt) : ''}${p.album ? ` · ${esc(p.album)}` : ''}
        ${p.url ? `<br/><a href="${esc(p.url)}" target="_blank" rel="noreferrer">Openen in Google Foto's ↗</a>` : ''}`
        : `<strong>${list.length} foto's hier</strong><br/><span class="muted small">${date(list[0].takenAt)} – ${date(list[list.length - 1].takenAt)}</span>${photoStrip(list, 24)}`
      const pop = new maplibregl.Popup({ maxWidth: '340px' }).setLngLat(at).setHTML(html).addTo(m)
      fillThumbs(pop.getElement())
    }
    const refresh = () => {
      if (!m.getSource('photos')) return
      const want = new Map<string, { props: Record<string, number | boolean>; at: [number, number] }>()
      if (showPhotosRef.current) {
        for (const f of m.querySourceFeatures('photos')) {
          const props = f.properties as Record<string, number | boolean>
          const key = props.cluster ? `c${props.cluster_id}` : `p${props.i}`
          if (!want.has(key)) want.set(key, { props, at: (f.geometry as Point).coordinates as [number, number] })
        }
      }
      for (const [k, mk] of markers.current) if (!want.has(k)) { mk.remove(); markers.current.delete(k) }
      for (const [k, { props, at }] of want) {
        if (markers.current.has(k) || markers.current.size >= 300) continue
        const photo = photosRef.current[Number(props.cluster ? props.newest : props.i)]
        if (!photo) continue
        const el = document.createElement('button')
        el.className = 'photo-marker'
        el.title = props.cluster ? `${props.point_count} foto's` : photo.name
        el.innerHTML = `<img data-thumb="${esc(photo.id)}" alt="" />${props.cluster ? `<span class="count">${props.point_count_abbreviated}</span>` : ''}`
        fillThumbs(el)
        el.addEventListener('click', async (ev) => {
          ev.stopPropagation()
          const src = m.getSource('photos') as GeoJSONSource
          if (!props.cluster) return openPhotos([photo], at)
          const zoom = await src.getClusterExpansionZoom(Number(props.cluster_id))
          if (zoom <= 16 && zoom > m.getZoom() + 0.5) m.easeTo({ center: at, zoom })
          else {
            const leaves = await src.getClusterLeaves(Number(props.cluster_id), 200, 0)
            openPhotos(leaves.map((l) => photosRef.current[Number(l.properties?.i)]).filter(Boolean).sort((a, b) => a.takenAt - b.takenAt), at)
          }
        })
        markers.current.set(k, new maplibregl.Marker({ element: el }).setLngLat(at).addTo(m))
      }
    }
    updateMarkersRef.current = () => { clearAll(); refresh() }
    const onData = (e: maplibregl.MapSourceDataEvent) => { if (e.sourceId === 'photos' && e.isSourceLoaded) refresh() }
    m.on('moveend', refresh)
    m.on('sourcedata', onData)
    refresh()
    return () => { m.off('moveend', refresh); m.off('sourcedata', onData); clearAll() }
  }, [styleReady])

  // ---------- gegevens en zichtbaarheid bijwerken ----------
  useEffect(() => {
    const m = map.current
    if (!m || !styleReady || !m.getSource('routes')) return
    const set = (id: string, data: FeatureCollection) => {
      if (!dataDirty.current && lastData.current[id] === data) return
      lastData.current[id] = data
      ;(m.getSource(id) as GeoJSONSource).setData(data)
    }
    set('routes', lines)
    set('arcs', arcShapes)
    set('places', placePoints)
    set('stations', stationPoints)
    set('maps-points', mapsPoints)
    set('maps-areas', mapsAreas)
    set('region-gem', regionShapes.gem)
    set('region-countries', regionShapes.countries)
    set('region-admin1', regionShapes.admin1)
    set('tiles', tileShapes)
    set('know-countries', knowShapes.countries); set('know-admin1', knowShapes.admin1); set('know-gem', knowShapes.gem)
    set('streets', streetShapes)
    set('motorways', motorwayShapes)
    set('steps', stepPoints)
    set('peaks', peakPoints)
    set('wishes', wishPoints)
    set('fog', fog)
    if (dataDirty.current || lastData.current.photos !== photoPoints || showPhotosRef.current !== layers.photos) {
      lastData.current.photos = photoPoints
      showPhotosRef.current = layers.photos
      ;(m.getSource('photos') as GeoJSONSource).setData(photoPoints)
      updateMarkersRef.current()
    }
    dataDirty.current = false

    const vis = (l: string, on: boolean) => m.getLayer(l) && m.setLayoutProperty(l, 'visibility', on ? 'visible' : 'none')
    const glow = color === 'glow'
    vis('routes-glow', layers.routes && glow)
    vis('routes-solid', layers.routes)
    vis('routes-dashed', layers.routes)
    vis('routes-hit', layers.routes)
    vis('arcs', layers.routes && arcs)
    vis('places', layers.places)
    vis('stations', layers.stations)
    vis('heat', layers.heat)
    vis('maps-points', layers.maps); vis('maps-heat', layers.maps)
    for (const l of ['region-countries', 'region-admin1', 'region-admin1-line', 'region-gem', 'region-gem-line']) vis(l, layers.regions)
    vis('tiles', layers.tiles); vis('tiles-max', layers.tiles)
    vis('fog', layers.fog)
    for (const l of ['know-countries', 'know-admin1', 'know-gem']) { vis(l, layers.knowledge); vis(`${l}-line`, layers.knowledge) }
    vis('streets-open', layers.streets); vis('streets-seen', layers.streets)
    vis('motorways-open', layers.motorways); vis('motorways-seen', layers.motorways)
    vis('steps', layers.steps)
    vis('peaks', layers.peaks)
    vis('wishes', layers.wishes)

    // Kleur: per vervoersmiddel, per jaar, of gloed (alle routes in één warme kleur, vaak gereden = feller)
    const lineColor = (glow ? (darkBase ? '#ffb347' : '#e8590c') : color === 'year' ? yearColorExpression(years.min, years.max, darkBase) : ['get', 'color']) as ExpressionSpecification
    for (const l of ['routes-solid', 'routes-dashed']) {
      if (!m.getLayer(l)) continue
      m.setPaintProperty(l, 'line-color', lineColor)
      m.setPaintProperty(l, 'line-opacity', glow ? 0.35 : l === 'routes-dashed' ? 0.65 : 0.8)
    }
    // Tijdlijn: alleen routes tot en met het gekozen moment
    const timeFilter: ExpressionSpecification | null = timeEnd === null ? null : ['<=', ['get', 't'], timeEnd]
    const combine = (base: ExpressionSpecification | null) => (timeFilter && base ? ['all', base, timeFilter] : timeFilter ?? base) as ExpressionSpecification | null
    const filter = (l: string, f: ExpressionSpecification | null) => m.getLayer(l) && m.setFilter(l, f)
    filter('routes-glow', combine(null))
    // Met 3D-bogen aan de platte vluchtlijn niet ook nog tekenen
    const noFlat = arcs && flights.length ? ['!=', ['get', 'mode'], 'flight'] as ExpressionSpecification : null
    const both = (x: ExpressionSpecification) => (noFlat ? ['all', x, noFlat] : x) as ExpressionSpecification
    filter('routes-solid', combine(both(['!', ['get', 'dashed']])))
    filter('routes-dashed', combine(both(['get', 'dashed'])))
    filter('arcs', combine(null))
    filter('routes-hit', combine(null)) // ook vluchten: de boog zelf is dun en moeilijk te raken

    // Vanuit Kennis: inzoomen op de gemeente of de gebieden
    if (pendingFit.current) { m.fitBounds(pendingFit.current, { padding: 30, duration: 0, maxZoom: 14 }); pendingFit.current = null; fitted.current = true; lastFitKey.current = fitKey }
    // Andere selectie (een reis): inzoomen op precies die ritten, vluchten inbegrepen
    if (fitKey !== lastFitKey.current) {
      lastFitKey.current = fitKey
      if (fitKey && fitKey !== 'all' && lines.features.length) {
        const all = lines.features.flatMap((f) => f.geometry.coordinates as [number, number][])
        const b = all.reduce((acc, c) => acc.extend(c), new maplibregl.LngLatBounds(all[0], all[0]))
        m.fitBounds(b, { padding: 60, duration: 1200, maxZoom: 13 })
        fitted.current = true
      } else fitted.current = false
    }
    // De eerste keer inzoomen op waar je meestal bent (zonder vluchten, die trekken het beeld te ver).
    if (!fitted.current && (lines.features.length || placePoints.features.length || photoPoints.features.length)) {
      const lngs: number[] = [], lats: number[] = []
      for (const f of lines.features) {
        if (f.properties?.mode === 'flight') continue
        for (const [x, y] of f.geometry.coordinates) { lngs.push(x); lats.push(y) }
      }
      for (const f of [...placePoints.features, ...photoPoints.features]) { lngs.push(f.geometry.coordinates[0]); lats.push(f.geometry.coordinates[1]) }
      if (lngs.length) {
        lngs.sort((a, b) => a - b); lats.sort((a, b) => a - b)
        const q = (arr: number[], p: number) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]
        const bounds: LngLatBoundsLike = [[q(lngs, 0.02), q(lats, 0.02)], [q(lngs, 0.98), q(lats, 0.98)]]
        m.fitBounds(bounds, { padding: 40, duration: 0, maxZoom: 13 })
        fitted.current = true
      }
    }
  }, [fitKey, lines, arcShapes, arcs, flights, knowShapes, streetShapes, motorwayShapes, stepPoints, peakPoints, wishPoints, placePoints, photoPoints, stationPoints, mapsPoints, mapsAreas, regionShapes, tileShapes, fog, layers, color, years, timeEnd, styleReady, darkBase])

  // Voorbeeld van de rit die je intekent
  useEffect(() => {
    const m = map.current
    if (!m || !styleReady || !m.getSource('draw-line')) return
    ;(m.getSource('draw-line') as GeoJSONSource).setData(drawLine.length > 1
      ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: drawLine } }] } : empty)
  }, [drawLine, styleReady])
  // Punten als versleepbare bolletjes: slepen verlegt de route, tikken kiest het punt (om weg te halen)
  const handles = useRef<maplibregl.Marker[]>([])
  const drawPoints = draw?.points
  const drawSelected = draw?.selected
  useEffect(() => {
    const m = map.current
    for (const h of handles.current) h.remove()
    handles.current = []
    if (!m || !drawPoints) return
    drawPoints.forEach((pt, i) => {
      const el = document.createElement('div')
      el.className = `draw-handle ${i === 0 ? 'first' : i === drawPoints.length - 1 ? 'last' : ''} ${i === drawSelected ? 'selected' : ''}`
      el.title = 'Sleep om te verleggen, tik om te kiezen'
      let dragged = false
      el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        if (dragged) { dragged = false; return }
        setDraw((cur) => (cur ? { ...cur, selected: cur.selected === i ? undefined : i } : cur))
      })
      const mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(pt).addTo(m)
      mk.on('dragstart', () => { dragged = true })
      mk.on('dragend', () => { const ll = mk.getLngLat(); movePointRef.current(i, [ll.lng, ll.lat]) })
      handles.current.push(mk)
    })
  }, [drawPoints, drawSelected])

  // ---------- legenda ----------
  const modesShown = MODE_ORDER.filter((mode: Mode) => lines.features.some((f) => f.properties?.mode === mode))
  const withoutLine = trips.filter((t) => !t.virtual).length - lines.features.length - hiddenUnmatched
  const needsAch = layers.regions || layers.tiles || layers.fog

  return (
    <section className="card map-card">
      <div className={`map-wrap ${draw ? 'drawing' : ''} ${relive ? 'reliving pseudo-fs' : ''}`} ref={wrap}>
        <div ref={container} className="map" />
        <MapControls
          knowLevels={{ value: knowLevel, options: KNOW_LEVELS, onChange: (v) => chooseKnowLevel(v as KnowLevel) }}
          basemap={settings.basemap} onBasemap={(b) => update({ basemap: b })}
          globe={globe} onGlobe={(g) => update({ globe: g })}
          terrain={terrain} onTerrain={(t) => update({ terrain: t })}
          arcs={arcs} hasFlights={flights.length > 0} onArcs={(a) => {
            update({ arcs: a })
            // Bogen zie je pas goed als de kaart gekanteld is
            if (a && map.current && map.current.getPitch() < 20) map.current.easeTo({ pitch: 50, duration: 800 })
          }}
          color={color} onColor={(c) => update({ color: c })}
          layers={layers} onLayers={(l) => update({ layers: l as Layers })}
          hasStations={stationList.length > 0} hasPhotos={shownPhotos.length > 0} hasPlaces={places.length > 0} hasUnmatched={hiddenUnmatched > 0 || layers.unmatched} hasMaps={mapsItems.length > 0} hasStreets={streetAreas.length > 0 || layers.streets} hasSteps={steps.length > 0} hasWishes={wishes.length > 0}
        />
        {!draw && !replay && <button className="draw-toggle" onClick={startDrawing}>✏️ Rit intekenen</button>}
        {notice && <div className="map-notice small" role="status">{notice} <button className="link small" onClick={() => setNotice(null)}>✕</button></div>}
        {profileOf && <ElevationProfile trip={profileOf.trip} coords={profileOf.coords} summits={peaksData.data?.summits ?? []} onHover={setProfileCursor} onClose={() => { setProfileOf(null); setProfileCursor(undefined) }} />}
        {story && relive && (
          <>
            {story.day && !story.moment && !story.done && (
              <div className="relive-day" key={story.day.day}>
                <div className="relive-daynr">Dag {story.day.nr}</div>
                <div className="relive-date">{new Date(story.day.day).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
                {story.day.place && <div className="relive-place">{story.day.place}</div>}
                {story.day.km >= 1 && <div className="relive-daykm">{km(story.day.km)} onderweg</div>}
              </div>
            )}
            {story.moment && <StoryCard key={story.moment.key} m={story.moment} km={story.km >= 1 ? `${km(story.km)} afgelegd` : undefined}
              onNext={() => storyCtl.current.next?.()} onStop={stopStory} />}
            {!story.moment?.photos.length && !story.done && (
              <div className="story-bar">
                <span className="story-label">{story.label}</span>
                <span className="story-km"><strong>{fmt0(story.km)}</strong> km{story.totalKm > story.km + 1 ? ` van ${fmt0(story.totalKm)}` : ''}</span>
                <span className="story-prog"><span style={{ width: `${((story.step + 1) / story.total) * 100}%` }} /></span>
                <button onClick={stopStory} aria-label="Stoppen">✕</button>
              </div>
            )}
            {story.done && (
              <div className="story-end">
                <div className="story-end-kicker">Einde van de reis</div>
                <h2>{story.label}</h2>
                <div className="story-end-stats">
                  <div><strong>{fmt0(story.done.days)}</strong><span>{story.done.days === 1 ? 'dag' : 'dagen'}</span></div>
                  <div><strong>{fmt0(Math.max(story.km, story.totalKm))}</strong><span>kilometer</span></div>
                  {story.done.photos > 0 && <div><strong>{fmt0(story.done.photos)}</strong><span>foto's</span></div>}
                  {story.done.moments > 0 && <div><strong>{fmt0(story.done.moments)}</strong><span>momenten</span></div>}
                </div>
                <div className="story-end-actions">
                  <button onClick={restartStory}>↺ Nog een keer</button>
                  <button className="primary" onClick={stopStory}>Sluiten</button>
                </div>
              </div>
            )}
          </>
        )}
        {replay && (
          <div className="replay-panel">
            <div className="replay-title">{replay.label}{replay.legs > 1 && <span className="muted"> · rit {replay.legIndex + 1} van {replay.legs}</span>}</div>
            <div className="replay-stats"><strong>{km(replay.doneM / 1000)}</strong><span className="muted"> van {km(replay.totalM / 1000)} · {date(replay.at)}</span></div>
            <div className="progress"><div className="progress-fill" style={{ width: `${replay.progress * 100}%` }} /></div>
            <button className="link small" onClick={closeReplay}>{replay.done ? 'Sluiten' : '■ Stoppen'}</button>
          </div>
        )}
        {draw && (
          <DrawPanel s={draw} meters={lineLengthM(drawLine)} busy={drawBusy} consent={drawConsent}
            onChange={changeDraw}
            onConsent={(on) => { setConsent(on); setDrawConsent(on) }}
            onUndo={() => setDraw((cur) => cur && { ...cur, points: cur.points.slice(0, -1), segments: cur.segments.slice(0, -1) })}
            onClear={() => setDraw((cur) => cur && { ...cur, points: [], segments: [] })}
            onSave={saveDrawing}
            onRemove={removeSelected}
            onReset={resetRouteEdit}
            onCancel={() => setDraw(null)} />
        )}
        {timeline && timeline.max > timeline.min && !draw && (
          <div className="timeline">
            <button className="timeline-play" aria-label={playing ? 'Pauzeren' : 'Afspelen'} onClick={() => {
              if (!playing && (timeEnd === null || timeEnd >= timeline.max)) setTimeEnd(timeline.min)
              setPlaying(!playing)
            }}>{playing ? '⏸' : '▶'}</button>
            <input type="range" min={timeline.min} max={timeline.max} step={Math.max(60000, Math.floor((timeline.max - timeline.min) / 1000))} value={timeEnd ?? timeline.max} aria-label="Tijdlijn"
              onChange={(e) => { setPlaying(false); const v = Number(e.target.value); setTimeEnd(v >= timeline.max ? null : v) }} />
            <span className="timeline-label">
              {timeEnd === null ? 'Alles' : new Date(timeEnd).toLocaleDateString('nl-NL', { month: 'short', year: 'numeric' })}
              {kmUntil !== undefined && <span className="muted"> · {km(kmUntil)}</span>}
            </span>
          </div>
        )}
      </div>
      {infoTarget && <RegionInfoSheet target={infoTarget} onClose={() => setInfoTarget(null)} />}
      <div className="map-legend">
        {layers.routes && color === 'mode' && modesShown.map((m) => (
          <span key={m}><span className="swatch" style={{ background: MODES[m].color[darkBase ? 'dark' : 'light'] }} />{MODES[m].label}</span>
        ))}
        {layers.routes && color === 'year' && years.max > 0 && (
          <span>{years.min} <span className="swatch wide" style={{ background: YEAR_RAMP_CSS(darkBase) }} /> {years.max}</span>
        )}
        {layers.routes && color === 'glow' && <span>✨ Gloed: hoe vaker je ergens kwam, hoe feller de lijn</span>}
        {layers.places && places.length > 0 && <span><span className="swatch round" style={{ background: darkBase ? '#efefef' : '#191919' }} />Plekken ({fmt0(places.length)})</span>}
        {layers.photos && shownPhotos.length > 0 && <span>📷 {fmt0(shownPhotos.length)} foto's</span>}
        {layers.stations && stationList.length > 0 && <span><span className="swatch round" style={{ background: MODES.train.color[darkBase ? 'dark' : 'light'] }} />{fmt0(stationList.length)} stations</span>}
        {layers.routes && <span className="muted">- - - geschat (vlucht, alleen begin/eind of geen weg gevonden)</span>}
        {layers.routes && hiddenUnmatched > 0 && <span className="muted">{fmt0(hiddenUnmatched)} ritten zonder gevonden weg verborgen</span>}
        {needsAch && ach.loading && <span className="muted">Gebieden en tegels berekenen…</span>}
        {needsAch && ach.error && <span className="status error">⚠️ Gebieden konden niet worden berekend: {ach.error}. Stuur deze melding door.</span>}
        {layers.knowledge && know.error && <span className="status error">⚠️ Gebiedskennis kon niet worden berekend: {know.error}. Stuur deze melding door.</span>}
        {layers.knowledge && !know.data && !know.error && <span className="muted">Gebiedskennis berekenen…</span>}
        {layers.knowledge && know.data && (
          <span className="know-legend">
            <span className="map-chips small" role="group" aria-label="Gebiedskennis tonen per">
              {KNOW_LEVELS.map(([l, label]) => <button key={l} aria-pressed={knowLevel === l} onClick={() => chooseKnowLevel(l)}>{label}</button>)}
            </span>
            <span className="muted">Kennis 0 <span className="swatch wide" style={{ background: 'linear-gradient(90deg,#fde68a,#fbbf24,#f97316,#ef4444,#c026d3,#4c1d95)' }} /> 100</span>
          </span>
        )}
        {layers.regions && ach.data && (
          <span><span className="swatch round" style={{ background: darkBase ? '#338ced' : '#257de0', opacity: 0.5 }} />
            {ach.data.regions.gemeenten.size} gemeenten, {ach.data.regions.admin1.size} regio's in het buitenland, {ach.data.regions.countries.size} landen</span>
        )}
        {layers.tiles && ach.data && <span><span className="swatch round" style={{ borderRadius: 2, background: darkBase ? '#efefef' : '#191919', opacity: 0.3 }} />{fmt0(ach.data.tiles.tiles.size)} tegels · grootste vierkant {ach.data.tiles.maxSquare.size}×{ach.data.tiles.maxSquare.size}</span>}
        {layers.maps && mapsItems.length > 0 && (
          <span>
            <span className="swatch round" style={{ background: darkBase ? '#338ced' : '#257de0' }} />gezocht
            <span className="swatch round" style={{ background: darkBase ? '#e76624' : '#f47230', marginLeft: 8 }} />route opgevraagd
            <span className="swatch round" style={{ background: darkBase ? '#00a888' : '#00b894', marginLeft: 8 }} />plek bekeken
            <span className="swatch round" style={{ background: '#f2a600', opacity: 0.5, marginLeft: 8 }} />waar je rondkeek
          </span>
        )}
        {layers.fog && ach.data && <span>🌫️ Kraskaart: alles wat nog donker is, moet je nog ontdekken</span>}
      </div>
      {routes && layers.routes && withoutLine > 0 && (
        <p className="muted small">{fmt0(withoutLine)} verplaatsingen hebben geen locatiegegevens en staan niet op de kaart.</p>
      )}
    </section>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, LngLatBoundsLike } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { FeatureCollection, LineString, Point } from 'geojson'
import { db } from '../db'
import type { Mode, Photo, Trip, Visit } from '../types'
import { fillThumbs } from '../lib/thumbs'
import { aggregatePlaces } from '../lib/places'
import { useAchievementData } from '../achievements/useAchievementData'
import { tileToLngLat } from '../achievements/points'
import { stationStats } from '../ov'
import { loadRailNetwork, railRoutesFor } from '../lib/rail'
import { MODES, MODE_ORDER } from '../modes'
import { greatCircle, unflatten } from '../lib/geo'
import { date, duration, fmt0, km } from '../lib/format'

// MapLibre zoekt zijn achtergrondproces (worker) normaal naast zijn eigen bestand;
// na het bundelen staat dat elders, dus we vertellen waar het staat.
maplibregl.setWorkerUrl(new URL(workerUrl, window.location.href).href)

/** Gratis kaartstijlen van CARTO (OpenStreetMap-data), licht en donker. */
const STYLES = {
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
}

interface Props {
  trips: Trip[]
  /** Alle verplaatsingen (zonder filters), voor de lagen Gebieden en Tegels. */
  allTrips: Trip[]
  year: number | null
  dark: boolean
  dataVersion: number
}

const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }

/** Foto's die tussen twee tijdstippen zijn genomen (de lijst is gesorteerd op tijd). */
function photosDuring(photos: Photo[], from: number, to: number): Photo[] {
  let lo = 0, hi = photos.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (photos[mid].takenAt < from) lo = mid + 1; else hi = mid }
  const out: Photo[] = []
  for (let i = lo; i < photos.length && photos[i].takenAt <= to; i++) out.push(photos[i])
  return out
}

function photoStrip(photos: Photo[], max = 6): string {
  if (!photos.length) return ''
  const items = photos.slice(0, max).map((p) =>
    `<a class="thumb" ${p.url ? `href="${esc(p.url)}" target="_blank" rel="noreferrer"` : ''} title="${esc(p.name)}"><img data-thumb="${esc(p.id)}" alt="" /></a>`).join('')
  return `<div class="thumb-row">${items}${photos.length > max ? `<span class="muted small">+${photos.length - max}</span>` : ''}</div>`
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const PLACE_TYPES: Record<string, string> = {
  HOME: '🏠 Thuis', INFERRED_HOME: '🏠 Thuis', 'INFERRED HOME': '🏠 Thuis',
  WORK: '💼 Werk', INFERRED_WORK: '💼 Werk', 'INFERRED WORK': '💼 Werk',
}

export default function MapView({ trips, allTrips, year, dark, dataVersion }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const [routes, setRoutes] = useState<Map<string, number[]> | null>(null)
  const [visits, setVisits] = useState<Visit[]>([])
  const [layers, setLayers] = useState({ routes: true, places: true, photos: true, stations: true, heat: false, regions: false, tiles: false })
  const [photos, setPhotos] = useState<Photo[]>([])
  const ach = useAchievementData(allTrips, dataVersion, layers.regions || layers.tiles)
  const [styleReady, setStyleReady] = useState(0)
  const fitted = useRef(false)

  // Routes en bezoeken uit de lokale database laden.
  useEffect(() => {
    let cancelled = false
    Promise.all([db.routes.toArray(), db.visits.toArray(), db.photos.orderBy('takenAt').toArray()]).then(([r, v, ph]) => {
      if (cancelled) return
      setRoutes(new Map(r.map((x) => [x.tripId, x.coords])))
      setVisits(v)
      setPhotos(ph)
    })
    return () => { cancelled = true }
  }, [dataVersion])

  // NS-reizen over het echte spoor tekenen (spoornet wordt alleen geladen als er OV-reizen zijn).
  const [railRoutes, setRailRoutes] = useState<Map<string, number[]>>(new Map())
  useEffect(() => {
    if (!allTrips.some((t) => t.ov?.fromCode && t.ov.toCode)) return
    let cancelled = false
    loadRailNetwork().then((net) => { if (!cancelled) setRailRoutes(railRoutesFor(allTrips, net)) }).catch(() => {})
    return () => { cancelled = true }
  }, [allTrips])

  const tripById = useMemo(() => new Map(trips.map((t) => [t.id, t])), [trips])

  const lines = useMemo<FeatureCollection<LineString>>(() => {
    const features: FeatureCollection<LineString>['features'] = []
    if (!routes) return { type: 'FeatureCollection', features }
    // Volgorde: eerst "overig", dan omgekeerde vaste volgorde, zodat fiets/lopen bovenop liggen.
    const order = new Map([...MODE_ORDER].reverse().map((m, i) => [m, i]))
    const sorted = [...trips].filter((t) => !t.virtual).sort((a, b) => order.get(a.mode)! - order.get(b.mode)!)
    for (const t of sorted) {
      const flat = routes.get(t.id) ?? railRoutes.get(t.id)
      let coords: [number, number][] | undefined = flat ? unflatten(flat) : undefined
      let estimated = false
      if (!coords && t.startLat != null && t.endLat != null) {
        coords = [[t.startLng!, t.startLat], [t.endLng!, t.endLat!]]
        estimated = true
      }
      if (!coords || coords.length < 2) continue
      if (t.mode === 'flight') {
        const [a, b] = [coords[0], coords[coords.length - 1]]
        coords = greatCircle(a[0], a[1], b[0], b[1])
      }
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: {
          id: t.id,
          mode: t.mode,
          color: MODES[t.mode].color[dark ? 'dark' : 'light'],
          dashed: t.mode === 'flight' || estimated,
        },
      })
    }
    return { type: 'FeatureCollection', features }
  }, [trips, routes, railRoutes, dark])

  const places = useMemo(() => {
    const vs = year === null ? visits : visits.filter((v) => new Date(v.start).getFullYear() === year)
    return aggregatePlaces(vs)
  }, [visits, year])

  const placePoints = useMemo<FeatureCollection<Point>>(() => ({
    type: 'FeatureCollection',
    features: places.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { key: p.key, count: p.count, hours: p.hours, home: p.type ? /HOME|WORK/.test(p.type) : false },
    })),
  }), [places])
  const regionShapes = useMemo(() => {
    const d = ach.data
    if (!d) return { gem: empty, countries: empty }
    return {
      gem: {
        type: 'FeatureCollection',
        features: d.regionsData.gemeenten.features.map((f) => ({
          ...f, properties: { ...f.properties, visited: d.regions.gemeenten.has(f.properties.code), first: d.regions.gemeenten.get(f.properties.code)?.first ?? 0 },
        })),
      } as FeatureCollection,
      countries: {
        type: 'FeatureCollection',
        features: d.regionsData.countries.features.filter((f) => d.regions.countries.has(f.properties.code))
          .map((f) => ({ ...f, properties: { ...f.properties, first: d.regions.countries.get(f.properties.code)!.first } })),
      } as FeatureCollection,
    }
  }, [ach.data])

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

  const shownPhotos = useMemo(
    () => (year === null ? photos : photos.filter((p) => new Date(p.takenAt).getFullYear() === year)),
    [photos, year],
  )
  const photoPoints = useMemo<FeatureCollection<Point>>(() => ({
    type: 'FeatureCollection',
    features: shownPhotos.map((p, i) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      // `i` = index, zodat een groep (cluster) via 'max' naar zijn nieuwste foto kan verwijzen.
      properties: { i },
    })),
  }), [shownPhotos])

  const stationList = useMemo(() => stationStats(trips).filter((s) => s.code && s.lat != null), [trips])
  const stationPoints = useMemo<FeatureCollection<Point>>(() => ({
    type: 'FeatureCollection',
    features: stationList.map((s, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lng!, s.lat!] }, properties: { i, count: s.count } })),
  }), [stationList])

  const placeByKey = useMemo(() => new Map(places.map((p) => [p.key, p])), [places])

  // Popups lezen via refs, zodat ze altijd de nieuwste gegevens zien.
  const tripByIdRef = useRef(tripById)
  const placeByKeyRef = useRef(placeByKey)
  const photosRef = useRef(shownPhotos)
  const stationsRef = useRef(stationList)
  const allPhotosRef = useRef(photos)
  useEffect(() => {
    tripByIdRef.current = tripById; placeByKeyRef.current = placeByKey
    photosRef.current = shownPhotos; allPhotosRef.current = photos; stationsRef.current = stationList
  }, [tripById, placeByKey, shownPhotos, photos, stationList])

  // Kaart aanmaken (en opnieuw de stijl zetten bij licht/donker).
  useEffect(() => {
    if (!container.current) return
    if (!map.current) {
      map.current = new maplibregl.Map({
        container: container.current,
        style: STYLES[dark ? 'dark' : 'light'],
        center: [5.3, 52.2],
        zoom: 6.5,
        attributionControl: { compact: true },
      })
      map.current.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
      map.current.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left')
    } else {
      map.current.setStyle(STYLES[dark ? 'dark' : 'light'])
    }
    const m = map.current
    const onLoad = () => setStyleReady((n) => n + 1)
    m.once('style.load', onLoad)
    return () => { m.off('style.load', onLoad) }
  }, [dark])

  useEffect(() => () => { map.current?.remove(); map.current = null }, [])

  // Lagen toevoegen zodra de stijl er is.
  useEffect(() => {
    const m = map.current
    if (!m || !styleReady || m.getSource('routes')) return
    const accent = dark ? '#338ced' : '#257de0'
    for (const id of ['region-countries', 'region-gem', 'tiles']) m.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    m.addLayer({ id: 'region-countries', type: 'fill', source: 'region-countries', layout: { visibility: 'none' },
      paint: { 'fill-color': accent, 'fill-opacity': 0.18 } })
    m.addLayer({ id: 'region-gem', type: 'fill', source: 'region-gem', layout: { visibility: 'none' },
      paint: { 'fill-color': accent, 'fill-opacity': ['case', ['get', 'visited'], 0.35, 0] } })
    m.addLayer({ id: 'region-gem-line', type: 'line', source: 'region-gem', layout: { visibility: 'none' },
      paint: { 'line-color': dark ? '#5a5a5a' : '#b5b5b5', 'line-width': 0.6 } })
    m.addLayer({ id: 'tiles', type: 'fill', source: 'tiles', filter: ['!', ['has', 'max']], layout: { visibility: 'none' },
      paint: { 'fill-color': dark ? '#efefef' : '#191919', 'fill-opacity': 0.14, 'fill-outline-color': dark ? '#9c9c9c' : '#666666' } })
    m.addLayer({ id: 'tiles-max', type: 'line', source: 'tiles', filter: ['has', 'max'], layout: { visibility: 'none' },
      paint: { 'line-color': dark ? '#efefef' : '#191919', 'line-width': 2.5 } })
    m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    m.addSource('places', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    m.addLayer({
      id: 'heat', type: 'heatmap', source: 'places', layout: { visibility: 'none' },
      paint: {
        'heatmap-weight': ['min', 1, ['/', ['sqrt', ['get', 'hours']], 10]],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 8, 12, 30],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 12, 2],
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
          0, 'rgba(37,125,224,0)', 0.2, '#9dc8f7', 0.4, '#519ced', 0.6, '#257de0', 0.8, '#1b64be', 1, '#0e3d7e'],
      },
    })
    const linePaint: maplibregl.LineLayerSpecification['paint'] = {
      'line-color': ['get', 'color'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.2, 10, 2, 15, 4],
      'line-opacity': 0.8,
    }
    m.addLayer({ id: 'routes-solid', type: 'line', source: 'routes', filter: ['!', ['get', 'dashed']],
      layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: linePaint })
    m.addLayer({ id: 'routes-dashed', type: 'line', source: 'routes', filter: ['get', 'dashed'],
      layout: { 'line-cap': 'round' }, paint: { ...linePaint, 'line-dasharray': [2, 2], 'line-opacity': 0.65 } })
    m.addLayer({
      id: 'places', type: 'circle', source: 'places',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'count']], 1, 3, 10, 9, 40, 16],
        'circle-color': dark ? '#efefef' : '#191919',
        'circle-opacity': 0.75,
        'circle-stroke-color': dark ? '#191919' : '#ffffff',
        'circle-stroke-width': 1.5,
      },
    })

    m.addSource('stations', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    m.addLayer({
      id: 'stations', type: 'circle', source: 'stations',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'count']], 1, 4, 10, 8, 30, 13],
        'circle-color': MODES.train.color[dark ? 'dark' : 'light'],
        'circle-stroke-color': dark ? '#191919' : '#ffffff', 'circle-stroke-width': 2,
      },
    })
    m.on('click', 'stations', (e) => {
      const i = e.features?.[0]?.properties?.i as number | undefined
      const st = i !== undefined ? stationsRef.current[i] : undefined
      if (!st) return
      new maplibregl.Popup({ maxWidth: '240px' }).setLngLat([st.lng!, st.lat!])
        .setHTML(`<strong>🚉 ${esc(st.name)}</strong><br/>${fmt0(st.count)}× in- of uitgecheckt<br/>Eerste keer: ${date(st.first)}`).addTo(m)
    })
    m.on('mouseenter', 'stations', () => (m.getCanvas().style.cursor = 'pointer'))
    m.on('mouseleave', 'stations', () => (m.getCanvas().style.cursor = ''))

    // Foto's: gegroepeerd. De zichtbare groepen tekenen we als HTML-markers met een voorbeeldfoto.
    m.addSource('photos', {
      type: 'geojson', data: { type: 'FeatureCollection', features: [] },
      cluster: true, clusterRadius: 48, clusterMaxZoom: 16,
      clusterProperties: { newest: ['max', ['get', 'i']] },
    })
    m.addLayer({ id: 'photos-hit', type: 'circle', source: 'photos', paint: { 'circle-radius': 1, 'circle-opacity': 0 } })

    const showTrip = (e: maplibregl.MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id as string | undefined
      const t = id ? tripByIdRef.current.get(id) : undefined
      if (!t) return
      const dashed = e.features?.[0]?.properties?.dashed
      const popup = new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(`
        <strong>${MODES[t.mode].emoji} ${esc(t.name || t.subtype)}</strong><br/>
        ${date(t.start)} · ${esc(t.subtype)}<br/>
        ${km(t.distanceM / 1000)} · ${duration(t.durationS)}
        ${dashed && t.mode !== 'flight' ? '<br/><span class="muted small">Alleen begin- en eindpunt bekend</span>' : ''}
        ${photoStrip(photosDuring(allPhotosRef.current, t.start, t.start + Math.max(t.elapsedS, t.durationS) * 1000))}
      `).addTo(m)
      fillThumbs(popup.getElement())
    }
    const showPlace = (e: maplibregl.MapLayerMouseEvent) => {
      const key = e.features?.[0]?.properties?.key as string | undefined
      const p = key ? placeByKeyRef.current.get(key) : undefined
      if (!p) return
      new maplibregl.Popup({ maxWidth: '260px' }).setLngLat([p.lng, p.lat]).setHTML(`
        <strong>${p.type && PLACE_TYPES[p.type] ? PLACE_TYPES[p.type] : '📍 Plek'}</strong><br/>
        ${fmt0(p.count)}× bezocht · ${p.hours >= 48 ? `${fmt0(p.hours / 24)} dagen` : `${fmt0(p.hours)} uur`} totaal<br/>
        Eerste keer: ${date(p.first)}<br/>Laatste keer: ${date(p.last)}
      `).addTo(m)
    }
    m.on('click', 'routes-solid', showTrip)
    m.on('click', 'routes-dashed', showTrip)
    m.on('click', 'places', showPlace)
    m.on('click', 'region-gem', (e) => {
      if (m.queryRenderedFeatures(e.point, { layers: ['routes-solid', 'routes-dashed', 'places'] }).length) return
      const p = e.features?.[0]?.properties as { name: string; visited: boolean; first: number } | undefined
      if (!p) return
      new maplibregl.Popup({ maxWidth: '240px' }).setLngLat(e.lngLat)
        .setHTML(`<strong>${esc(p.name)}</strong><br/>${p.visited ? `Eerste keer: ${date(p.first)}` : '<span class="muted">Nog niet bezocht</span>'}`).addTo(m)
    })
    for (const l of ['routes-solid', 'routes-dashed', 'places']) {
      m.on('mouseenter', l, () => (m.getCanvas().style.cursor = 'pointer'))
      m.on('mouseleave', l, () => (m.getCanvas().style.cursor = ''))
    }
  }, [styleReady, dark])

  // Fotomarkers: na elke beweging opnieuw bepalen welke groepen zichtbaar zijn.
  const markers = useRef(new Map<string, maplibregl.Marker>())
  const photosDataRef = useRef<FeatureCollection<Point> | null>(null)
  const showPhotosRef = useRef(layers.photos)
  const updateMarkersRef = useRef<() => void>(() => {})
  useEffect(() => {
    const m = map.current
    if (!m || !styleReady) return
    const clearAll = () => { for (const mk of markers.current.values()) mk.remove(); markers.current.clear() }
    const openPhotos = (list: Photo[], at: [number, number]) => {
      const p = list[0]
      const single = list.length === 1
      const popup = new maplibregl.Popup({ maxWidth: '340px' }).setLngLat(at).setHTML(single ? `
        <a class="photo-large" ${p.url ? `href="${esc(p.url)}" target="_blank" rel="noreferrer"` : ''}><img data-thumb="${esc(p.id)}" alt="" /></a>
        <strong>${esc(p.name)}</strong><br/>${p.takenAt ? date(p.takenAt) : ''}${p.album ? ` · ${esc(p.album)}` : ''}
        ${p.url ? `<br/><a href="${esc(p.url)}" target="_blank" rel="noreferrer">Openen in Google Foto's ↗</a>` : ''}
      ` : `<strong>${list.length} foto's hier</strong><br/><span class="muted small">${date(list[0].takenAt)} – ${date(list[list.length - 1].takenAt)}</span>${photoStrip(list, 24)}`).addTo(m)
      fillThumbs(popup.getElement())
    }
    const update = () => {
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
    updateMarkersRef.current = () => { clearAll(); update() }
    const onData = (e: maplibregl.MapSourceDataEvent) => { if (e.sourceId === 'photos' && e.isSourceLoaded) update() }
    m.on('moveend', update)
    m.on('sourcedata', onData)
    update()
    return () => { m.off('moveend', update); m.off('sourcedata', onData); clearAll() }
  }, [styleReady])

  // Gegevens en zichtbaarheid bijwerken.
  useEffect(() => {
    const m = map.current
    if (!m || !styleReady || !m.getSource('routes')) return
    ;(m.getSource('routes') as GeoJSONSource).setData(lines)
    ;(m.getSource('places') as GeoJSONSource).setData(placePoints)
    ;(m.getSource('stations') as GeoJSONSource).setData(stationPoints)
    if (photosDataRef.current !== photoPoints || showPhotosRef.current !== layers.photos) {
      photosDataRef.current = photoPoints
      showPhotosRef.current = layers.photos
      ;(m.getSource('photos') as GeoJSONSource).setData(photoPoints)
      updateMarkersRef.current()
    }
    const vis = (on: boolean) => (on ? 'visible' : 'none')
    m.setLayoutProperty('routes-solid', 'visibility', vis(layers.routes))
    m.setLayoutProperty('routes-dashed', 'visibility', vis(layers.routes))
    m.setLayoutProperty('places', 'visibility', vis(layers.places))
    m.setLayoutProperty('stations', 'visibility', vis(layers.stations))
    m.setLayoutProperty('heat', 'visibility', vis(layers.heat))
    ;(m.getSource('region-gem') as GeoJSONSource).setData(regionShapes.gem)
    ;(m.getSource('region-countries') as GeoJSONSource).setData(regionShapes.countries)
    ;(m.getSource('tiles') as GeoJSONSource).setData(tileShapes)
    for (const l of ['region-countries', 'region-gem', 'region-gem-line']) m.setLayoutProperty(l, 'visibility', vis(layers.regions))
    for (const l of ['tiles', 'tiles-max']) m.setLayoutProperty(l, 'visibility', vis(layers.tiles))

    // De eerste keer inzoomen op waar je meestal bent (zonder vluchten, die trekken het beeld te ver).
    if (!fitted.current && (lines.features.length || placePoints.features.length || photoPoints.features.length)) {
      const lngs: number[] = [], lats: number[] = []
      for (const f of lines.features) {
        if (f.properties?.mode === 'flight') continue
        for (const [x, y] of f.geometry.coordinates) { lngs.push(x); lats.push(y) }
      }
      for (const f of placePoints.features) { lngs.push(f.geometry.coordinates[0]); lats.push(f.geometry.coordinates[1]) }
      for (const f of photoPoints.features) { lngs.push(f.geometry.coordinates[0]); lats.push(f.geometry.coordinates[1]) }
      if (lngs.length) {
        lngs.sort((a, b) => a - b); lats.sort((a, b) => a - b)
        const q = (arr: number[], p: number) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]
        const bounds: LngLatBoundsLike = [[q(lngs, 0.02), q(lats, 0.02)], [q(lngs, 0.98), q(lats, 0.98)]]
        m.fitBounds(bounds, { padding: 40, duration: 0, maxZoom: 13 })
        fitted.current = true
      }
    }
  }, [lines, placePoints, photoPoints, stationPoints, layers, styleReady, regionShapes, tileShapes])

  const modesShown = MODE_ORDER.filter((mode: Mode) => lines.features.some((f) => f.properties?.mode === mode))
  const withoutLine = trips.filter((t) => !t.virtual).length - lines.features.length

  return (
    <section className="card map-card">
      <div className="card-head">
        <h2>Kaart</h2>
        <div className="layer-toggles" role="group" aria-label="Kaartlagen">
          {([['routes', 'Routes'], ['places', 'Plekken'], ['photos', "Foto's"], ['stations', 'Stations'], ['heat', 'Hittekaart'], ['regions', 'Gebieden'], ['tiles', 'Tegels']] as const)
            .filter(([k]) => k !== 'stations' || stationList.length > 0).map(([k, label]) => (
            <label key={k} className="chip">
              <input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />
              {label}
            </label>
          ))}
        </div>
      </div>
      <div ref={container} className="map" />
      <div className="map-legend">
        {modesShown.map((m) => (
          <span key={m}><span className="swatch" style={{ background: MODES[m].color[dark ? 'dark' : 'light'] }} />{MODES[m].label}</span>
        ))}
        {layers.places && places.length > 0 && <span><span className="swatch round" style={{ background: dark ? '#efefef' : '#191919' }} />Plekken ({fmt0(places.length)})</span>}
        {layers.photos && shownPhotos.length > 0 && <span>📷 {fmt0(shownPhotos.length)} foto's</span>}
        {layers.stations && stationList.length > 0 && <span><span className="swatch round" style={{ background: MODES.train.color[dark ? 'dark' : 'light'] }} />{fmt0(stationList.length)} stations</span>}
        <span className="muted">- - - geschat (vlucht of alleen begin/eind)</span>
        {(layers.regions || layers.tiles) && ach.loading && <span className="muted">Gebieden en tegels berekenen…</span>}
        {layers.regions && ach.data && <span><span className="swatch round" style={{ background: dark ? '#338ced' : '#257de0', opacity: 0.5 }} />Bezochte gemeenten ({ach.data.regions.gemeenten.size}) en landen ({ach.data.regions.countries.size})</span>}
        {layers.tiles && ach.data && <span><span className="swatch round" style={{ borderRadius: 2, background: dark ? '#efefef' : '#191919', opacity: 0.3 }} />{fmt0(ach.data.tiles.tiles.size)} tegels · grootste vierkant {ach.data.tiles.maxSquare.size}×{ach.data.tiles.maxSquare.size} (zwart kader)</span>}
      </div>
      {routes && withoutLine > 0 && (
        <p className="muted small">{fmt0(withoutLine)} verplaatsingen hebben geen locatiegegevens en staan niet op de kaart.</p>
      )}
    </section>
  )
}

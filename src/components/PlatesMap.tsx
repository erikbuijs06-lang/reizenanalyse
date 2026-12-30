import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { FeatureCollection, Geometry } from 'geojson'
import { BASEMAPS, resolveBasemap } from '../map/styles'
import { useDarkMode } from '../lib/theme'
import { country, flagOf } from '../plates/data'
import { areaState, loadCountries, loadEurope, loadPlateAreas, MAPPABLE, type PlateArea } from '../plates/map'
import type { CountrySummary, PlateSighting } from '../plates/store'
import { fmt0 } from '../lib/format'
import { RegionInfoSheet } from './RegionInfo'
import type { InfoTarget } from '../lib/regionInfo'

maplibregl.setWorkerUrl(new URL(workerUrl, window.location.href).href)

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const day = (t: number) => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })

/** Overzichten: alle landen, of Europa met de kentekenregio's van elk land */
const OVERVIEW: Record<string, string> = { landen: '🌍 Landen', europa: '🗺️ Europa' }
const EUROPE: [[number, number], [number, number]] = [[-11, 35], [42, 70]]

/** Kaart van alle landen, heel Europa of één land: welke kentekenregio's je al zag en welke nog niet. */
export function PlatesMap({ summary, list }: { summary: Map<string, CountrySummary>; list: PlateSighting[] }) {
  const dark = useDarkMode()
  // Landen met een kaart: eerst die je het vaakst zag
  const options = useMemo(() => {
    const seen = [...summary.values()].filter((s) => MAPPABLE.has(s.code)).sort((a, b) => b.regions.size - a.regions.size || b.count - a.count).map((s) => s.code)
    return [...new Set(['europa', 'landen', ...seen, 'D', 'F', 'A', 'CH', 'PL', 'CZ', 'SK', 'SLO', 'HR', 'RO', 'BG', 'IRL', 'SRB', 'MNE', 'NMK', 'RKS', 'TR', 'UA', 'BY'])]
  }, [summary])
  const [sel, setSel] = useState(options[0])
  // Gebied waarvan je de informatie bekijkt (met de codes erbij)
  const [info, setInfo] = useState<{ target: InfoTarget; codes: string[]; country: string } | null>(null)
  const openInfo = useRef(setInfo)
  const pickRef = useRef(setSel)
  // Geladen grenzen, per land (zo hoort een oud antwoord nooit bij een ander land)
  const [loaded, setLoaded] = useState<{ sel: string; fc?: FeatureCollection<Geometry, PlateArea>; error?: boolean } | null>(null)
  useEffect(() => {
    let ok = true
    ;(sel === 'landen' ? loadCountries() : sel === 'europa' ? loadEurope() : loadPlateAreas(sel)).then((fc) => { if (ok) setLoaded({ sel, fc }) }).catch(() => { if (ok) setLoaded({ sel, error: true }) })
    return () => { ok = false }
  }, [sel])
  const areas = loaded?.sel === sel ? loaded.fc ?? null : null
  const error = loaded?.sel === sel && !!loaded.error

  const overview = sel in OVERVIEW
  const c = country(sel)
  // Gebieden met hun stand (0 nog niet, 1 deels, 2 helemaal) en een label voor op de kaart
  const data = useMemo<FeatureCollection | null>(() => areas && ({
    type: 'FeatureCollection',
    features: areas.features.map((f, i) => {
      const p = f.properties, sum = summary.get(p.country)
      // Een land: gezien of niet; een kentekenregio: geen, een deel of alle codes
      const state = p.land ? (sum ? 2 : 0) : areaState(p.codes, sum)
      return { ...f, id: i, properties: { ...p, land: !!p.land, codeList: p.codes.join(' '), state, label: p.land ? (p.country || '') : p.codes.slice(0, 3).join(' ') } }
    }),
  }), [areas, summary])
  // Tellen: op de landenkaart landen, anders kentekenregio's (Europa: van alle landen samen)
  const counts = useMemo(() => {
    const out = [0, 0, 0]
    for (const f of data?.features ?? []) if (!!f.properties!.land === (sel === 'landen') && (f.properties!.country || !f.properties!.land)) out[f.properties!.state as number]++
    return out
  }, [data, sel])
  const points = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: list.filter((x) => (overview || x.country === sel) && x.lat != null && x.lng != null).map((x) => ({ type: 'Feature', properties: { code: x.region ?? '' }, geometry: { type: 'Point', coordinates: [x.lng!, x.lat!] } })),
  }), [list, sel, overview])

  const summaryRef = useRef(summary)
  useEffect(() => { summaryRef.current = summary }, [summary])
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!el.current) return
    const m = new maplibregl.Map({ container: el.current, style: BASEMAPS[resolveBasemap('auto', dark)].style, center: [10, 51], zoom: 4.5, attributionControl: { compact: true } })
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.on('load', () => {
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#0b4f9c'
      m.addSource('areas', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addSource('sightings', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'areas-fill', type: 'fill', source: 'areas', paint: {
        'fill-color': ['match', ['get', 'state'], 2, accent, 1, accent, dark ? '#2a2f36' : '#ffffff'],
        'fill-opacity': ['match', ['get', 'state'], 2, 0.75, 1, 0.35, 0.35],
      } })
      m.addLayer({ id: 'areas-line', type: 'line', source: 'areas', paint: { 'line-color': dark ? '#6b7480' : '#8a929c', 'line-width': 0.6 } })
      m.addLayer({ id: 'land-label', type: 'symbol', source: 'areas', minzoom: 2.5, filter: ['all', ['get', 'land'], ['!=', ['get', 'label'], '']],
        layout: { 'text-field': ['get', 'label'], 'text-size': 12, 'text-font': ['Open Sans Bold', 'Noto Sans Bold'], 'text-allow-overlap': false },
        paint: { 'text-color': ['match', ['get', 'state'], 2, '#ffffff', dark ? '#d5dae0' : '#3a4048'], 'text-halo-color': ['match', ['get', 'state'], 2, accent, dark ? '#1a1d21' : '#ffffff'], 'text-halo-width': 1.2 } })
      m.addLayer({ id: 'areas-label', type: 'symbol', source: 'areas', minzoom: 5.6, filter: ['!', ['get', 'land']],
        layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Open Sans Bold', 'Noto Sans Bold'], 'text-allow-overlap': false },
        paint: { 'text-color': ['match', ['get', 'state'], 2, '#ffffff', dark ? '#d5dae0' : '#3a4048'], 'text-halo-color': ['match', ['get', 'state'], 2, accent, dark ? '#1a1d21' : '#ffffff'], 'text-halo-width': 1.2 } })
      m.addLayer({ id: 'sightings', type: 'circle', source: 'sightings', paint: { 'circle-radius': 4, 'circle-color': '#f2c200', 'circle-stroke-color': '#16191d', 'circle-stroke-width': 1 } })
      m.on('click', 'areas-fill', (e) => {
        const f = e.features?.[0]
        if (!f) return
        // Lijsten komen uit de kaart terug als tekst: daarom een eigen veld met de codes, gescheiden door spaties
        const codes = String(f.properties!.codeList ?? '').split(' ').filter(Boolean)
        const sum = summaryRef.current.get(String(f.properties!.country))
        const rows = codes.map((code) => {
          const r = sum?.regions.get(code)
          return `<div>${r ? '✓' : '○'} <strong>${esc(code)}</strong>${r ? ` · ${r.count}× · eerst op ${day(r.first)}` : ' · nog niet gezien'}</div>`
        }).join('')
        const name = String(f.properties!.name), cc = String(f.properties!.country)
        const isLand = f.properties!.land === true || f.properties!.land === 'true'
        // Een heel land: gezien of niet, en (als het kan) door naar de kaart met de regio's
        const landRow = isLand ? (sum ? `<div>✓ ${cc} · ${sum.count}× gezien · sinds ${day(sum.first)}${sum.regions.size ? ` · ${sum.regions.size} regio's` : ''}</div>` : `<div>○ ${cc ? `${esc(cc)} · ` : ''}nog niet gezien</div>`) : ''
        const toRegions = isLand && MAPPABLE.has(cc) ? `<div><button class="link small popup-regions">Kentekenregio's van ${esc(name)} →</button></div>` : ''
        const pop = new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setHTML(`<strong>${esc(name)}</strong>${landRow}${rows}${toRegions}<button class="link small popup-info">ℹ️ Over ${esc(name)}</button>`).addTo(m)
        pop.getElement().querySelector('.popup-regions')?.addEventListener('click', () => { pop.remove(); pickRef.current(cc) })
        pop.getElement().querySelector('.popup-info')?.addEventListener('click', () => {
          pop.remove()
          openInfo.current({ target: { key: String(f.properties!.info), name, country: country(cc)?.name }, codes, country: cc })
        })
      })
      m.on('mouseenter', 'areas-fill', () => { m.getCanvas().style.cursor = 'pointer' })
      m.on('mouseleave', 'areas-fill', () => { m.getCanvas().style.cursor = '' })
      setReady(true)
    })
    map.current = m
    return () => { m.remove(); map.current = null }
  }, [dark])
  // Gegevens op de kaart, en inzoomen op het land als je een ander land kiest
  const fittedFor = useRef('')
  useEffect(() => {
    const m = map.current
    if (!m || !ready || !data) return
    ;(m.getSource('areas') as maplibregl.GeoJSONSource).setData(data)
    ;(m.getSource('sightings') as maplibregl.GeoJSONSource).setData(points)
    if (fittedFor.current === sel || !data.features.length) return
    fittedFor.current = sel
    if (overview) { m.fitBounds(EUROPE, { padding: 10, duration: 0 }); return }
    const b = new maplibregl.LngLatBounds()
    const walk = (x: unknown): void => { if (Array.isArray(x) && typeof x[0] === 'number') b.extend(x as [number, number]); else if (Array.isArray(x)) x.forEach(walk) }
    for (const f of data.features) walk((f.geometry as { coordinates: unknown }).coordinates)
    m.fitBounds(b, { padding: 20, duration: 0 })
  }, [data, points, ready, sel, overview])

  return (
    <div className="plates-map">
      <div className="plates-map-countries">
        {options.map((code) => {
          const cc = country(code)
          if (OVERVIEW[code]) return <button key={code} className={`plate-chip overview ${code === sel ? 'exact' : ''}`} onClick={() => setSel(code)}>{OVERVIEW[code]}</button>
          return <button key={code} className={`plate-chip ${code === sel ? 'exact' : ''}`} onClick={() => setSel(code)}>{flagOf(cc?.iso2 ?? '')} {code}</button>
        })}
      </div>
      <div className="plates-map-legend small">
        {overview && <span className="muted">{sel === 'landen' ? 'Landen:' : 'Kentekenregio’s:'}</span>}
        <span><i className="sw seen" /> Gezien {fmt0(counts[2])}</span>
        {counts[1] > 0 && <span><i className="sw part" /> Deels {fmt0(counts[1])}</span>}
        <span><i className="sw none" /> Nog niet {fmt0(counts[0])}</span>
        {points.features.length > 0 && <span><i className="sw dot" /> Waar je ze zag</span>}
      </div>
      <div className="plates-map-canvas" ref={el}>
        {!areas && !error && <div className="plates-map-note">{sel === 'europa' ? 'Kaart van Europa met alle kentekenregio’s laden…' : sel === 'landen' ? 'Landenkaart laden…' : `Kaart van ${c?.name ?? sel} laden…`}</div>}
        {error && <div className="plates-map-note">De kaart kon niet laden. Probeer het later nog eens.</div>}
      </div>
      {info && (
        <RegionInfoSheet target={info.target} onClose={() => setInfo(null)} extra={
          <div className="region-plates">
            {info.codes.map((code) => { const r = summary.get(info.country)?.regions.get(code); return <span key={code} className={`plate-chip ${r ? 'seen' : ''}`}>{r ? '✓' : '○'} <strong>{code}</strong>{r ? ` · ${r.count}×` : ' · nog niet'}</span> })}
          </div>
        } />
      )}
      <p className="muted small">{sel === 'europa' ? 'Alle landen met kentekenregio’s tegelijk; de andere landen kleuren als heel land. ' : sel === 'landen' ? 'Elk land dat je zag, ongeacht regio’s. ' : ''}Tik op een gebied voor de codes en informatie over het gebied. {counts[1] > 0 || ['D', 'SK', 'HR', 'UA', 'BG'].includes(sel) ? 'Heeft een gebied meerdere codes (zoals een Duitse Kreis met oude codes, of Oekraïense regio’s met twee lettercombinaties), dan kleurt het lichtblauw tot je ze allemaal hebt. ' : ''}{sel === 'SLO' ? 'Slovenië is bij benadering: elke gemeente valt bij de dichtstbijzijnde registratieplaats. ' : ''}Grenzen: OpenStreetMap-bijdragers (ODbL), Natural Earth en Eurostat; codes ook uit Wikidata en Wikipedia.</p>
    </div>
  )
}

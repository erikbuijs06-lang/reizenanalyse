import { Fragment, useState } from 'react'
import { BASEMAPS, type Basemap } from '../map/styles'

export type ColorMode = 'mode' | 'year' | 'glow'
export interface Layers {
  routes: boolean; places: boolean; photos: boolean; stations: boolean
  heat: boolean; regions: boolean; tiles: boolean; fog: boolean
  /** Ritten waarvoor geen weg gevonden is (rechte lijnen) */
  unmatched: boolean
  /** Google Maps-geschiedenis: zoekopdrachten, opgevraagde routes, bekeken plekken */
  maps: boolean
  /** Gebieden ingekleurd naar hoe goed je ze kent */
  knowledge: boolean
  /** Straten die je al zag (voor gemeenten waarvan je de straten ophaalde) */
  streets: boolean
  /** Snelwegen en N-wegen: gereden of nog niet */
  motorways: boolean
  /** Stappen uit Polarsteps, met je beschrijving */
  steps: boolean
  /** Beklommen bergtoppen */
  peaks: boolean
  /** Plekken op je verlanglijst */
  wishes: boolean
}

interface Props {
  basemap: Basemap; onBasemap: (b: Basemap) => void
  globe: boolean; onGlobe: (g: boolean) => void
  terrain: boolean; onTerrain: (t: boolean) => void
  arcs: boolean; onArcs: (a: boolean) => void; hasFlights: boolean
  color: ColorMode; onColor: (c: ColorMode) => void
  layers: Layers; onLayers: (l: Partial<Layers>) => void
  /** Gebiedskennis tonen per landen, regio's of gemeenten */
  knowLevels?: { value: string; options: [string, string][]; onChange: (v: string) => void }
  hasStations: boolean; hasPhotos: boolean; hasPlaces: boolean; hasUnmatched: boolean; hasMaps: boolean; hasStreets: boolean; hasSteps: boolean; hasWishes: boolean
}

const LAYER_INFO: [keyof Layers, string, string][] = [
  ['routes', 'Routes', 'Al je verplaatsingen'],
  ['unmatched', 'Ritten zonder weg', 'Ritten waarvoor geen weg gevonden is (als stippellijn)'],
  ['photos', "Foto's", "Foto's met locatie"],
  ['wishes', 'Verlanglijst', 'Plekken die je nog wilt bezoeken (tab Kennis)'],
  ['peaks', 'Toppen', 'Bergtoppen waar je tochten langs kwamen (tab Kennis → Beklommen toppen)'],
  ['steps', 'Polarsteps', 'Je stappen uit Polarsteps, met wat je erover schreef'],
  ['places', 'Plekken', 'Waar je verbleef'],
  ['stations', 'Stations', 'Waar je in- en uitcheckte'],
  ['heat', 'Hittekaart', 'Waar je de meeste tijd doorbracht'],
  ['maps', 'Maps-geschiedenis', 'Waar je zocht, routes opvroeg en op de kaart rondkeek (Google Maps)'],
  ['regions', 'Gebieden', 'Bezochte gemeenten, regio’s en landen'],
  ['knowledge', 'Gebiedskennis', 'Gebieden gekleurd naar hoe goed je ze kent (0-100)'],
  ['motorways', 'Snelwegen en N-wegen', 'Welke A- en N-wegen je al reed (rood/geel) en welke nog niet (grijs)'],
  ['streets', 'Ontdekte straten', 'Welke straten je al zag in de gemeenten die je ophaalde (tab Kennis)'],
  ['tiles', 'Tegels', 'Ontdekte vakjes op eigen kracht'],
  ['fog', 'Kraskaart', 'De wereld is donker waar je nog niet was'],
]

/** Bedieningspaneel dat over de kaart zweeft. */
export function MapControls(p: Props) {
  // Op een telefoon begint het paneel dicht, anders bedekt het de halve kaart
  const [open, setOpen] = useState(false)
  const available = (k: keyof Layers) => (k === 'stations' ? p.hasStations : k === 'photos' ? p.hasPhotos : k === 'places' || k === 'heat' ? p.hasPlaces : k === 'unmatched' ? p.hasUnmatched : k === 'maps' ? p.hasMaps : k === 'streets' ? p.hasStreets : k === 'steps' ? p.hasSteps : k === 'wishes' ? p.hasWishes : true)
  return (
    <div className={`map-panel ${open ? 'open' : ''}`}>
      <button className="map-panel-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? '✕' : '☰'} <span>Kaart</span>
      </button>
      {open && (
        <div className="map-panel-body">
          <div className="map-panel-group">
            <div className="map-panel-title">Achtergrond</div>
            <div className="map-chips">
              {(['auto', 'light', 'dark', 'satellite', 'terrain'] as Basemap[]).map((b) => (
                <button key={b} aria-pressed={p.basemap === b} onClick={() => p.onBasemap(b)}>{b === 'auto' ? 'Auto' : BASEMAPS[b].label}</button>
              ))}
            </div>
          </div>
          <div className="map-panel-group">
            <div className="map-panel-title">Weergave</div>
            <div className="map-chips">
              <button aria-pressed={p.globe} onClick={() => p.onGlobe(!p.globe)} title="Toon de aarde als bol (mooi voor vluchten)">🌍 Globe</button>
              <button aria-pressed={p.terrain} onClick={() => p.onTerrain(!p.terrain)} title="Bergen en dalen in 3D (sleep met rechtermuisknop om te kantelen)">⛰️ 3D-terrein</button>
              {p.hasFlights && <button aria-pressed={p.arcs} onClick={() => p.onArcs(!p.arcs)} title="Vluchten als bogen door de lucht (kantel de kaart om ze goed te zien)">✈️ 3D-bogen</button>}
            </div>
          </div>
          <div className="map-panel-group">
            <div className="map-panel-title">Kleur van routes</div>
            <div className="map-chips">
              <button aria-pressed={p.color === 'mode'} onClick={() => p.onColor('mode')}>Vervoer</button>
              <button aria-pressed={p.color === 'year'} onClick={() => p.onColor('year')}>Jaar</button>
              <button aria-pressed={p.color === 'glow'} onClick={() => p.onColor('glow')} title="Hoe vaker je ergens kwam, hoe feller">✨ Gloed</button>
            </div>
          </div>
          <div className="map-panel-group">
            <div className="map-panel-title">Lagen</div>
            {LAYER_INFO.filter(([k]) => available(k)).map(([k, label, hint]) => (
              <Fragment key={k}>
                <label className="map-layer" title={hint}>
                  <input type="checkbox" checked={p.layers[k]} onChange={(e) => p.onLayers({ [k]: e.target.checked })} />
                  <span>{label}</span>
                </label>
                {k === 'knowledge' && p.layers.knowledge && p.knowLevels && (
                  <div className="map-chips map-sub" role="group" aria-label="Gebiedskennis tonen per">
                    {p.knowLevels.options.map(([v, l]) => <button key={v} aria-pressed={p.knowLevels!.value === v} onClick={() => p.knowLevels!.onChange(v)}>{l}</button>)}
                  </div>
                )}
              </Fragment>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

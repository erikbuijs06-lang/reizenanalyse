import type { StyleSpecification } from 'maplibre-gl'

export type Basemap = 'auto' | 'light' | 'dark' | 'satellite' | 'terrain'

const raster = (id: string, tiles: string[], attribution: string, maxzoom = 19): StyleSpecification => ({
  version: 8,
  sources: { [id]: { type: 'raster', tiles, tileSize: 256, attribution, maxzoom } },
  layers: [{ id, type: 'raster', source: id }],
})

/** Gratis kaartachtergronden (geen account of sleutel nodig). */
export const BASEMAPS: Record<Exclude<Basemap, 'auto'>, { label: string; style: string | StyleSpecification; dark: boolean }> = {
  light: { label: 'Licht', dark: false, style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json' },
  dark: { label: 'Donker', dark: true, style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json' },
  satellite: {
    label: 'Satelliet', dark: true,
    style: raster('satelliet', ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      'Luchtfoto’s © Esri, Maxar, Earthstar Geographics'),
  },
  terrain: {
    label: 'Terrein', dark: false,
    style: raster('terrein', ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
      'Kaart © OpenTopoMap (CC-BY-SA), data © OpenStreetMap-bijdragers', 17),
  },
}

/** Hoogtedata voor 3D-terrein (open data van Mapzen/AWS, "terrarium"-formaat). */
export const DEM_SOURCE = {
  type: 'raster-dem' as const,
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  encoding: 'terrarium' as const,
  tileSize: 256,
  maxzoom: 14,
  attribution: 'Hoogtedata © Mapzen, AWS Open Data',
}

export const resolveBasemap = (b: Basemap, prefersDark: boolean): Exclude<Basemap, 'auto'> => (b === 'auto' ? (prefersDark ? 'dark' : 'light') : b)

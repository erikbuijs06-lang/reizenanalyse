import exifr from 'exifr'
import type { Photo, Thumb } from '../types'
import type { SourceFile } from './files'

const IMAGE_RE = /\.(jpe?g|png|webp|gif|heic|heif|tiff?|dng|avif)$/i
const VIDEO_RE = /\.(mp4|mov|m4v|3gp|avi|mkv)$/i
/** Afbeeldingen die de browser zelf kan verkleinen tot voorbeeld. */
const DECODABLE_RE = /\.(jpe?g|png|webp|gif|avif)$/i

export const isMedia = (p: string) => IMAGE_RE.test(p) || VIDEO_RE.test(p)

interface Sidecar {
  title?: string
  url?: string
  photoTakenTime?: { timestamp?: string }
  creationTime?: { timestamp?: string }
  geoData?: { latitude?: number; longitude?: number }
  geoDataExif?: { latitude?: number; longitude?: number }
}

const validGeo = (g?: { latitude?: number; longitude?: number }) =>
  g && typeof g.latitude === 'number' && typeof g.longitude === 'number' &&
  !(g.latitude === 0 && g.longitude === 0) && Math.abs(g.latitude) <= 90 && Math.abs(g.longitude) <= 180
    ? { lat: g.latitude, lng: g.longitude } : undefined

/** Leest het JSON-bestand dat Google Takeout naast elke foto zet. Undefined als het geen fotobestand is. */
export function parseSidecar(json: unknown): { title: string; takenAt: number; lat?: number; lng?: number; url?: string } | undefined {
  if (!json || typeof json !== 'object') return undefined
  const s = json as Sidecar
  const ts = Number(s.photoTakenTime?.timestamp ?? s.creationTime?.timestamp)
  if (!s.title || !s.photoTakenTime || !Number.isFinite(ts)) return undefined
  const geo = validGeo(s.geoData) ?? validGeo(s.geoDataExif)
  return { title: s.title, takenAt: ts * 1000, ...geo, url: s.url }
}

/**
 * Welke foto hoort bij dit JSON-bestand? Google gebruikt o.a.:
 *   IMG_1.jpg.json · IMG_1.jpg.supplemental-metadata.json · IMG_1.jpg.supplemen.json (ingekort)
 *   IMG_1.jpg(1).json of IMG_1.jpg.supplemental-metadata(1).json  →  hoort bij IMG_1(1).jpg
 */
export function sidecarTarget(sidecarName: string): string | undefined {
  const m = sidecarName.match(/^(.*?)(?:\.s(?:u(?:p(?:p(?:l(?:e(?:m(?:e(?:n(?:t(?:a(?:l(?:-(?:m(?:e(?:t(?:a(?:d(?:a(?:t(?:a)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?(\(\d+\))?\.json$/i)
  if (!m || !m[1]) return undefined
  const base = m[1]
  const dup = m[2]
  if (!dup) return base
  const dot = base.lastIndexOf('.')
  return dot > 0 ? `${base.slice(0, dot)}${dup}${base.slice(dot)}` : base + dup
}

const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1)
const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const albumOf = (p: string) => nameOf(dirOf(p).replace(/\/$/, '')) || undefined

/** Als een naam te lang is, kort Takeout de afbeeldingsnaam óók in (tot 47 tekens + extensie). */
function findImage(dirIndex: Map<string, SourceFile>, dir: string, candidates: string[]): SourceFile | undefined {
  for (const c of candidates) {
    const hit = dirIndex.get((dir + c).toLowerCase())
    if (hit) return hit
  }
  return undefined
}

export interface PhotoImportProgress { phase: 'lezen' | 'exif' | 'voorbeelden'; done: number; total: number }

export interface PhotoImportResult {
  photos: Photo[]
  /** Fotobestanden die bij een foto horen, om straks voorbeelden van te maken. */
  thumbSources: Map<string, SourceFile>
  withoutLocation: number
}

/** Zoekt alle foto's met locatie in de gegeven bestanden (Takeout-zips en/of mappen met foto's). */
export async function findPhotos(files: SourceFile[], onProgress?: (p: PhotoImportProgress) => void): Promise<PhotoImportResult> {
  const media = new Map<string, SourceFile>()
  for (const f of files) if (isMedia(f.path)) media.set(f.path.toLowerCase(), f)
  const sidecars = files.filter((f) => /\.json$/i.test(f.path) && !/(^|\/)(metadata|print-subscriptions|shared_album_comments|user-generated-memory-titles)\.json$/i.test(f.path))

  const photos = new Map<string, Photo>()
  const thumbSources = new Map<string, SourceFile>()
  const claimed = new Set<string>()
  let withoutLocation = 0

  let done = 0
  for (const sc of sidecars) {
    if (++done % 200 === 0) onProgress?.({ phase: 'lezen', done, total: sidecars.length })
    let info: ReturnType<typeof parseSidecar>
    try { info = parseSidecar(JSON.parse(await sc.text())) } catch { continue }
    if (!info) continue
    const dir = dirOf(sc.path)
    const target = sidecarTarget(nameOf(sc.path))
    const img = findImage(media, dir, [target, info.title].filter((x): x is string => !!x))
    if (img) claimed.add(img.path.toLowerCase())
    if (info.lat === undefined || info.lng === undefined) { withoutLocation++; continue }
    const name = img ? nameOf(img.path) : info.title
    const id = info.url ?? `${name}|${info.takenAt}`
    if (!photos.has(id)) {
      photos.set(id, {
        id, source: 'google-photos', takenAt: info.takenAt, lat: info.lat, lng: info.lng, name,
        url: info.url, album: albumOf(sc.path), video: VIDEO_RE.test(name) || undefined,
      })
      if (img && DECODABLE_RE.test(img.path)) thumbSources.set(id, img)
    }
  }

  // Foto's zonder JSON ernaast (bijv. een map van je telefoon): locatie uit de EXIF-gegevens halen.
  const loose = [...media.values()].filter((f) => !claimed.has(f.path.toLowerCase()) && IMAGE_RE.test(f.path))
  done = 0
  for (const f of loose) {
    if (++done % 50 === 0) onProgress?.({ phase: 'exif', done, total: loose.length })
    try {
      const exif = await exifr.parse(await (await f.head(256 * 1024)).arrayBuffer(), { tiff: true, exif: true, gps: true, xmp: false, icc: false, iptc: false, jfif: false, ihdr: false })
      const lat = exif?.latitude, lng = exif?.longitude
      if (typeof lat !== 'number' || typeof lng !== 'number' || (lat === 0 && lng === 0)) { withoutLocation++; continue }
      const when: Date | undefined = exif.DateTimeOriginal ?? exif.CreateDate
      const takenAt = when instanceof Date ? when.getTime() : NaN
      const name = nameOf(f.path)
      const id = `${name}|${Number.isNaN(takenAt) ? f.size : takenAt}`
      if (photos.has(id)) continue
      photos.set(id, { id, source: 'folder', takenAt: Number.isNaN(takenAt) ? 0 : takenAt, lat, lng, name, album: albumOf(f.path) })
      if (DECODABLE_RE.test(f.path)) thumbSources.set(id, f)
    } catch {
      withoutLocation++
    }
  }
  return { photos: [...photos.values()], thumbSources, withoutLocation }
}

/** Maakt een voorbeeld (480 px breed: scherp genoeg voor omslagen, klein genoeg voor duizenden foto's). */
export async function makeThumb(blob: Blob): Promise<Blob | undefined> {
  try {
    const bmp = await createImageBitmap(blob, { resizeWidth: 480, resizeQuality: 'medium' })
    const h = Math.round((bmp.height / bmp.width) * 480) || 480
    const canvas = new OffscreenCanvas(480, h)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, 480, h)
    bmp.close()
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.72 })
  } catch {
    return undefined // bijv. een kapot bestand
  }
}

/** Grote versie voor volledig scherm: langste zijde 1920 px, scherp op telefoon en laptop. */
export async function makeLarge(blob: Blob, edge = 1920): Promise<Blob | undefined> {
  try {
    const probe = await createImageBitmap(blob)
    const scale = Math.min(1, edge / Math.max(probe.width, probe.height))
    const w = Math.round(probe.width * scale), h = Math.round(probe.height * scale)
    probe.close()
    const bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
    const canvas = new OffscreenCanvas(w, h)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0)
    bmp.close()
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 })
  } catch {
    return undefined
  }
}

/**
 * Maakt voorbeelden voor alle foto's en geeft ze in porties door om op te slaan,
 * zodat er bij een grote import onderweg al iets bewaard is.
 * Met `large`: voor die foto's ook een versie in hoge kwaliteit (via `saveLarge`).
 */
export async function makeThumbs(
  sources: Map<string, SourceFile>,
  save: (thumbs: Thumb[]) => Promise<void>,
  onProgress?: (p: PhotoImportProgress) => void,
  skip: Set<string> = new Set(),
  large?: { ids: Set<string>; skip: Set<string>; save: (l: Thumb[]) => Promise<void> },
) {
  const wantsLarge = (id: string) => !!large && large.ids.has(id) && !large.skip.has(id)
  const todo = [...sources].filter(([id]) => !skip.has(id) || wantsLarge(id))
  const total = todo.length
  let done = 0
  let batch: Thumb[] = []
  let bigBatch: Thumb[] = []
  const worker = async () => {
    for (;;) {
      const next = todo.pop()
      if (!next) return
      const [id, src] = next
      try {
        const blob = await src.blob()
        if (!skip.has(id)) {
          const t = await makeThumb(blob)
          if (t) batch.push({ id, blob: t })
        }
        if (wantsLarge(id)) {
          const l = await makeLarge(blob)
          if (l) bigBatch.push({ id, blob: l })
        }
      } catch { /* overslaan */ }
      done++
      if (batch.length >= 100) { const b = batch; batch = []; await save(b) }
      if (bigBatch.length >= 20) { const b = bigBatch; bigBatch = []; await large!.save(b) }
      if (done % 20 === 0) onProgress?.({ phase: 'voorbeelden', done, total })
    }
  }
  await Promise.all([worker(), worker(), worker()])
  if (batch.length) await save(batch)
  if (bigBatch.length) await large!.save(bigBatch)
}

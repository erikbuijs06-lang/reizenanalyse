/**
 * Foto's betrouwbaar openen, ook HEIC (het standaardformaat van iPhone-camera's):
 * 1. snel via createImageBitmap, en controleren dat het beeld niet leeg of zwart is (Safari doet dat soms bij HEIC);
 * 2. anders via een gewoon <img> (Safari leest HEIC daarmee wel goed);
 * 3. anders, voor HEIC, met een omzetter die pas geladen wordt als hij echt nodig is (Chrome, Edge, Firefox).
 */
export interface Decoded { source: CanvasImageSource; width: number; height: number; close: () => void }

const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']

/** Is dit een HEIC/HEIF-bestand? Op naam, type of de eerste bytes. */
export async function looksHeic(blob: Blob, name = ''): Promise<boolean> {
  if (/\.hei[cf]$/i.test(name) || /hei[cf]/i.test(blob.type)) return true
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer())
  const brand = String.fromCharCode(...head.slice(8, 12))
  return String.fromCharCode(...head.slice(4, 8)) === 'ftyp' && HEIC_BRANDS.includes(brand)
}

function smallCanvas(w: number, h: number) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  return c
}

/** Leeg of (bijna) helemaal zwart? Dan is het openen eigenlijk mislukt. */
export function isBlank(source: CanvasImageSource, width: number, height: number): boolean {
  if (!width || !height) return true
  const c = smallCanvas(24, 24)
  const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) return false
  ctx.drawImage(source, 0, 0, 24, 24)
  const d = ctx.getImageData(0, 0, 24, 24).data
  let max = 0
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 8) max = Math.max(max, d[i], d[i + 1], d[i + 2]) }
  return max < 14
}

async function viaBitmap(blob: Blob): Promise<Decoded | undefined> {
  const bmp = await createImageBitmap(blob)
  if (isBlank(bmp, bmp.width, bmp.height)) { bmp.close(); return undefined }
  return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
}

async function viaImg(blob: Blob): Promise<Decoded | undefined> {
  if (typeof document === 'undefined') return undefined
  const url = URL.createObjectURL(blob)
  const img = new Image()
  img.src = url
  try { await img.decode() } catch { URL.revokeObjectURL(url); return undefined }
  if (isBlank(img, img.naturalWidth, img.naturalHeight)) { URL.revokeObjectURL(url); return undefined }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) }
}

async function viaHeicConverter(blob: Blob): Promise<Decoded | undefined> {
  const { heicTo } = await import('heic-to')
  const bmp = await heicTo({ blob, type: 'bitmap' })
  if (isBlank(bmp, bmp.width, bmp.height)) { bmp.close(); return undefined }
  return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
}

export async function decodeImage(blob: Blob, name = ''): Promise<Decoded | undefined> {
  for (const step of [viaBitmap, viaImg]) {
    const r = await step(blob).catch(() => undefined)
    if (r) return r
  }
  if (await looksHeic(blob, name).catch(() => false)) return viaHeicConverter(blob).catch(() => undefined)
  return undefined
}

/** Een geopende foto verkleinen tot een JPEG (breedte óf langste zijde begrensd). */
export async function toJpeg(img: Decoded, opts: { width?: number; edge?: number; quality: number }): Promise<Blob> {
  const scale = opts.width ? opts.width / img.width : Math.min(1, (opts.edge ?? img.width) / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale))
  const c = smallCanvas(w, h)
  const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img.source, 0, 0, w, h)
  if ('convertToBlob' in c) return c.convertToBlob({ type: 'image/jpeg', quality: opts.quality })
  return new Promise((res, rej) => (c as HTMLCanvasElement).toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/jpeg', opts.quality))
}

/** Is een opgeslagen voorbeeld leeg of zwart (van een eerdere, mislukte HEIC-import)? */
export async function isBlankImage(blob: Blob): Promise<boolean> {
  try {
    const bmp = await createImageBitmap(blob)
    const blank = isBlank(bmp, bmp.width, bmp.height)
    bmp.close()
    return blank
  } catch {
    return true
  }
}

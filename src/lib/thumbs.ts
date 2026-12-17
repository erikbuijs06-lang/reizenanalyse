import { db } from '../db'

const cache = new Map<string, Promise<string | undefined>>()

/** Geeft een adres (object-URL) voor het voorbeeld van een foto, of undefined als er (nog) geen is. */
export function thumbUrl(id: string): Promise<string | undefined> {
  let p = cache.get(id)
  if (!p) {
    p = db.thumbs.get(id).then((t) => {
      // "Nog geen voorbeeld" niet onthouden: misschien wordt het zo meteen gemaakt.
      if (!t) cache.delete(id)
      return t ? URL.createObjectURL(t.blob) : undefined
    })
    cache.set(id, p)
  }
  return p
}

const largeCache = new Map<string, Promise<string | undefined>>()
/** Foto in hoge kwaliteit als die er is, anders het voorbeeld. */
export function largeUrl(id: string): Promise<string | undefined> {
  let p = largeCache.get(id)
  if (!p) {
    p = db.large.get(id).then((l) => {
      if (!l) { largeCache.delete(id); return thumbUrl(id) }
      return URL.createObjectURL(l.blob)
    })
    largeCache.set(id, p)
  }
  return p
}

/**
 * Vult alle <img data-thumb="id"> binnen een element met het juiste voorbeeld.
 * Zonder voorbeeld krijgt het omringende element de klasse "no-thumb" (toont een 📷).
 */
export function fillThumbs(root: ParentNode) {
  root.querySelectorAll<HTMLImageElement>('img[data-thumb]').forEach(async (img) => {
    const url = await thumbUrl(img.dataset.thumb!)
    if (url) {
      img.src = url
      img.parentElement?.classList.remove('no-thumb')
    } else img.parentElement?.classList.add('no-thumb')
  })
}

/** Een voorbeeld vergeten (bijv. na het opruimen van een zwart voorbeeld), zodat het niet meer uit het geheugen komt. */
export function forgetThumbUrl(id: string) {
  for (const c of [cache, largeCache]) { const p = c.get(id); if (p) { c.delete(id); p.then((u) => { if (u?.startsWith('blob:')) URL.revokeObjectURL(u) }) } }
}

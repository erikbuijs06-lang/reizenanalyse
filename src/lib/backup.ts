import { gzipSync, gunzipSync, strFromU8, strToU8 } from 'fflate'
import { db } from '../db'
import type { PlateFriend, PlateRound, PlateSighting } from '../plates/store'
import type { MapsItem, Photo, RoadRoute, Route, Trip, TripEdit, Visit , JournalStep, Wish, JourneyEdit } from '../types'

const LAST_BACKUP = 'mijn-reizen:laatste-backup'
const LAST_IMPORT = 'mijn-reizen:laatste-import'

export interface BackupFile {
  app: 'mijn-reizen'
  version: 1
  createdAt: number
  trips: Trip[]
  visits: Visit[]
  routes: Route[]
  photos: Photo[]
  roads?: RoadRoute[]
  maps?: MapsItem[]
  edits?: TripEdit[]
  steps?: JournalStep[]
  wishes?: Wish[]
  /** Voorbeeldfoto's als base64 (optioneel, maakt het bestand groter). */
  thumbs?: { id: string; type: string; data: string }[]
  journeyEdits?: JourneyEdit[]
  plates?: PlateSighting[]
  plateRounds?: PlateRound[]
  plateFriends?: PlateFriend[]
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
function fromBase64(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** Pakt alles in de database in één gecomprimeerd bestand. */
export async function createBackup(includeThumbs: boolean): Promise<Blob> {
  const [trips, visits, routes, photos, roads, maps, edits, steps, wishes, journeyEdits, plates, plateRounds, plateFriends] = await Promise.all([db.trips.toArray(), db.visits.toArray(), db.routes.toArray(), db.photos.toArray(), db.roads.toArray(), db.maps.toArray(), db.edits.toArray(), db.steps.toArray(), db.wishes.toArray(), db.journeyEdits.toArray(), db.plates.toArray(), db.plateRounds.toArray(), db.plateFriends.toArray()])
  const file: BackupFile = { app: 'mijn-reizen', version: 1, createdAt: Date.now(), trips, visits, routes, photos, roads, maps, edits, steps, wishes, journeyEdits, plates, plateRounds, plateFriends }
  if (includeThumbs) {
    const all = await db.thumbs.toArray()
    file.thumbs = await Promise.all(all.map(async (t) => ({ id: t.id, type: t.blob.type, data: toBase64(new Uint8Array(await t.blob.arrayBuffer())) })))
  }
  const gz = gzipSync(strToU8(JSON.stringify(file)), { level: 6 })
  return new Blob([gz as BlobPart], { type: 'application/gzip' })
}

export function backupFileName(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `mijn-reizen-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json.gz`
}

export async function downloadBackup(includeThumbs: boolean) {
  const blob = await createBackup(includeThumbs)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = backupFileName()
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  localStorage.setItem(LAST_BACKUP, String(Date.now()))
  return blob.size
}

export function readBackup(bytes: Uint8Array): BackupFile {
  let text: string
  try { text = strFromU8(gunzipSync(bytes)) } catch { text = strFromU8(bytes) }
  let data: BackupFile
  try { data = JSON.parse(text) as BackupFile } catch { throw new Error('Dit is geen back-up van Mijn Reizen (kies het bestand mijn-reizen-backup-….json.gz).') }
  if (data?.app !== 'mijn-reizen' || !Array.isArray(data.trips)) throw new Error('Dit is geen back-up van Mijn Reizen.')
  return data
}

/**
 * Is dit een back-up van Mijn Reizen? Op inhoud, niet op naam: via WhatsApp of een downloadmap verandert de naam vaak
 * (bijv. "…json (1).gz" of zonder ".gz"), en sommige telefoons pakken het bestand al uit tot gewone JSON.
 */
export async function looksLikeBackup(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer())
  if (head[0] === 0x1f && head[1] === 0x8b) return true // gzip (Takeout-zips beginnen met "PK")
  return /^\s*\{\s*"app"\s*:\s*"mijn-reizen"/.test(new TextDecoder().decode(head))
}

const SAFETY_ID = 'vorige'

/**
 * Bewaart een kopie van alles wat er nu is (met voorbeeldfoto's), zodat terugzetten of wissen ongedaan kan.
 * Alleen als er iets te bewaren valt: een lege app overschrijft een eerdere kopie niet.
 */
export async function saveSafetyCopy(reason: 'restore' | 'clear') {
  const [trips, plates, visits, photos] = await Promise.all([db.trips.count(), db.plates.count(), db.visits.count(), db.photos.count()])
  if (!trips && !plates && !visits && !photos) return
  await db.safety.put({ id: SAFETY_ID, at: Date.now(), reason, trips, plates, blob: await createBackup(true) })
}
export const getSafetyCopy = () => db.safety.get(SAFETY_ID)
export const dropSafetyCopy = () => db.safety.delete(SAFETY_ID)

/** Zet de bewaarde kopie terug. Wat er nu staat wordt op zijn beurt bewaard, dus ook dit kan weer ongedaan. */
export async function undoWithSafetyCopy(): Promise<BackupFile> {
  const s = await getSafetyCopy()
  if (!s) throw new Error('Er is geen kopie om terug te zetten.')
  return restoreBackup(s.blob)
}

/** Vervangt alle gegevens door die uit de back-up. Wat er stond, wordt eerst bewaard (zie saveSafetyCopy). */
export async function restoreBackup(file: Blob): Promise<BackupFile> {
  const data = readBackup(new Uint8Array(await file.arrayBuffer()))
  await saveSafetyCopy('restore')
  await db.transaction('rw', [db.trips, db.visits, db.routes, db.photos, db.thumbs, db.roads, db.maps, db.edits, db.steps, db.wishes, db.journeyEdits, db.plates, db.plateRounds, db.plateFriends], async () => {
    await Promise.all([db.trips.clear(), db.visits.clear(), db.routes.clear(), db.photos.clear(), db.thumbs.clear(), db.roads.clear(), db.maps.clear(), db.edits.clear(), db.steps.clear(), db.wishes.clear(), db.journeyEdits.clear(), db.plates.clear(), db.plateRounds.clear(), db.plateFriends.clear()])
    await db.trips.bulkPut(data.trips)
    await db.visits.bulkPut(data.visits ?? [])
    await db.routes.bulkPut(data.routes ?? [])
    await db.photos.bulkPut(data.photos ?? [])
    await db.roads.bulkPut(data.roads ?? [])
    await db.maps.bulkPut(data.maps ?? [])
    await db.edits.bulkPut(data.edits ?? [])
    await db.steps.bulkPut(data.steps ?? [])
    await db.wishes.bulkPut(data.wishes ?? [])
    await db.journeyEdits.bulkPut(data.journeyEdits ?? [])
    await db.plates.bulkPut(data.plates ?? [])
    await db.plateRounds.bulkPut(data.plateRounds ?? [])
    await db.plateFriends.bulkPut(data.plateFriends ?? [])
    if (data.thumbs?.length) await db.thumbs.bulkPut(data.thumbs.map((t) => ({ id: t.id, blob: new Blob([fromBase64(t.data) as BlobPart], { type: t.type || 'image/jpeg' }) })))
  })
  localStorage.setItem(LAST_BACKUP, String(Date.now()))
  return data
}

export const lastBackupAt = () => Number(localStorage.getItem(LAST_BACKUP)) || undefined
export const lastImportAt = () => Number(localStorage.getItem(LAST_IMPORT)) || undefined
export const markImported = () => localStorage.setItem(LAST_IMPORT, String(Date.now()))

/** Vraagt de browser om de gegevens nooit zomaar op te ruimen (bijv. bij weinig schijfruimte). */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (await navigator.storage?.persisted?.()) return true
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

export async function storageInfo() {
  const [trips, visits, photos, thumbs, persisted, estimate] = await Promise.all([
    db.trips.count(), db.visits.count(), db.photos.count(), db.thumbs.count(),
    navigator.storage?.persisted?.().catch(() => false) ?? false,
    navigator.storage?.estimate?.().catch(() => undefined),
  ])
  return { trips, visits, photos, thumbs, persisted, usedBytes: estimate?.usage }
}

/** Nog nooit een back-up, nieuwe gegevens sinds de laatste, of langer dan een maand geleden. */
export function backupIsStale(now: number) {
  const last = lastBackupAt()
  const imported = lastImportAt()
  return !last || (imported !== undefined && imported > last) || now - last > 30 * 86400000
}

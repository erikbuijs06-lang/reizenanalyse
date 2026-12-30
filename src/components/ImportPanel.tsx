import { useCallback, useEffect, useState } from 'react'
import { importStravaFile, importStravaSources } from '../importers/strava'
import { importGoogleFile } from '../importers/google'
import { filesFromDrop, fromFile, isLabeledPlacesFile, isMapsActivityFile, isTrackFile, listZip, zipKind, type SourceFile } from '../importers/files'
import { demoData } from '../demo'
import { db } from '../db'
import type { Route, Trip, Visit } from '../types'
import {
  backupFileName, downloadBackup, dropSafetyCopy, getSafetyCopy, lastBackupAt, looksLikeBackup, undoWithSafetyCopy, markImported, requestPersistentStorage, restoreBackup, storageInfo,
} from '../lib/backup'
import { date, fmt0 } from '../lib/format'
import { SourcesOverview } from './SourcesOverview'
import { stampImport } from '../lib/sources'

interface Props {
  hasData: boolean
  /** Venster open (alleen als er al gegevens zijn) */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onImport: (
    data: { trips: Trip[]; visits?: Visit[]; routes?: Route[] },
    replaceSource?: Trip['source'],
    replaceRange?: { source: Trip['source']; from: number; to: number },
  ) => Promise<void>
  /** Na het importeren van foto's of het terugzetten van een back-up: alles opnieuw laden. */
  onChanged: () => Promise<void>
  onClear: () => Promise<void>
  /** Aantal ritten dat je zelf hebt verborgen. */
  hiddenCount?: number
}

type Status = { kind: 'ok' | 'error' | 'busy'; text: string } | null

/**
 * Voorbeelden die eerder leeg of zwart zijn opgeslagen (HEIC-foto's in sommige browsers) opsporen voor deze foto's,
 * zodat ze opnieuw gemaakt worden. Haalt ze uit `existing` en `haveLarge` en geeft het aantal terug.
 */
async function forgetBlankThumbs(ids: string[], existing: Set<string>, haveLarge: Set<string>, onProgress: (done: number, total: number) => void): Promise<number> {
  const { isBlankImage } = await import('../lib/decodeImage')
  const check = ids.filter((id) => existing.has(id))
  let blank = 0
  for (let i = 0; i < check.length; i += 50) {
    const part = check.slice(i, i + 50)
    const [th, lg] = await Promise.all([db.thumbs.bulkGet(part), db.large.bulkGet(part)])
    for (let k = 0; k < part.length; k++) {
      const thumbBlank = th[k] ? await isBlankImage(th[k]!.blob) : false
      const largeBlank = lg[k] ? await isBlankImage(lg[k]!.blob) : false
      if (thumbBlank) { existing.delete(part[k]); blank++ }
      if (thumbBlank || largeBlank) haveLarge.delete(part[k])
    }
    onProgress(Math.min(i + 50, check.length), check.length)
  }
  return blank
}

export function ImportPanel({ hasData, onImport, onChanged, onClear, hiddenCount = 0, open = false, onOpenChange }: Props) {
  const [status, setStatusRaw] = useState<Status>(null)
  const [dragging, setDragging] = useState(false)
  const [thumbs, setThumbs] = useState(true)
  /** Reisfoto's ook in hoge kwaliteit bewaren (voor volledig scherm bij herbeleven) */
  const [large, setLarge] = useState(true)
  const setOpen = useCallback((o: boolean) => onOpenChange?.(o), [onOpenChange])
  const busy = status?.kind === 'busy'
  // Tijdens een import het vak openklappen en daarna open laten, zodat je het resultaat ziet.
  // Vanaf het welkomstscherm niet openklappen: na de eerste import kom je meteen in de app.
  const setStatus = useCallback((s: Status) => { if (s?.kind === 'busy' && hasData) setOpen(true); setStatusRaw(s) }, [setOpen, hasData])

  /** Verwerkt een willekeurige verzameling bestanden: Strava, Google Tijdlijn, Google Foto's, mappen met foto's of een back-up. */
  const handleFiles = useCallback(async (files: File[]) => {
    if (!files.length) return
    const messages: string[] = []
    const photoSources: SourceFile[] = []
    const trackSources: SourceFile[] = []
    const unknownZips: { name: string; entries: SourceFile[] }[] = []
    try {
      for (const file of files) {
        const name = file.name.toLowerCase()
        if (/\.gz$/.test(name) || await looksLikeBackup(file)) {
          if (!confirm(`Back-up "${file.name}" terugzetten? Je huidige gegevens worden vervangen (ze worden wel bewaard, zodat je het ongedaan kunt maken).`)) continue
          setStatus({ kind: 'busy', text: 'Back-up terugzetten…' })
          const b = await restoreBackup(file)
          await onChanged()
          messages.push(`Back-up van ${date(b.createdAt)} teruggezet: ${fmt0(b.trips.length)} verplaatsingen, ${fmt0(b.photos?.length ?? 0)} foto's. Vergist? Hieronder staat "Ongedaan maken".`)
        } else if (name.endsWith('.zip')) {
          setStatus({ kind: 'busy', text: `${file.name} openen…` })
          const entries = await listZip(file)
          const kind = zipKind(entries)
          // Google Maps-gegevens kunnen in elke Takeout-zip zitten (ook samen met foto's)
          const mapsFiles = entries.filter((e) => isMapsActivityFile(e.path) || isLabeledPlacesFile(e.path))
          for (const mf of mapsFiles) messages.push(await importMapsJson(JSON.parse(await mf.text()), mf.path))
          if (kind === 'maps') continue
          // Polarsteps: stappen met je beschrijvingen en de gevolgde route
          const { isPolarstepsZip, importPolarsteps } = await import('../importers/polarsteps')
          if (isPolarstepsZip(entries)) {
            setStatus({ kind: 'busy', text: 'Polarsteps inlezen…' })
            const ps = await importPolarsteps(entries)
            await db.steps.bulkPut(ps.steps)
            stampImport('polarsteps')
            await db.visits.filter((v) => v.id.startsWith('polarsteps-loc:')).delete() // route-punten van een eerdere import
            await onImport({ trips: [], visits: ps.visits })
            const withText = ps.steps.filter((x) => x.description).length
            // Foto's bij de stappen, met voorbeelden
            let made = 0
            if (ps.photos.length) {
              const existingThumbs = new Set(await db.thumbs.toCollection().primaryKeys())
              await db.photos.bulkPut(ps.photos.map((ph) => ({ ...ph, hasThumb: existingThumbs.has(ph.id) || undefined })))
              await onChanged()
              if (thumbs && ps.thumbSources.size) {
                const { makeThumbs } = await import('../importers/photos')
                // Polarsteps-foto's zijn allemaal reisfoto's: allemaal ook in hoge kwaliteit
                const haveLarge = new Set(await db.large.toCollection().primaryKeys())
                await forgetBlankThumbs([...ps.thumbSources.keys()], existingThumbs, haveLarge, (d, t) => setStatus({ kind: 'busy', text: `Voorbeelden controleren… ${fmt0(d)} van ${fmt0(t)}` }))
                await makeThumbs(ps.thumbSources, async (batch) => {
                  await db.thumbs.bulkPut(batch)
                  await db.photos.bulkUpdate(batch.map((t) => ({ key: t.id, changes: { hasThumb: true } })))
                  made += batch.length
                }, (pr) => setStatus({ kind: 'busy', text: `Je Polarsteps-foto's verwerken… ${fmt0(pr.done)} van ${fmt0(pr.total)}` }), existingThumbs,
                large ? { ids: new Set(ps.thumbSources.keys()), skip: haveLarge, save: async (l) => { await db.large.bulkPut(l) } } : undefined)
                await onChanged()
              }
            }
            messages.push(`Polarsteps: ${fmt0(ps.trips)} ${ps.trips === 1 ? 'reis' : 'reizen'} met ${fmt0(ps.steps.length)} stappen (${fmt0(withText)} met een beschrijving)${ps.photos.length ? ` en ${fmt0(ps.photos.length)} foto's/video's` : ''} geïmporteerd. Je vindt ze op de kaart (laag "Polarsteps"), bij Reizen en op de gebiedspagina's.`)
            continue
          }
          if (kind === 'strava') {
            const { trips, routes, skipped } = await importStravaSources(entries, (d, t) => setStatus({ kind: 'busy', text: `Strava-routes inlezen… ${d} van ${t}` }))
            await onImport({ trips, routes })
            messages.push(`${fmt0(trips.length)} Strava-activiteiten en ${fmt0(routes.length)} routes geïmporteerd${skipped ? ` (${skipped} overgeslagen)` : ''}.`)
          } else if (kind === 'tracks') {
            // Zip met routebestanden (Komoot-export, Garmin, …)
            trackSources.push(...entries)
          } else {
            // Google Takeout (of een zip met foto's): verzamelen, want foto en JSON kunnen in verschillende zips zitten.
            if (kind === 'unknown') unknownZips.push({ name: file.name, entries })
            photoSources.push(...entries)
          }
        } else if (name.endsWith('.csv')) {
          const text = await file.text()
          const { looksLikeNsCsv, parseNsCsv, loadStationData } = await import('../importers/ns')
          if (looksLikeNsCsv(text.slice(0, 500).split(/\r?\n/)[0].replace(/^\uFEFF/, ''))) {
            setStatus({ kind: 'busy', text: `${file.name} inlezen…` })
            const { loadRailNetwork } = await import('../lib/rail')
            const rail = await loadRailNetwork().catch(() => undefined)
            const { trips, skipped, columns } = parseNsCsv(text, await loadStationData(), rail)
            if (trips.length) {
              // Eerdere import van dezelfde periode vervangen (zo verdwijnen ook reizen uit een oudere, foute import).
              const day = 86400000
              await onImport({ trips }, undefined, { source: 'ns', from: trips[0].start - day, to: trips[trips.length - 1].start + day })
            }
            const train = trips.filter((t) => t.mode === 'train' && !t.ov?.missedCheckout).length
            const transit = trips.filter((t) => t.mode === 'transit' && !t.ov?.missedCheckout).length
            const missed = trips.filter((t) => t.ov?.missedCheckout).length
            const withTime = trips.filter((t) => t.durationS > 0).length
            messages.push(`${file.name}: ${fmt0(train)} treinreizen${transit ? ` en ${fmt0(transit)} bus-/tram-/metroritten` : ''} geïmporteerd` +
              `${missed ? `, ${missed}× niet uitgecheckt` : ''}${skipped ? ` (${fmt0(skipped)} regels zonder reis overgeslagen, zoals opladen of losse check-ins)` : ''}.` +
              (withTime < trips.length / 2
                ? ` Let op: bij ${fmt0(trips.length - withTime)} reizen kon ik geen reistijd bepalen. Gebruikte kolommen: ${Object.entries(columns).map(([k, v]) => `${k}=“${v}”`).join(', ')}. Stuur deze melding naar Claude.`
                : ''))
          } else {
            const { trips, skipped } = await importStravaFile(file)
            await onImport({ trips })
            messages.push(`${fmt0(trips.length)} Strava-activiteiten geïmporteerd${skipped ? ` (${skipped} overgeslagen)` : ''}.`)
          }
        } else if (name.endsWith('.json') && !(file as File & { webkitRelativePath?: string }).webkitRelativePath) {
          setStatus({ kind: 'busy', text: `${file.name} inlezen…` })
          // Google Maps-geschiedenis of gelabelde plaatsen? Anders: Google Tijdlijn
          const { looksLikeMapsActivity, looksLikeLabeledPlaces } = await import('../importers/mapsActivity')
          let data: unknown
          try { data = JSON.parse(await file.text()) } catch { throw new Error(`${file.name} is geen geldig JSON-bestand.`) }
          if (looksLikeMapsActivity(data) || looksLikeLabeledPlaces(data)) { messages.push(await importMapsJson(data, file.name)); continue }
          const { trips, visits, routes, skipped, format } = await importGoogleFile(file)
          await onImport({ trips, visits, routes }, 'google')
          messages.push(`Google Tijdlijn (${format === 'android' ? 'Android' : 'iPhone'}): ${fmt0(trips.length)} verplaatsingen en ${fmt0(visits.length)} bezoeken${skipped ? ` (${skipped} overgeslagen)` : ''}.`)
        } else if (isTrackFile(name)) {
          trackSources.push(fromFile(file))
        } else if ((file as File & { webkitRelativePath?: string }).webkitRelativePath || name.endsWith('.json')
          || /\.(jpe?g|png|heic|heif|webp|tiff?|mp4|mov)$/.test(name) || file.type.startsWith('image/') || file.type.startsWith('video/')) {
          // Foto's, en bij een gekozen map ook de bijbehorende .json-bestanden van Google Foto's
          photoSources.push(fromFile(file))
        } else {
          messages.push(`Ik herken "${file.name}" niet. Is het een back-up van Mijn Reizen, kies hem dan met de knop "📦 Back-up terugzetten". Open het bestand niet eerst in een andere app.`)
        }
      }

      if (trackSources.length) {
        const { importTrackFiles } = await import('../importers/tracks')
        setStatus({ kind: 'busy', text: 'Routebestanden inlezen…' })
        const r = await importTrackFiles(trackSources, (d, t) => setStatus({ kind: 'busy', text: `Routebestanden inlezen… ${d} van ${t}` }))
        if (r.trips.length) await onImport({ trips: r.trips, routes: r.routes })
        const label = r.komoot === r.trips.length && r.komoot ? 'Komoot-tochten' : 'tochten uit routebestanden'
        messages.push(`${fmt0(r.trips.length)} ${label} geïmporteerd` +
          `${r.planned ? `, ${fmt0(r.planned)} geplande routes overgeslagen (zonder tijden, dus niet echt gelopen of gefietst)` : ''}` +
          `${r.failed ? `, ${fmt0(r.failed)} bestanden niet leesbaar` : ''}. Tochten die ook in Strava staan, worden maar één keer geteld.`)
      }

      if (photoSources.length) {
        const photoMsg = await importPhotos(photoSources)
        // Niets gevonden in een onbekende zip: laten zien wat erin zit, zodat de import kan worden aangepast
        if (/^Geen foto's/.test(photoMsg) && unknownZips.length) {
          for (const z of unknownZips) {
            const ext = new Map<string, number>()
            for (const e of z.entries) { const x = (e.path.match(/\.([a-z0-9]+)$/i)?.[1] ?? '(geen)').toLowerCase(); ext.set(x, (ext.get(x) ?? 0) + 1) }
            const kinds = [...ext].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([x, n]) => `.${x} (${n})`).join(', ')
            messages.push(`Ik herken "${z.name}" (nog) niet. Er zitten ${z.entries.length} bestanden in: ${kinds}. Voorbeeld: ${z.entries.slice(0, 3).map((e) => e.path).join(' · ')}. Stuur deze melding naar Claude, dan pas ik de import aan.`)
          }
        } else messages.push(photoMsg)
      }
      if (messages.length) {
        markImported()
        await requestPersistentStorage()
        setStatus({ kind: 'ok', text: messages.join(' ') })
      } else setStatus(null)
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    }

    /** Google Maps-geschiedenis ("Mijn activiteit") of gelabelde plaatsen opslaan. */
    async function importMapsJson(data: unknown, label: string): Promise<string> {
      stampImport('maps')
      const { looksLikeLabeledPlaces, parseLabeledPlaces, parseMapsActivity } = await import('../importers/mapsActivity')
      if (looksLikeLabeledPlaces(data)) {
        const items = parseLabeledPlaces(data)
        await db.maps.where('kind').equals('label').delete()
        await db.maps.bulkPut(items)
        await onChanged()
        return `${fmt0(items.length)} gelabelde plaatsen geïmporteerd (bijv. thuis en werk).`
      }
      setStatus({ kind: 'busy', text: `${label}: Google Maps-geschiedenis inlezen…` })
      const items = parseMapsActivity(data)
      await db.maps.bulkPut(items)
      await onChanged()
      const count = (k: string) => items.filter((i) => i.kind === k).length
      return `Google Maps-geschiedenis: ${fmt0(count('search'))} zoekopdrachten, ${fmt0(count('route'))} opgevraagde routes en ${fmt0(count('place'))} bekeken plekken geïmporteerd (zie het tabblad 🔎 Maps).`
    }

    async function importPhotos(sources: SourceFile[]): Promise<string> {
      const { findPhotos, makeThumbs } = await import('../importers/photos')
      setStatus({ kind: 'busy', text: "Foto's zoeken…" })
      const { photos, thumbSources, withoutLocation } = await findPhotos(sources, (p) =>
        setStatus({ kind: 'busy', text: p.phase === 'lezen' ? `Fotogegevens lezen… ${fmt0(p.done)} van ${fmt0(p.total)}` : `Locatie uit foto's halen… ${fmt0(p.done)} van ${fmt0(p.total)}` }))
      if (!photos.length) {
        return withoutLocation
          ? `Geen foto's met locatie gevonden (${fmt0(withoutLocation)} foto's zonder locatie).`
          : 'Geen foto\'s gevonden in deze bestanden.'
      }
      const existingThumbs = new Set(await db.thumbs.toCollection().primaryKeys())
      // Dubbele foto's (zelfde foto uit een andere bron) niet nog een keer opslaan
      const { newPhotos } = await import('../lib/photoDedupe')
      const fresh = newPhotos(photos, await db.photos.toArray())
      const dupes = photos.length - fresh.length
      const freshIds = new Set(fresh.map((p) => p.id))
      // Al bekende foto's (zelfde id) alleen nog verwerken als ze een reisfoto zonder hoge kwaliteit zijn
      const known = new Set(await db.photos.toCollection().primaryKeys())
      const { travelPhotoIds } = await import('../lib/travelPhotos')
      const travel = large ? travelPhotoIds([...(await db.photos.toArray()), ...fresh]) : new Set<string>()
      const haveLarge = new Set(await db.large.toCollection().primaryKeys())
      // Eerder mislukte (zwarte) voorbeelden van deze foto's opnieuw maken
      const repaired = thumbs ? await forgetBlankThumbs([...thumbSources.keys()].filter((id) => known.has(id)), existingThumbs, haveLarge, (d, t) => setStatus({ kind: 'busy', text: `Voorbeelden controleren… ${fmt0(d)} van ${fmt0(t)}` })) : 0
      for (const id of [...thumbSources.keys()]) if (!freshIds.has(id) && !(known.has(id) && (!existingThumbs.has(id) || (travel.has(id) && !haveLarge.has(id))))) thumbSources.delete(id)
      await db.photos.bulkPut(fresh.map((p) => ({ ...p, hasThumb: existingThumbs.has(p.id) || undefined })))
      stampImport('photos')
      await onChanged()
      let made = 0
      let bigMade = 0
      if (thumbs && thumbSources.size) {
        await makeThumbs(thumbSources, async (batch) => {
          await db.thumbs.bulkPut(batch)
          await db.photos.bulkUpdate(batch.map((t) => ({ key: t.id, changes: { hasThumb: true } })))
          made += batch.length
        }, (p) => setStatus({ kind: 'busy', text: `Foto's verwerken… ${fmt0(p.done)} van ${fmt0(p.total)} (je kunt de app al gebruiken)` }), existingThumbs,
        large ? { ids: travel, skip: haveLarge, save: async (l) => { await db.large.bulkPut(l); bigMade += l.length } } : undefined)
        await onChanged()
      }
      return `${fmt0(fresh.length)} foto's met locatie geïmporteerd${dupes ? ` (${fmt0(dupes)} stonden er al in via een andere bron)` : ''}${made ? `, ${fmt0(made)} voorbeelden gemaakt` : ''}${bigMade ? `, ${fmt0(bigMade)} reisfoto's in hoge kwaliteit bewaard` : ''}${repaired ? `, ${fmt0(repaired)} zwarte voorbeelden hersteld` : ''}${withoutLocation ? ` (${fmt0(withoutLocation)} zonder locatie overgeslagen)` : ''}.`
    }
  }, [onImport, onChanged, thumbs, large, setStatus])

  // Bestanden die via het deelmenu van je telefoon naar de app zijn gestuurd (zie sw.js)
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('gedeeld') || !('caches' in window)) return
    ;(async () => {
      const cache = await caches.open('mijn-reizen-gedeeld')
      const files: File[] = []
      for (const req of await cache.keys()) {
        const res = await cache.match(req)
        if (!res) continue
        const name = decodeURIComponent(res.headers.get('x-name') ?? req.url.split('/').pop() ?? 'bestand')
        files.push(new File([await res.blob()], name, { type: res.headers.get('content-type') ?? '' }))
        await cache.delete(req)
      }
      history.replaceState(null, '', location.pathname)
      if (files.length) { setOpen(true); handleFiles(files) }
    })().catch(() => {})
  }, [handleFiles, setOpen])

  // Esc sluit het venster
  useEffect(() => {
    if (!open || !hasData) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, hasData, setOpen])

  const body = (
    <>
      <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={async (e) => {
          e.preventDefault(); setDragging(false)
          if (busy) return
          const hasDir = Array.from(e.dataTransfer.items).some((i) => i.webkitGetAsEntry?.()?.isDirectory)
          handleFiles(hasDir ? await filesFromDrop(e.dataTransfer.items) : Array.from(e.dataTransfer.files))
        }}
      >
        <p><strong>Sleep je bestanden of mappen hierheen</strong></p>
        <p className="muted small">
          Strava-export (<code>.zip</code>) · Komoot of andere routebestanden (<code>.gpx</code>, <code>.fit</code>, <code>.tcx</code>, los of in een zip) · NS / OV-chipkaart (<code>.csv</code>) · Google Tijdlijn (<code>.json</code>) · Google Maps-geschiedenis (Takeout „Mijn activiteit” → Maps) · Google Foto's (Takeout-<code>.zip</code>'s, alle delen tegelijk) · een map met foto's · een back-up (<code>.json.gz</code>)
        </p>
        <div className="import-actions center">
          <label className={`button ${busy ? 'disabled' : ''}`}>
            Bestanden kiezen
            <input type="file" multiple hidden disabled={busy}
              onChange={(e) => { handleFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
          </label>
          <label className={`button ${busy ? 'disabled' : ''}`}>
            📦 Back-up terugzetten
            <input type="file" hidden disabled={busy} onChange={(e) => { handleFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
          </label>
          <label className={`button ${busy ? 'disabled' : ''}`}>
            Map met foto's kiezen
            <input type="file" hidden disabled={busy} {...{ webkitdirectory: '', directory: '' }}
              onChange={(e) => { handleFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
          </label>
        </div>
        <label className="small muted">
          <input type="checkbox" checked={thumbs} onChange={(e) => setThumbs(e.target.checked)} /> Voorbeeldfoto's maken (duurt langer bij veel foto's)
        </label>
        {thumbs && <label className="small muted">
          <input type="checkbox" checked={large} onChange={(e) => setLarge(e.target.checked)} /> Reisfoto's ook in hoge kwaliteit bewaren, voor herbeleven op volledig scherm (foto's van thuis niet: dat scheelt opslag)
        </label>}
        <p className="muted small">Alles blijft in je eigen browser. Er wordt niets geüpload.</p>
      </div>
      {status && <p className={`status ${status.kind}`} role="status">{status.kind === 'busy' && <span className="spinner" aria-hidden />}{status.text}</p>}
      <DataManager hasData={hasData} hiddenCount={hiddenCount} onChanged={onChanged} busy={busy} setStatus={setStatus} onClear={onClear} onDemo={async () => { await onImport(demoData(), 'demo'); setStatus({ kind: 'ok', text: 'Demodata geladen.' }) }} />
    </>
  )

  if (!hasData) return (
    <section className="welcome">
      <div className="welcome-hero">
        <h2>Al je reizen op één plek</h2>
        <p>Haal je routes, plekken en foto's binnen uit de apps die je al gebruikt. Mijn Reizen maakt er een kaart, reisverhalen en statistieken van, helemaal in je eigen browser.</p>
        <ol className="welcome-steps">
          <li><span>1</span><div><strong>Exporteer je gegevens</strong><small>Strava, Google Tijdlijn, Polarsteps, Komoot, NS of Google Foto's</small></div></li>
          <li><span>2</span><div><strong>Sleep ze hieronder in</strong><small>Zip-bestanden mogen gewoon heel blijven</small></div></li>
          <li><span>3</span><div><strong>Herbeleef je reizen</strong><small>Op de kaart, met je foto's en verhalen</small></div></li>
        </ol>
      </div>
      <div className="card import">{body}</div>
    </section>
  )
  // Met gegevens: een venster dat via „＋ Gegevens” opent. Het blijft altijd bestaan, zodat een import doorloopt als je het sluit.
  return (
    <div className={`sheet-backdrop ${open ? 'open' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false) }} aria-hidden={!open}>
      <div className="sheet card" role="dialog" aria-modal="true" aria-label="Gegevens">
        <div className="sheet-head">
          <h2>Gegevens</h2>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Sluiten">✕</button>
        </div>
        <div className="import">{body}</div>
      </div>
    </div>
  )
}

type Safety = Awaited<ReturnType<typeof getSafetyCopy>>

/** Na een back-up terugzetten of alles wissen: de gegevens van daarvoor terugzetten. */
function UndoBox({ busy, setStatus }: { busy: boolean; setStatus: (s: Status) => void }) {
  const [copy, setCopy] = useState<Safety>(undefined)
  useEffect(() => { if (!busy) getSafetyCopy().then(setCopy) }, [busy])
  if (!copy) return null
  const when = new Date(copy.at).toLocaleString('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  const what = [copy.trips && `${fmt0(copy.trips)} verplaatsingen`, copy.plates && `${fmt0(copy.plates)} nummerborden`].filter(Boolean).join(' en ')
  return (
    <div className="undo-box" role="region" aria-label="Ongedaan maken">
      <p><strong>↶ {copy.reason === 'clear' ? 'Alles wissen' : 'Back-up terugzetten'} ongedaan maken</strong><br />
        <span className="small">Je gegevens van vlak daarvoor ({when}{what ? `, ${what}` : ''}) zijn bewaard op dit apparaat.</span></p>
      <div className="import-actions">
        <button className="primary" disabled={busy} onClick={async () => {
          if (!confirm(`Je gegevens van ${when} terugzetten? Wat er nu staat wordt bewaard, dus ook dit kun je weer ongedaan maken.`)) return
          setStatus({ kind: 'busy', text: 'Vorige gegevens terugzetten…' })
          try {
            await undoWithSafetyCopy()
            setStatus({ kind: 'ok', text: 'Je vorige gegevens staan weer terug. Pagina wordt herladen…' })
            setTimeout(() => location.reload(), 800)
          } catch (err) { setStatus({ kind: 'error', text: err instanceof Error ? err.message : String(err) }) }
        }}>↶ Ongedaan maken</button>
        <button disabled={busy} onClick={() => {
          const a = document.createElement('a')
          a.href = URL.createObjectURL(copy.blob); a.download = backupFileName(new Date(copy.at)).replace('backup', 'backup-voor-terugzetten'); a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 10000)
        }}>Als back-up downloaden</button>
        <button className="link small" disabled={busy} onClick={async () => { if (confirm('Deze kopie weggooien? Dan kun je het niet meer ongedaan maken.')) { await dropSafetyCopy(); setCopy(undefined) } }}>Weggooien</button>
      </div>
    </div>
  )
}

function DataManager({ hasData, hiddenCount, onChanged, busy, setStatus, onClear, onDemo }: {
  hasData: boolean; hiddenCount: number; onChanged: () => Promise<void>; busy: boolean; setStatus: (s: Status) => void; onClear: () => Promise<void>; onDemo: () => Promise<void>
}) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof storageInfo>> | null>(null)
  const [withThumbs, setWithThumbs] = useState(true)
  useEffect(() => { if (!busy) storageInfo().then(setInfo) }, [busy, hasData])
  const last = lastBackupAt()

  return (
    <div className="data-manager">
      <UndoBox busy={busy} setStatus={setStatus} />
      {hasData && <SourcesOverview version={info} />}
      {info && hasData && (
        <p className="small">
          <strong>Bewaard in deze browser:</strong> {fmt0(info.trips)} verplaatsingen, {fmt0(info.visits)} bezoeken, {fmt0(info.photos)} foto's
          {info.usedBytes ? ` · ${fmt0(info.usedBytes / 1e6)} MB` : ''}
          {' · '}{info.persisted ? '🔒 permanent bewaard' : 'kan bij weinig schijfruimte worden opgeruimd'}
          <br />
          <span className="muted">Je gegevens blijven bewaard tussen sessies, zolang je dezelfde browser gebruikt en je browsergegevens niet wist.
          Laatste back-up: {last ? date(last) : 'nog nooit'}.</span>
        </p>
      )}
      <div className="import-actions">
        {hasData && (
          <>
            <button disabled={busy} onClick={async () => {
              setStatus({ kind: 'busy', text: 'Back-up maken…' })
              try {
                const size = await downloadBackup(withThumbs)
                await requestPersistentStorage()
                setStatus({ kind: 'ok', text: `Back-up opgeslagen in je Downloads (${fmt0(size / 1e6) || '<1'} MB). Bewaar hem ergens veilig, bijv. in je cloudopslag.` })
              } catch (e) { setStatus({ kind: 'error', text: `Back-up mislukt: ${e instanceof Error ? e.message : e}` }) }
            }}>💾 Back-up maken</button>
            <label className="small muted"><input type="checkbox" checked={withThumbs} onChange={(e) => setWithThumbs(e.target.checked)} /> met voorbeeldfoto's</label>
          </>
        )}
        <label className={`button ${busy ? 'disabled' : ''}`}>
          Back-up terugzetten
          {/* Geen bestandstype-filter: telefoons (en WhatsApp) geven een .gz vaak een ander type mee, dan was hij niet te kiezen.
              De app controleert zelf of het een back-up is. */}
          <input type="file" hidden disabled={busy} onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = ''
            if (!f || !confirm('Back-up terugzetten? Je huidige gegevens worden vervangen (ze worden wel bewaard, zodat je het ongedaan kunt maken).')) return
            setStatus({ kind: 'busy', text: 'Back-up terugzetten…' })
            try {
              const b = await restoreBackup(f)
              setStatus({ kind: 'ok', text: `Back-up van ${date(b.createdAt)} teruggezet. Vergist? Bij ＋ Gegevens staat "Ongedaan maken". Pagina wordt herladen…` })
              setTimeout(() => location.reload(), 800)
            } catch (err) { setStatus({ kind: 'error', text: err instanceof Error ? err.message : String(err) }) }
          }} />
        </label>
        {hiddenCount > 0 && (
          <button disabled={busy} onClick={async () => {
            const hidden = await db.edits.filter((e) => !!e.hidden).toArray()
            await db.edits.bulkPut(hidden.map((e) => ({ ...e, hidden: undefined })))
            await onChanged()
          }}>🙈 {hiddenCount} verborgen ritten terugzetten</button>
        )}
        <button disabled={busy} onClick={onDemo}>Demodata laden</button>
        {hasData && (
          <button className="danger" disabled={busy} onClick={async () => {
            if (confirm('Alle geïmporteerde gegevens uit deze browser wissen? Maak eerst een back-up als je ze wilt bewaren.')) { await onClear(); setStatus(null) }
          }}>Alles wissen</button>
        )}
      </div>
    </div>
  )
}

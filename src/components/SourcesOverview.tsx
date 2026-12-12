import { useEffect, useState } from 'react'
import { db } from '../db'
import { date, fmt0 } from '../lib/format'
import { lastImport } from '../lib/sources'


const SOURCES: { key: string; label: string; how: string }[] = [
  { key: 'strava', label: 'Strava', how: 'strava.com → Instellingen → Mijn account → Download of verwijder je account → Archief aanvragen' },
  { key: 'google', label: 'Google Tijdlijn', how: 'Google Maps-app → Je tijdlijn → ⋮ → Tijdlijngegevens exporteren' },
  { key: 'komoot', label: 'Komoot / GPX', how: 'Komoot → Profiel → Instellingen → Je gegevens downloaden, of losse GPX-bestanden' },
  { key: 'ns', label: 'NS / OV-chipkaart', how: 'ns.nl/mijnns → Reishistorie → Exporteren (CSV)' },
  { key: 'polarsteps', label: 'Polarsteps', how: 'Polarsteps → Instellingen → Account/Privacy → Download je gegevens' },
  { key: 'photos', label: "Foto's", how: "takeout.google.com → alleen Google Foto's, of kies een map met foto's" },
  { key: 'maps', label: 'Google Maps-geschiedenis', how: 'takeout.google.com → Mijn activiteit → alleen Maps (JSON)' },
]

interface Row { key: string; label: string; how: string; count: number; until?: number; imported?: number; stale?: boolean }

/** Overzicht per bron: hoeveel, tot wanneer en wanneer voor het laatst bijgewerkt, met een seintje als het lang geleden is. */
export function SourcesOverview({ version }: { version: unknown }) {
  const [rows, setRows] = useState<Row[]>([])
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const trips = await db.trips.toArray()
      const count = (pred: (s: string) => boolean) => trips.filter((t) => pred(t.source))
      const last = (l: { start: number }[]) => l.reduce((m, t) => Math.max(m, t.start), 0) || undefined
      const out: Row[] = []
      for (const s of SOURCES) {
        let l: { start: number }[] = []
        if (s.key === 'komoot') l = count((x) => x === 'komoot' || x === 'gpx')
        else if (s.key === 'polarsteps') l = await db.steps.toArray()
        else if (s.key === 'photos') l = (await db.photos.toArray()).map((p) => ({ start: p.takenAt }))
        else if (s.key === 'maps') l = (await db.maps.toArray()).map((m) => ({ start: (m as { time?: number }).time ?? 0 }))
        else if (s.key === 'google') l = [...count((x) => x === 'google'), ...(await db.visits.where('source').equals('google').toArray())]
        else l = count((x) => x === s.key)
        const until = last(l)
        out.push({ ...s, count: l.length, until, stale: !!until && Date.now() - until > 90 * 86400000, imported: lastImport(s.key === 'komoot' ? 'komoot' : s.key) ?? (s.key === 'komoot' ? lastImport('gpx') : undefined) })
      }
      if (!cancelled) setRows(out)
    })()
    return () => { cancelled = true }
  }, [version])
  const used = rows.filter((r) => r.count > 0)
  if (!used.length) return null
  const old = (r: Row) => r.stale
  return (
    <div className="sources">
      <div className="small"><strong>Je bronnen</strong> <span className="muted">· tot wanneer je gegevens lopen en wanneer je ze voor het laatst toevoegde</span></div>
      <table className="sources-table small">
        <tbody>
          {used.map((r) => (
            <tr key={r.key} className={old(r) ? 'stale' : ''}>
              <td><strong>{r.label}</strong></td>
              <td className="num">{fmt0(r.count)}</td>
              <td>{r.until ? `t/m ${date(r.until)}` : ''}</td>
              <td className="muted">{r.imported ? `toegevoegd ${date(r.imported)}` : ''}</td>
              <td>{old(r) ? <details><summary>⚠️ bijwerken</summary><span className="muted">{r.how}</span></details> : '✓'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <details className="small"><summary>Nog een bron toevoegen?</summary>
        <ul>{rows.filter((r) => !r.count).map((r) => <li key={r.key}><strong>{r.label}:</strong> <span className="muted">{r.how}</span></li>)}</ul>
      </details>
    </div>
  )
}

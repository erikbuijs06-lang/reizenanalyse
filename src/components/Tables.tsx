import { Fragment, useMemo, useState } from 'react'
import { TripEditor } from './TripEditor'
import type { Trip } from '../types'
import { MODES } from '../modes'
import { records } from '../stats'
import { date, duration, km, kmh, fmt0 } from '../lib/format'

function TripCell({ t, value }: { t?: Trip; value: string }) {
  if (!t) return <td className="muted">–</td>
  return <td><strong>{value}</strong><div className="muted small">{t.name ? `${t.name} · ` : ''}{date(t.start)}</div></td>
}

export function RecordsTable({ trips }: { trips: Trip[] }) {
  const rows = useMemo(() => records(trips), [trips])
  return (
    <section className="card">
      <div className="card-head"><h2>Records</h2></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Vervoersmiddel</th><th>Langste afstand</th><th>Langste duur</th><th>Meeste hoogtemeters</th><th>Snelste gemiddelde (≥ 5 km)</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.mode}>
                <td><span className="dot" style={{ background: MODES[r.mode].color.light }} /> {MODES[r.mode].label}</td>
                <TripCell t={r.longest} value={r.longest ? km(r.longest.distanceM / 1000) : ''} />
                <TripCell t={r.longestTime} value={r.longestTime ? duration(r.longestTime.durationS) : ''} />
                <TripCell t={r.mostClimbing} value={r.mostClimbing ? `${r.mostClimbing.elevationEstimated ? '≈ ' : ''}${fmt0(r.mostClimbing.elevationGainM ?? 0)} m` : ''} />
                <TripCell t={r.fastestAvg} value={r.fastestAvg ? kmh(r.fastestAvg.distanceM / r.fastestAvg.durationS) : ''} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

type SortKey = 'start' | 'distanceM' | 'durationS' | 'elevationGainM'

export function TripsTable({ trips, all = trips, onChanged, onEditRoute }: { trips: Trip[]; all?: Trip[]; onChanged?: () => Promise<void>; onEditRoute?: (tripId: string) => void }) {
  const [sort, setSort] = useState<SortKey>('start')
  const [editing, setEditing] = useState<string | null>(null)
  const [limit, setLimit] = useState(25)
  const sorted = useMemo(() => [...trips].sort((a, b) => (b[sort] ?? 0) - (a[sort] ?? 0)), [trips, sort])
  const th = (k: SortKey, label: string) => (
    <th aria-sort={sort === k ? 'descending' : 'none'}>
      <button className="link" onClick={() => setSort(k)}>{label}{sort === k ? ' ↓' : ''}</button>
    </th>
  )
  return (
    <section className="card">
      <div className="card-head"><h2>Alle verplaatsingen <span className="muted small">{fmt0(trips.length)}</span></h2></div>
      <div className="table-wrap">
        <table>
          <thead><tr>{th('start', 'Datum')}<th>Naam</th><th>Type</th>{th('distanceM', 'Afstand')}{th('durationS', 'Tijd')}<th>Gem.</th>{th('elevationGainM', 'Hoogtemeters')}{onChanged && <th />}</tr></thead>
          <tbody>
            {sorted.slice(0, limit).map((t) => (
              <Fragment key={t.id}>
              <tr>
                <td>{date(t.start)}</td>
                <td>{t.name}</td>
                <td><span className="dot" style={{ background: MODES[t.mode].color.light }} /> {t.edited ? MODES[t.mode].label : t.subtype}</td>
                <td className="num">{km(t.distanceM / 1000)}</td>
                <td className="num">{duration(t.durationS)}</td>
                <td className="num">{t.durationS ? kmh(t.distanceM / t.durationS) : '–'}</td>
                <td className="num">{t.elevationGainM ? `${t.elevationEstimated ? '≈ ' : ''}${fmt0(t.elevationGainM)} m` : '–'}</td>
                {onChanged && <td><button className="link" title="Bewerken" onClick={() => setEditing(editing === t.id ? null : t.id)}>{t.edited ? '✏️*' : '✏️'}</button></td>}
              </tr>
              {editing === t.id && onChanged && (
                <tr><td colSpan={8}><TripEditor trip={t} all={all} onEditRoute={onEditRoute ? () => onEditRoute(t.id) : undefined} onDone={async () => { setEditing(null); await onChanged() }} /></td></tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {limit < sorted.length && <button className="more" onClick={() => setLimit(limit + 50)}>Meer tonen</button>}
    </section>
  )
}

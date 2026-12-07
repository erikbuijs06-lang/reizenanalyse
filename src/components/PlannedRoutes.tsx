import { useMemo, useState } from 'react'
import type { MapsItem, Trip } from '../types'
import { addDrivenRoute, hasPlannedConsent, removeDrivenRoute, setPlannedConsent, type Origin, type RouteMode } from '../lib/plannedRoutes'
import { date, fmt0, km } from '../lib/format'

const MODE_LABEL: Record<RouteMode, string> = { car: '🚗 Auto', cycling: '🚲 Fiets', walking: '🥾 Lopen', transit: '🚆 OV' }
const monthYear = (ms: number) => new Date(ms).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })

interface Props {
  routes: MapsItem[]
  labels: MapsItem[]
  trips: Trip[]
  onChanged: () => Promise<void>
}

/** Lijst met opgevraagde routes; per route aanvinken als "gereden" (dan wordt het een rit over de weg). */
export function PlannedRoutes({ routes, labels, trips, onChanged }: Props) {
  // Waar begint je echte locatiegeschiedenis (Google Tijdlijn)? Standaard alleen routes van daarvóór tonen.
  const timelineStart = useMemo(() => {
    const g = trips.filter((t) => t.source === 'google')
    return g.length ? Math.min(...g.map((t) => t.start)) : undefined
  }, [trips])
  const [onlyBefore, setOnlyBefore] = useState(true)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(40)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<Record<string, string>>({})
  const [consent, setConsent] = useState(hasPlannedConsent)

  const added = useMemo(() => {
    const m = new Map<string, Trip>()
    for (const t of trips) if (t.fromMaps && !t.fromMaps.returnTrip) m.set(t.fromMaps.itemId, t)
    return m
  }, [trips])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return routes
      .filter((r) => !(onlyBefore && timelineStart && r.time >= timelineStart))
      .filter((r) => !q || r.text.toLowerCase().includes(q) || (r.address ?? '').toLowerCase().includes(q) || (r.from ?? '').toLowerCase().includes(q))
      .sort((a, b) => b.time - a.time)
  }, [routes, onlyBefore, timelineStart, query])

  const home = labels.find((l) => /^(thuis|home|huis)$/i.test(l.text.trim()))
  const addedCount = shown.filter((r) => added.has(r.id)).length

  return (
    <section className="card">
      <div className="card-head">
        <h2>🧭 Je opgevraagde routes <span className="muted small">vink aan wat je echt hebt gereden</span></h2>
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Een aangevinkte route wordt een rit over de echte weg (of het spoor) en telt mee in je statistieken, kaart en achievements.
        Handig voor de tijd vóór je Google Tijdlijn{timelineStart ? ` (die begint in ${monthYear(timelineStart)})` : ''}.
      </p>
      <p className="small muted">
        🔎 Bestemmingen zonder precieze plek worden opgezocht via OpenStreetMap (Nominatim), de weg via de routeserver van OpenStreetMap.
        Daarvoor gaan het adres van de bestemming en de begin- en eindpunten naar die servers; de ritten blijven alleen bij jou.
      </p>
      <label className="small"><input type="checkbox" checked={consent} onChange={(e) => { setPlannedConsent(e.target.checked); setConsent(e.target.checked) }} /> Dat is goed</label>

      <div className="filters" style={{ position: 'static', marginTop: 8 }}>
        <input className="search" type="search" placeholder="Zoek op bestemming, adres of vertrekpunt…" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(40) }} />
        {timelineStart && (
          <label className="chip"><input type="checkbox" checked={onlyBefore} onChange={(e) => setOnlyBefore(e.target.checked)} /> Alleen vóór {monthYear(timelineStart)}</label>
        )}
        <span className="muted small">{fmt0(shown.length)} routes · {fmt0(addedCount)} aangevinkt</span>
      </div>

      <div className="table-wrap">
        <table>
          <tbody>
            {shown.slice(0, limit).map((r) => {
              const trip = added.get(r.id)
              return (
                <RouteRow key={r.id} r={r} trip={trip} open={open === r.id} status={busy[r.id]} consent={consent}
                  labels={labels} home={home} allShown={shown}
                  onOpen={() => setOpen(open === r.id ? null : r.id)}
                  onRemove={async () => { await removeDrivenRoute(r); await onChanged() }}
                  onAdd={async (origin, mode, back, sameDestination) => {
                    const targets = sameDestination
                      ? shown.filter((x) => x.text.trim().toLowerCase() === r.text.trim().toLowerCase() && !added.has(x.id))
                      : [r]
                    let ok = 0, failed = 0
                    for (const [i, t] of targets.entries()) {
                      setBusy((b) => ({ ...b, [r.id]: targets.length > 1 ? `Bezig… ${i + 1} van ${targets.length}` : 'Bezig…' }))
                      try { await addDrivenRoute(t, origin.kind === 'from' && !t.from && t.fromLat == null && home ? { kind: 'label', label: home } : origin, mode, back); ok++ }
                      catch (e) { failed++; if (targets.length === 1) { setBusy((b) => ({ ...b, [r.id]: `⚠️ ${e instanceof Error ? e.message : e}` })); return } }
                    }
                    setBusy((b) => ({ ...b, [r.id]: failed ? `${ok} toegevoegd, ${failed} niet gelukt` : '' }))
                    setOpen(null)
                    await onChanged()
                  }} />
              )
            })}
          </tbody>
        </table>
      </div>
      {limit < shown.length && <button className="more" onClick={() => setLimit(limit + 100)}>Meer tonen</button>}
    </section>
  )
}

function RouteRow({ r, trip, open, status, consent, labels, home, allShown, onOpen, onAdd, onRemove }: {
  r: MapsItem; trip?: Trip; open: boolean; status?: string; consent: boolean; labels: MapsItem[]; home?: MapsItem; allShown: MapsItem[]
  onOpen: () => void; onAdd: (o: Origin, m: RouteMode, back: boolean, same: boolean) => void; onRemove: () => void
}) {
  const hasOwnFrom = !!r.from || r.fromLat != null
  const [originKey, setOriginKey] = useState(hasOwnFrom ? 'from' : home ? `label:${home.id}` : labels[0] ? `label:${labels[0].id}` : 'from')
  const [mode, setMode] = useState<RouteMode>(r.mode ?? 'car')
  const [back, setBack] = useState(true)
  const [same, setSame] = useState(false)
  const sameCount = allShown.filter((x) => x.text.trim().toLowerCase() === r.text.trim().toLowerCase()).length
  const origin: Origin = originKey.startsWith('label:') ? { kind: 'label', label: labels.find((l) => `label:${l.id}` === originKey)! } : { kind: 'from' }
  return (
    <>
      <tr className={trip ? 'route-done' : ''}>
        <td className="small nowrap">{date(r.time)}</td>
        <td>
          {r.text}
          <div className="muted small">{r.address && r.address !== r.text ? `${r.address} · ` : ''}{r.from ? `vanaf ${r.from}` : 'vanaf je locatie toen'}{r.mode ? ` · ${MODE_LABEL[r.mode]}` : ''}</div>
          {status && <div className="small">{status}</div>}
        </td>
        <td className="num nowrap">
          {trip
            ? <><span className="small">✓ {km(trip.distanceM / 1000)}</span> <button className="link small" onClick={onRemove}>ongedaan</button></>
            : <button onClick={onOpen} aria-expanded={open}>Gereden</button>}
        </td>
      </tr>
      {open && !trip && (
        <tr className="route-form">
          <td />
          <td colSpan={2}>
            <div className="import-actions small">
              <label>Vertrek{' '}
                <select value={originKey} onChange={(e) => setOriginKey(e.target.value)}>
                  {hasOwnFrom && <option value="from">{r.from || 'gekozen punt'}</option>}
                  {labels.map((l) => <option key={l.id} value={`label:${l.id}`}>{l.text}</option>)}
                </select>
              </label>
              <label>Vervoer{' '}
                <select value={mode} onChange={(e) => setMode(e.target.value as RouteMode)}>
                  {(Object.keys(MODE_LABEL) as RouteMode[]).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
                </select>
              </label>
              <label><input type="checkbox" checked={back} onChange={(e) => setBack(e.target.checked)} /> ook terug</label>
              {sameCount > 1 && <label><input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} /> alle {sameCount}× naar deze bestemming</label>}
              <button disabled={!consent || (!hasOwnFrom && !labels.length)} onClick={() => onAdd(origin, mode, back, same)}>Toevoegen</button>
            </div>
            {!consent && <div className="muted small">Vink eerst hierboven aan dat het goed is om adressen op te zoeken.</div>}
            {!hasOwnFrom && !labels.length && <div className="muted small">Deze route vertrok vanaf "je locatie". Importeer je gelabelde plaatsen (Thuis/Werk) om een vertrekpunt te kunnen kiezen.</div>}
          </td>
        </tr>
      )}
    </>
  )
}

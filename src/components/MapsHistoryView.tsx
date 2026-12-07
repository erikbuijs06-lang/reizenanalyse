import { useEffect, useMemo, useState } from 'react'
import type { EChartsOption } from 'echarts'
import { db } from '../db'
import type { MapsItem, Trip, Visit } from '../types'
import { KIND_LABELS, perMonth, plannedVsDone, topTexts } from '../mapsHistory'
import { chartTheme } from '../lib/theme'
import { date, fmt0 } from '../lib/format'
import { EChart } from './EChart'
import { WeekHeatmap } from './Charts'
import { PlannedRoutes } from './PlannedRoutes'

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
/** Vaste kleuren per soort (categorisch palet, vaste volgorde). */
const KIND_COLORS: Partial<Record<MapsItem['kind'], { light: string; dark: string }>> = {
  search: { light: '#257de0', dark: '#338ced' }, route: { light: '#f47230', dark: '#e76624' },
  place: { light: '#00b894', dark: '#00a888' }, area: { light: '#f2a600', dark: '#d28e05' },
}
const MODE_LABEL: Record<NonNullable<MapsItem['mode']>, string> = { car: '🚗 Auto', cycling: '🚲 Fiets', walking: '🥾 Lopen', transit: '🚆 OV' }

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="card tile"><div className="muted small">{label}</div><div className="tile-value">{value}</div>{sub && <div className="muted small">{sub}</div>}</div>
}

function TopList({ title, rows, empty, showAddress }: { title: string; rows: ReturnType<typeof topTexts>; empty: string; showAddress?: boolean }) {
  return (
    <section className="card">
      <div className="card-head"><h2>{title}</h2></div>
      {rows.length === 0 ? <p className="muted small">{empty}</p> : (
        <table><tbody>
          {rows.map((r) => (
            <tr key={r.text}>
              <td>{r.text}{showAddress && r.address && r.address !== r.text && <div className="muted small">{r.address}</div>}</td>
              <td className="num">{fmt0(r.count)}×</td>
              <td className="num small muted">{date(r.last)}</td>
            </tr>
          ))}
        </tbody></table>
      )}
    </section>
  )
}

export default function MapsHistoryView({ year, allTrips, dark, dataVersion, onChanged }: { year: number | null; allTrips: Trip[]; dark: boolean; dataVersion: number; onChanged: () => Promise<void> }) {
  const [items, setItems] = useState<MapsItem[] | null>(null)
  const [visits, setVisits] = useState<Visit[]>([])
  useEffect(() => {
    db.maps.toArray().then(setItems)
    db.visits.toArray().then(setVisits)
  }, [dataVersion])

  const shown = useMemo(() => (items ?? []).filter((i) => i.kind !== 'label' && (year === null || new Date(i.time).getFullYear() === year)), [items, year])
  const { searches, routes, places } = useMemo(() => ({
    searches: shown.filter((i) => i.kind === 'search'), routes: shown.filter((i) => i.kind === 'route'), places: shown.filter((i) => i.kind === 'place'),
  }), [shown])
  const days = new Set(shown.map((i) => new Date(i.time).toDateString())).size
  const firstTime = shown.length ? Math.min(...shown.map((i) => i.time)) : 0
  const labels = (items ?? []).filter((i) => i.kind === 'label')
  const modes = new Map<NonNullable<MapsItem['mode']>, number>()
  for (const r of routes) if (r.mode) modes.set(r.mode, (modes.get(r.mode) ?? 0) + 1)
  const fromHere = routes.filter((r) => !r.from).length
  const pvd = useMemo(() => plannedVsDone(routes, allTrips.filter((t) => t.source !== 'maps'), visits), [routes, allTrips, visits])

  const chart = useMemo<EChartsOption>(() => {
    const c = chartTheme(dark)
    const kinds: MapsItem['kind'][] = ['search', 'route', 'place', 'area']
    const { months, series } = perMonth(shown, kinds)
    return {
      backgroundColor: 'transparent', textStyle: { color: c.text, fontFamily: 'inherit' },
      grid: { left: 8, right: 8, top: 40, bottom: 8, containLabel: true },
      legend: { top: 0, left: 0, textStyle: { color: c.textSecondary }, icon: 'roundRect', itemWidth: 12, itemHeight: 12 },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, backgroundColor: c.surface, borderColor: c.axis, textStyle: { color: c.text } },
      xAxis: { type: 'category', data: months.map((m) => `${MONTHS[+m.slice(5) - 1]} ${m.slice(2, 4)}`), axisLine: { lineStyle: { color: c.axis } }, axisTick: { show: false }, axisLabel: { color: c.textSecondary } },
      yAxis: { type: 'value', axisLabel: { color: c.textSecondary }, splitLine: { lineStyle: { color: c.grid } } },
      series: kinds.map((k) => ({ type: 'bar' as const, name: KIND_LABELS[k], stack: 'x', data: series.get(k) ?? [], barMaxWidth: 24,
        itemStyle: { color: KIND_COLORS[k]![dark ? 'dark' : 'light'], borderColor: c.surface, borderWidth: 1, borderRadius: 2 } })),
    }
  }, [shown, dark])

  if (!items) return <p className="card muted">Laden…</p>
  if (!shown.length) return <p className="card muted">Geen Google Maps-activiteit in deze periode.</p>

  return (
    <>
      <section className="tiles">
        <Tile label="Zoekopdrachten" value={fmt0(searches.length)} />
        <Tile label="Routes opgevraagd" value={fmt0(routes.length)} sub={routes.length ? `${fmt0((fromHere / routes.length) * 100)}% vanaf je locatie op dat moment` : undefined} />
        <Tile label="Plekken bekeken" value={fmt0(places.length)} />
        <Tile label="Dagen met Maps" value={fmt0(days)} sub={`sinds ${date(firstTime)}`} />
        {pvd.checked > 0 && <Tile label="Gepland en gedaan" value={`${fmt0((pvd.done / pvd.checked) * 100)}%`} sub={`van ${fmt0(pvd.checked)} routes met een precieze bestemming ging je er binnen een week ook heen`} />}
      </section>

      <section className="card">
        <div className="card-head"><h2>Maps-gebruik per maand</h2></div>
        <EChart option={chart} label="Staafgrafiek van Google Maps-activiteit per maand" />
      </section>

      <div className="two-col">
        <TopList title="🔎 Waar je het vaakst op zocht" rows={topTexts(searches)} empty="Geen zoekopdrachten." />
        <TopList title="🧭 Waar je het vaakst een route naartoe opvroeg" rows={topTexts(routes)} empty="Geen routes." showAddress />
      </div>
      <div className="two-col">
        <TopList title="📍 Plekken die je het vaakst bekeek" rows={topTexts(places)} empty="Geen bekeken plekken." />
        <section className="card">
          <div className="card-head"><h2>Routes: hoe wilde je reizen?</h2></div>
          {modes.size === 0 ? <p className="muted small">Bij je routes staat geen vervoermiddel.</p> : (
            <table><tbody>
              {[...modes].sort((a, b) => b[1] - a[1]).map(([m, n]) => (
                <tr key={m}><td>{MODE_LABEL[m]}</td><td className="num">{fmt0(n)}×</td><td className="num small muted">{fmt0((n / routes.length) * 100)}%</td></tr>
              ))}
              <tr><td className="muted">Onbekend</td><td className="num">{fmt0(routes.length - [...modes.values()].reduce((s, n) => s + n, 0))}×</td><td /></tr>
            </tbody></table>
          )}
          {pvd.notDone.length > 0 && (
            <>
              <h3 className="small" style={{ marginTop: 16 }}>Gepland maar (nog) niet geweest</h3>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {pvd.notDone.slice(0, 8).map((r) => <li key={r.id}>{r.text} <span className="muted">· {date(r.time)}</span></li>)}
              </ul>
            </>
          )}
        </section>
      </div>

      <PlannedRoutes routes={(items ?? []).filter((i) => i.kind === 'route')} labels={labels} trips={allTrips} onChanged={onChanged} />

      <WeekHeatmap trips={shown.map((i) => ({ start: i.time }) as Trip)} dark={dark} title="Wanneer gebruik je Google Maps?" subtitle="per weekdag en uur" />

      {labels.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>🏷️ Gelabelde plaatsen</h2></div>
          <p className="small muted">Deze gebruikt de app voor "thuis" (bijv. bij Verst van huis) en ze staan op de kaart.</p>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{labels.map((l) => <li key={l.id}><strong>{l.text}</strong>{l.address ? ` · ${l.address}` : ''}</li>)}</ul>
        </section>
      )}
      <p className="muted small">Uit je Google Takeout ("Mijn activiteit" → Maps). Het precieze traject van een route staat niet in die export, alleen de bestemming. Op de kaart: zet de laag "Maps-geschiedenis" aan.</p>
    </>
  )
}

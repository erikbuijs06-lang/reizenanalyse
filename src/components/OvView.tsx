import { useMemo, useState } from 'react'
import type { EChartsOption } from 'echarts'
import type { Trip } from '../types'
import { MODES } from '../modes'
import { CAPITAL_STATIONS, isTrainTrip, ovByMonth, ovRecords, ovTotals, stationStats, topRoutes } from '../ov'
import { chartTheme } from '../lib/theme'
import { date, duration, fmt0, km } from '../lib/format'
import { EChart } from './EChart'
import { WeekHeatmap } from './Charts'

const euro = (n: number) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(n)
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
const clock = (ms: number) => new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="card tile"><div className="muted small">{label}</div><div className="tile-value">{value}</div>{sub && <div className="muted small">{sub}</div>}</div>
}

function PerMonth({ trips, dark, hasCosts }: { trips: Trip[]; dark: boolean; hasCosts: boolean }) {
  const [metric, setMetric] = useState<'cost' | 'count'>(hasCosts ? 'cost' : 'count')
  const option = useMemo<EChartsOption>(() => {
    const c = chartTheme(dark)
    const { months, train, transit } = ovByMonth(trips, metric)
    const fmt = (v: number) => (metric === 'cost' ? euro(v) : `${fmt0(v)} ritten`)
    const series = [
      { name: MODES.train.label, data: train, color: MODES.train.color[dark ? 'dark' : 'light'] },
      { name: MODES.transit.label, data: transit, color: MODES.transit.color[dark ? 'dark' : 'light'] },
    ].filter((s) => s.data.some((v) => v > 0))
    return {
      backgroundColor: 'transparent', textStyle: { color: c.text, fontFamily: 'inherit' },
      grid: { left: 8, right: 8, top: series.length > 1 ? 40 : 12, bottom: 8, containLabel: true },
      legend: series.length > 1 ? { top: 0, left: 0, textStyle: { color: c.textSecondary }, icon: 'roundRect', itemWidth: 12, itemHeight: 12 } : undefined,
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, backgroundColor: c.surface, borderColor: c.axis, textStyle: { color: c.text }, valueFormatter: (v) => fmt(Number(v)) },
      xAxis: { type: 'category', data: months.map((m) => `${MONTHS[+m.slice(5) - 1]} ${m.slice(2, 4)}`), axisLine: { lineStyle: { color: c.axis } }, axisTick: { show: false }, axisLabel: { color: c.textSecondary } },
      yAxis: { type: 'value', axisLabel: { color: c.textSecondary, formatter: (v: number) => (metric === 'cost' ? `€${fmt0(v)}` : fmt0(v)) }, splitLine: { lineStyle: { color: c.grid } } },
      series: series.map((s) => ({ type: 'bar' as const, name: s.name, stack: 'x', data: s.data.map((v) => Math.round(v * 100) / 100), barMaxWidth: 28,
        itemStyle: { color: s.color, borderColor: c.surface, borderWidth: 1, borderRadius: 2 } })),
    }
  }, [trips, dark, metric])
  return (
    <section className="card">
      <div className="card-head">
        <h2>{metric === 'cost' ? 'Reiskosten' : 'Ritten'} per maand</h2>
        {hasCosts && (
          <div className="segmented" role="group" aria-label="Maatstaf">
            <button aria-pressed={metric === 'cost'} onClick={() => setMetric('cost')}>Kosten</button>
            <button aria-pressed={metric === 'count'} onClick={() => setMetric('count')}>Ritten</button>
          </div>
        )}
      </div>
      <EChart option={option} label={`Staafgrafiek van ${metric === 'cost' ? 'reiskosten' : 'ritten'} per maand`} />
    </section>
  )
}

export default function OvView({ trips, dark }: { trips: Trip[]; dark: boolean }) {
  const ov = useMemo(() => trips.filter((t) => t.ov), [trips])
  const tot = useMemo(() => ovTotals(ov), [ov])
  const routes = useMemo(() => topRoutes(ov), [ov])
  const stations = useMemo(() => stationStats(ov), [ov])
  const rec = useMemo(() => ovRecords(ov), [ov])
  const trains = useMemo(() => ov.filter(isTrainTrip), [ov])
  const visitedCodes = new Set(stations.filter((s) => s.code).map((s) => s.code!))
  const nlStations = stations.filter((s) => s.code && s.country === 'NL').length
  const capitals = CAPITAL_STATIONS.filter(([, codes]) => codes.some((c) => visitedCodes.has(c)))

  if (!ov.length) {
    return <p className="card muted">Nog geen NS- of OV-chipkaartgegevens in deze periode. Exporteer je reishistorie als CSV via Mijn NS of ov-chipkaart.nl en sleep het bestand in de app.</p>
  }

  return (
    <>
      <section className="tiles">
        <Tile label="Treinreizen" value={fmt0(tot.trainCount)} sub={tot.transitCount ? `+ ${fmt0(tot.transitCount)} bus/tram/metro` : undefined} />
        <Tile label="Treinkilometers" value={km(tot.trainKm)} sub={tot.allTariff ? 'volgens de NS-tariefafstand' : 'tariefafstand, deels geschat'} />
        {tot.timedTrainCount > 0 && <Tile label="In de trein" value={`${fmt0(tot.trainHours)} uur`} sub={`gem. ${duration((tot.trainHours * 3600) / tot.timedTrainCount)} per reis${tot.timedTrainCount < tot.trainCount ? ` (van ${fmt0(tot.timedTrainCount)} reizen met in- en uitchecktijd)` : ''}`} />}
        {tot.hasCosts && <Tile label="Reiskosten" value={euro(tot.totalCost)} sub={[
          tot.avgTrainCost !== undefined ? `gem. ${euro(tot.avgTrainCost)} per betaalde treinreis` : '',
          tot.freeTrainCount ? `${fmt0(tot.freeTrainCount)} reizen zonder kosten (bijv. abonnement)` : '',
        ].filter(Boolean).join(' · ') || undefined} />}
        {tot.costPerKm !== undefined && <Tile label="Prijs per km" value={euro(tot.costPerKm)} sub="met de trein, alleen betaalde reizen" />}
        <Tile label="Stations" value={`${fmt0(nlStations)} / 397`} sub={`Nederlandse stations bezocht${stations.some((s) => s.country && s.country !== 'NL') ? ` · +${stations.filter((s) => s.country && s.country !== 'NL').length} in het buitenland` : ''}`} />
        <Tile label="In de spits" value={`${fmt0(tot.peakShare * 100)}%`} sub="van je treinreizen (werkdagen 6:30–9:00 en 16:00–18:30)" />
        {tot.firstClassShare > 0 && <Tile label="1e klas" value={`${fmt0(tot.firstClassShare * 100)}%`} sub="van je treinreizen" />}
        {tot.missedCount > 0 && <Tile label="Vergeten uit te checken" value={`${fmt0(tot.missedCount)}×`} sub={tot.missedCost ? `kostte ${euro(tot.missedCost)}` : undefined} />}
      </section>

      <PerMonth trips={ov} dark={dark} hasCosts={tot.hasCosts} />

      <div className="two-col">
        <section className="card">
          <div className="card-head"><h2>Je vaste trajecten</h2></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Traject</th><th className="num">Keer</th><th className="num">Gem. reistijd</th>{tot.hasCosts && <th className="num">Totaal</th>}</tr></thead>
              <tbody>
                {routes.map((r) => (
                  <tr key={r.key}>
                    <td>{r.a} ⇄ {r.b}<div className="muted small">{r.km ? `${km(r.km)} · ` : ''}laatst {date(r.last)}</div></td>
                    <td className="num">{fmt0(r.count)}</td>
                    <td className="num">{r.avgMin ? duration(r.avgMin * 60) : '–'}</td>
                    {tot.hasCosts && <td className="num">{euro(r.costEur)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>Je stations</h2></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Station</th><th className="num">In-/uitgecheckt</th><th className="num">Eerste keer</th></tr></thead>
              <tbody>
                {stations.slice(0, 12).map((s) => (
                  <tr key={s.code ?? s.name}>
                    <td>{s.code ? '🚉' : '🚏'} {s.name}</td>
                    <td className="num">{fmt0(s.count)}×</td>
                    <td className="num small">{date(s.first)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {stations.length > 12 && <p className="muted small">en nog {stations.length - 12} andere stations en haltes</p>}
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h2>Opvallende reizen</h2></div>
        <div className="extremes">
          {rec.longest && <div><div className="muted small">📏 Langste reis</div><strong>{km(rec.longest.distanceM / 1000)}</strong><div className="muted small">{rec.longest.name} · {date(rec.longest.start)}</div></div>}
          {rec.priciest?.ov?.costEur ? <div><div className="muted small">💸 Duurste reis</div><strong>{euro(rec.priciest.ov.costEur)}</strong><div className="muted small">{rec.priciest.name} · {date(rec.priciest.start)}</div></div> : null}
          {rec.slowest && rec.slowest.durationS > 0 && <div><div className="muted small">⏳ Langste reistijd</div><strong>{duration(rec.slowest.durationS)}</strong><div className="muted small">{rec.slowest.name} · {date(rec.slowest.start)}</div></div>}
          {rec.earliest && <div><div className="muted small">🌅 Vroegste check-in</div><strong>{clock(rec.earliest.start)}</strong><div className="muted small">{rec.earliest.ov?.from} · {date(rec.earliest.start)}</div></div>}
          {rec.latest && <div><div className="muted small">🌙 Laatste check-in</div><strong>{clock(rec.latest.start)}</strong><div className="muted small">{rec.latest.ov?.from} · {date(rec.latest.start)}</div></div>}
          <div><div className="muted small">🏛️ Provinciehoofdsteden per trein</div><strong>{capitals.length} / 12</strong><div className="muted small">{capitals.map(([n]) => n).join(', ') || '–'}</div></div>
        </div>
      </section>

      {trains.length > 0 && <WeekHeatmap trips={trains} dark={dark} />}
      <p className="muted small">
        Afstanden volgens de NS-tarieftabel (tariefeenheden, ongeveer gelijk aan spoorkilometers). Stations en afstanden: Rijden de Treinen (open data).
        Bus-, tram- en metroritten tellen mee voor kosten en aantallen, maar niet voor kilometers.
      </p>
    </>
  )
}

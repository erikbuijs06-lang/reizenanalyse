import { useMemo, useState } from 'react'
import type { EChartsOption } from 'echarts'
import type { Trip } from '../types'
import { MODES } from '../modes'
import { byMode, byPeriod, cumulativeByYear, weekdayHour } from '../stats'
import { chartTheme, BLUE_RAMP } from '../lib/theme'
import { fmt0, fmt1 } from '../lib/format'
import { EChart } from './EChart'

const base = (dark: boolean) => {
  const c = chartTheme(dark)
  return {
    c,
    common: {
      backgroundColor: 'transparent',
      textStyle: { color: c.text, fontFamily: 'inherit' },
      animationDuration: 300,
    } satisfies EChartsOption,
    tooltip: {
      backgroundColor: c.surface,
      borderColor: c.axis,
      textStyle: { color: c.text },
    },
    axis: {
      axisLine: { lineStyle: { color: c.axis } },
      axisTick: { show: false },
      axisLabel: { color: c.textSecondary },
      splitLine: { lineStyle: { color: c.grid } },
    },
  }
}

const MONTH_NAMES = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']

export function DistanceOverTime({ trips, dark }: { trips: Trip[]; dark: boolean }) {
  const multiYear = new Set(trips.map((t) => new Date(t.start).getFullYear())).size > 1
  const [unit, setUnit] = useState<'month' | 'year'>('month')
  // Vliegen zet de schaal op zijn kop (een vlucht is zo duizend km): standaard weglaten
  const hasFlights = trips.some((t) => t.mode === 'flight')
  const [withFlights, setWithFlights] = useState(false)
  const shown = useMemo(() => (withFlights ? trips : trips.filter((t) => t.mode !== 'flight')), [trips, withFlights])
  const effective = multiYear ? unit : 'month'
  const option = useMemo<EChartsOption>(() => {
    const { c, common, tooltip, axis } = base(dark)
    const { periods, series } = byPeriod(shown, effective)
    const label = (p: string) => (effective === 'year' ? p : `${MONTH_NAMES[+p.slice(5) - 1]} ${p.slice(2, 4)}`)
    return {
      ...common,
      grid: { left: 8, right: 8, top: 40, bottom: 8, containLabel: true },
      legend: { top: 0, left: 0, textStyle: { color: c.textSecondary }, icon: 'roundRect', itemWidth: 12, itemHeight: 12 },
      tooltip: {
        ...tooltip, trigger: 'axis', axisPointer: { type: 'shadow' },
        valueFormatter: (v) => `${fmt1(Number(v))} km`,
      },
      xAxis: { type: 'category', data: periods.map(label), ...axis, splitLine: { show: false } },
      yAxis: { type: 'value', ...axis, axisLabel: { ...axis.axisLabel, formatter: (v: number) => `${fmt0(v)} km` } },
      series: [...series].map(([mode, data]) => ({
        name: MODES[mode].label,
        type: 'bar' as const,
        stack: 'km',
        data: data.map((v) => Math.round(v * 10) / 10),
        itemStyle: { color: MODES[mode].color[dark ? 'dark' : 'light'], borderColor: c.surface, borderWidth: 1, borderRadius: 2 },
        barMaxWidth: 28,
      })),
    }
  }, [shown, dark, effective])

  return (
    <section className="card">
      <div className="card-head">
        <h2>Kilometers per {effective === 'year' ? 'jaar' : 'maand'}</h2>
        {hasFlights && (
          <label className="chip"><input type="checkbox" checked={withFlights} onChange={(e) => setWithFlights(e.target.checked)} /> Met vliegen</label>
        )}
        {multiYear && (
          <div className="segmented" role="group" aria-label="Periode">
            <button aria-pressed={unit === 'month'} onClick={() => setUnit('month')}>Maand</button>
            <button aria-pressed={unit === 'year'} onClick={() => setUnit('year')}>Jaar</button>
          </div>
        )}
      </div>
      <EChart option={option} label="Gestapelde staafgrafiek van kilometers per periode, per vervoersmiddel" />
    </section>
  )
}

export function ModeSplit({ trips, dark }: { trips: Trip[]; dark: boolean }) {
  const [metric, setMetric] = useState<'distanceKm' | 'hours' | 'count'>('distanceKm')
  const rows = useMemo(() => byMode(trips).sort((a, b) => b[metric] - a[metric]), [trips, metric])
  const total = rows.reduce((s, r) => s + r[metric], 0)
  const unit = { distanceKm: 'km', hours: 'uur', count: 'keer' }[metric]
  const option = useMemo<EChartsOption>(() => {
    const { c, common, tooltip, axis } = base(dark)
    return {
      ...common,
      grid: { left: 8, right: 130, top: 4, bottom: 4, containLabel: true },
      tooltip: { ...tooltip, trigger: 'item', valueFormatter: (v) => `${fmt1(Number(v))} ${unit}` },
      xAxis: { type: 'value', show: false },
      yAxis: {
        type: 'category', inverse: true, ...axis, axisLine: { show: false },
        axisLabel: { color: c.text }, data: rows.map((r) => `${MODES[r.mode].emoji} ${MODES[r.mode].label}`),
      },
      series: [{
        type: 'bar', barMaxWidth: 22,
        data: rows.map((r) => ({
          value: Math.round(r[metric] * 10) / 10,
          itemStyle: { color: MODES[r.mode].color[dark ? 'dark' : 'light'], borderRadius: [0, 4, 4, 0] },
        })),
        label: {
          show: true, position: 'right', color: c.textSecondary,
          formatter: (p) => `${fmt0(Number(p.value))} ${unit} · ${fmt0((Number(p.value) / (total || 1)) * 100)}%`,
        },
      }],
    }
  }, [rows, dark, metric, total, unit])

  return (
    <section className="card">
      <div className="card-head">
        <h2>Verdeling per vervoersmiddel</h2>
        <div className="segmented" role="group" aria-label="Maatstaf">
          <button aria-pressed={metric === 'distanceKm'} onClick={() => setMetric('distanceKm')}>Km</button>
          <button aria-pressed={metric === 'hours'} onClick={() => setMetric('hours')}>Tijd</button>
          <button aria-pressed={metric === 'count'} onClick={() => setMetric('count')}>Aantal</button>
        </div>
      </div>
      <EChart option={option} height={Math.max(120, rows.length * 44)} label="Staafgrafiek van de verdeling per vervoersmiddel" />
    </section>
  )
}

export function YearComparison({ trips, dark }: { trips: Trip[]; dark: boolean }) {
  const option = useMemo<EChartsOption>(() => {
    const { c, common, tooltip, axis } = base(dark)
    const data = [...cumulativeByYear(trips)].sort((a, b) => a[0] - b[0]).slice(-6)
    // Oudere jaren lichter, recentste jaar donkerst en dikst.
    const ramp = dark ? BLUE_RAMP.slice(1, 6).reverse() : BLUE_RAMP.slice(2)
    const days = Array.from({ length: 366 }, (_, i) => i)
    const dayLabel = (i: number) => {
      const d = new Date(2024, 0, 1 + i)
      return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`
    }
    return {
      ...common,
      grid: { left: 8, right: 56, top: 32, bottom: 8, containLabel: true },
      legend: { top: 0, left: 0, textStyle: { color: c.textSecondary } },
      tooltip: { ...tooltip, trigger: 'axis', valueFormatter: (v) => (v == null || Number.isNaN(v) ? '–' : `${fmt0(Number(v))} km`) },
      xAxis: {
        type: 'category', data: days.map(dayLabel), boundaryGap: false, ...axis, splitLine: { show: false },
        axisLabel: { color: c.textSecondary, interval: (i: number) => new Date(2024, 0, 1 + i).getDate() === 1, formatter: (v: string) => v.split(' ')[1] },
      },
      yAxis: { type: 'value', ...axis, axisLabel: { ...axis.axisLabel, formatter: (v: number) => `${fmt0(v)}` } },
      series: data.map(([year, values], i) => {
        const last = i === data.length - 1
        const color = ramp[Math.round((i / Math.max(1, data.length - 1)) * (ramp.length - 1))]
        return {
          name: String(year), type: 'line' as const, showSymbol: false, data: values.map((v) => (Number.isNaN(v) ? null : Math.round(v))),
          lineStyle: { width: last ? 3 : 2, color }, itemStyle: { color },
          endLabel: { show: true, color: c.textSecondary, formatter: `${year}` },
          emphasis: { focus: 'series' as const },
        }
      }),
    }
  }, [trips, dark])

  return (
    <section className="card">
      <div className="card-head"><h2>Jaren vergelijken <span className="muted small">cumulatieve km</span></h2></div>
      <EChart option={option} label="Lijngrafiek van cumulatieve kilometers per jaar" />
    </section>
  )
}

export function WeekHeatmap({ trips, dark, title = 'Wanneer ben je onderweg?', subtitle = 'starttijden per weekdag en uur' }: { trips: Trip[]; dark: boolean; title?: string; subtitle?: string }) {
  const option = useMemo<EChartsOption>(() => {
    const { c, common, tooltip, axis } = base(dark)
    const grid = weekdayHour(trips)
    const days = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
    const data = grid.flatMap((row, d) => row.map((v, h) => [h, d, v || '-']))
    const max = Math.max(1, ...grid.flat())
    return {
      ...common,
      grid: { left: 8, right: 8, top: 8, bottom: 48, containLabel: true },
      tooltip: {
        ...tooltip, trigger: 'item',
        formatter: (p) => {
          const [h, d, v] = (p as unknown as { value: [number, number, number | string] }).value
          return `${days[d]} ${h}:00–${h + 1}:00<br/><b>${v === '-' ? 0 : v}</b> activiteiten gestart`
        },
      },
      xAxis: { type: 'category', data: Array.from({ length: 24 }, (_, h) => `${h}`), ...axis, splitLine: { show: false } },
      yAxis: { type: 'category', data: days, inverse: true, ...axis, axisLine: { show: false }, splitLine: { show: false } },
      visualMap: {
        min: 0, max, calculable: false, orient: 'horizontal', left: 'center', bottom: 0, itemHeight: 120,
        inRange: { color: dark ? [...BLUE_RAMP].reverse() : BLUE_RAMP }, textStyle: { color: c.textSecondary }, text: ['vaak', 'zelden'],
      },
      series: [{
        type: 'heatmap', data,
        itemStyle: { borderColor: c.surface, borderWidth: 2, borderRadius: 3 },
        emphasis: { itemStyle: { borderColor: c.text } },
      }],
    }
  }, [trips, dark])
  return (
    <section className="card">
      <div className="card-head"><h2>{title} <span className="muted small">{subtitle}</span></h2></div>
      <EChart option={option} height={300} label="Heatmap van starttijden per weekdag en uur" />
    </section>
  )
}

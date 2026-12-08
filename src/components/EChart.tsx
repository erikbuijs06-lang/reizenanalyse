import { useEffect, useRef } from 'react'
import * as echarts from 'echarts'

type Opt = Record<string, unknown>
const asList = (x: unknown): Opt[] => (Array.isArray(x) ? x : x ? [x] : []) as Opt[]

/**
 * Op een smal scherm (telefoon): de legenda op één regel die je kunt doorbladeren in plaats van over de
 * grafiek heen, en aslabels die elkaar overlappen weglaten.
 */
function fitToWidth(option: echarts.EChartsOption, width: number): echarts.EChartsOption {
  const o = { ...(option as Opt) }
  const narrow = width < 560
  if (narrow && o.legend) o.legend = asList(o.legend).map((l) => ({ ...l, type: 'scroll', pageIconSize: 10 }))
  for (const k of ['xAxis', 'yAxis'] as const) {
    if (!o[k]) continue
    const axes = asList(o[k]).map((a) => ({ ...a, axisLabel: { hideOverlap: true, ...(a.axisLabel as Opt), ...(narrow ? { fontSize: 10 } : {}) } }))
    o[k] = Array.isArray(o[k]) ? axes : axes[0]
  }
  if (narrow && o.grid && !Array.isArray(o.grid)) {
    const g = o.grid as Opt
    o.grid = { ...g, left: typeof g.left === 'number' ? Math.min(g.left, 40) : g.left, right: typeof g.right === 'number' ? Math.min(g.right, 12) : g.right }
  }
  return o as echarts.EChartsOption
}

/** Dunne wrapper om ECharts die meeschaalt met de breedte van de pagina. */
export function EChart({ option, height = 320, label }: { option: echarts.EChartsOption; height?: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)

  useEffect(() => {
    if (!ref.current) return
    chart.current = echarts.init(ref.current, undefined, { renderer: 'svg' })
    const ro = new ResizeObserver(() => chart.current?.resize())
    ro.observe(ref.current)
    return () => { ro.disconnect(); chart.current?.dispose() }
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!chart.current || !el) return
    chart.current.setOption(fitToWidth(option, el.clientWidth), true)
  }, [option])

  return <div ref={ref} style={{ height, width: '100%' }} role="img" aria-label={label} />
}

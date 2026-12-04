import { useEffect, useRef } from 'react'
import * as echarts from 'echarts'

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

  useEffect(() => { chart.current?.setOption(option, true) }, [option])

  return <div ref={ref} style={{ height, width: '100%' }} role="img" aria-label={label} />
}

import { useEffect, useMemo, useState } from 'react'
import type { EChartsOption } from 'echarts'
import type { Trip } from '../types'
import { EChart } from './EChart'
import { climbFromProfile, hasElevationConsent, profileForLine, setElevationConsent, type ProfilePoint } from '../lib/elevation'
import { haversineM } from '../lib/geo'
import type { Summit } from '../knowledge/peaks'
import { MODES } from '../modes'
import { date, fmt0, km } from '../lib/format'

/**
 * Hoogteprofiel van één tocht (zoals Komoot): hoogte tegen afstand, met de toppen waar je langs kwam.
 * `onHover` geeft de plek onder de muis door, zodat de kaart er een stip kan zetten.
 */
export function ElevationProfile({ trip, coords, summits, onHover, onClose }: {
  trip: Trip; coords: [number, number][]; summits: Summit[]; onHover: (p?: [number, number]) => void; onClose: () => void
}) {
  const [consent, setConsent] = useState(hasElevationConsent)
  const [profile, setProfile] = useState<ProfilePoint[] | null>(null)
  useEffect(() => {
    if (!consent) return
    let cancelled = false
    profileForLine(coords).then((p) => { if (!cancelled) setProfile(p) }).catch(() => { if (!cancelled) setProfile([]) })
    return () => { cancelled = true }
  }, [coords, consent])
  // Toppen langs deze tocht, op hun plek in het profiel
  const tops = useMemo(() => {
    if (!profile?.length) return []
    return summits.flatMap((s) => {
      let best = -1, bestD = 120
      profile.forEach((p, i) => { const d = haversineM(p.lat, p.lng, s.lat, s.lng); if (d < bestD) { bestD = d; best = i } })
      return best >= 0 ? [{ s, p: profile[best] }] : []
    })
  }, [profile, summits])
  const option = useMemo<EChartsOption | null>(() => {
    if (!profile?.length) return null
    const min = Math.min(...profile.map((p) => p.ele)), max = Math.max(...profile.map((p) => p.ele))
    return {
      grid: { left: 46, right: 14, top: 26, bottom: 28 },
      tooltip: { trigger: 'axis', formatter: (ps: unknown) => { const p = (ps as { data: [number, number] }[])[0]; return `${p.data[0].toFixed(1)} km · ${fmt0(p.data[1])} m` } },
      xAxis: { type: 'value', max: Math.ceil(profile[profile.length - 1].km), axisLabel: { formatter: '{value} km' } },
      yAxis: { type: 'value', min: Math.floor((min - (max - min) * 0.1) / 10) * 10, axisLabel: { formatter: '{value} m' } },
      series: [{
        type: 'line', showSymbol: false, smooth: 0.3, data: profile.map((p) => [Math.round(p.km * 100) / 100, Math.round(p.ele)]),
        lineStyle: { color: '#8a5a2b', width: 2 }, areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(138,90,43,.45)' }, { offset: 1, color: 'rgba(138,90,43,.04)' }] } },
        markPoint: { symbol: 'triangle', symbolSize: 12, itemStyle: { color: '#8a5a2b' }, label: { show: true, position: 'top', fontSize: 10, formatter: '{b}' },
          data: tops.map(({ s, p }) => ({ name: s.name, coord: [Math.round(p.km * 100) / 100, Math.round(p.ele)] })) },
      }],
    }
  }, [profile, tops])
  const climb = profile?.length ? climbFromProfile(profile.map((p) => p.ele)) : 0
  return (
    <div className="elev-panel" onMouseLeave={() => onHover(undefined)}>
      <div className="elev-head">
        <strong>📈 {MODES[trip.mode].emoji} {trip.name || trip.subtype}</strong>
        <span className="muted small">{date(trip.start)} · {km(trip.distanceM / 1000)}</span>
        <button className="link small" onClick={onClose} aria-label="Sluiten">✕</button>
      </div>
      {!consent ? (
        <label className="small"><input type="checkbox" onChange={(e) => { setElevationConsent(e.target.checked); setConsent(e.target.checked) }} /> De app mag hoogtes ophalen bij de openbare hoogtekaart (Mapzen/AWS). Alleen kaartvakjes gaan mee, niet je route.</label>
      ) : !profile ? <p className="muted small"><span className="spinner" aria-hidden />Hoogteprofiel maken…</p>
        : !profile.length ? <p className="muted small">Geen hoogtegegevens voor deze tocht.</p> : (
          <>
            <div className="elev-stats small">
              <span>⬆️ {fmt0(climb)} m klimmen</span><span>🔝 {fmt0(Math.max(...profile.map((p) => p.ele)))} m hoogste punt</span><span>⬇️ {fmt0(Math.min(...profile.map((p) => p.ele)))} m laagste</span>
              {tops.length > 0 && <span>▲ {tops.map((t) => t.s.name).join(', ')}</span>}
            </div>
            <div onMouseMove={(e) => {
              const box = (e.currentTarget as HTMLDivElement).getBoundingClientRect()
              const f = Math.min(1, Math.max(0, (e.clientX - box.left - 46) / (box.width - 60)))
              const target = f * profile[profile.length - 1].km
              const p = profile.reduce((a, b) => (Math.abs(b.km - target) < Math.abs(a.km - target) ? b : a))
              onHover([p.lng, p.lat])
            }}>
              {option && <EChart option={option} height={190} label="Hoogteprofiel" />}
            </div>
          </>
        )}
    </div>
  )
}

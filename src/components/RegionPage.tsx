import { useEffect, useMemo, useState } from 'react'
import { db } from '../db'
import type { Mode, Photo, Trip } from '../types'
import { useRegionPage } from '../achievements/useAchievementData'
import type { RegionPageData } from '../knowledge/regionPage'
import { levelOf } from '../knowledge/score'
import { MODES, MODE_ORDER } from '../modes'
import { date, fmt0, km } from '../lib/format'
import { StepNote } from './JourneysView'
import { RegionInfoCard } from './RegionInfo'

const KIND: Record<RegionPageData['kind'], string> = { land: 'Land', regio: 'Regio', prov: 'Provincie', gem: 'Gemeente' }
const SUB: Record<string, string> = { land: "regio's", prov: 'gemeenten' }
const MONTHS = ['j', 'f', 'm', 'a', 'm', 'j', 'j', 'a', 's', 'o', 'n', 'd']
const modeColor = (m: string) => (m in MODES ? MODES[m as Mode].color.light : m === 'visit' ? '#7c3aed' : '#888')
const modeEmoji = (m: string) => (m in MODES ? MODES[m as Mode].emoji : m === 'visit' ? '🛏️' : m === 'photo' ? '📷' : '')

/** Kaartje van het gebied (SVG): deelgebieden, grens en jouw plekken. */
function RegionMap({ d }: { d: RegionPageData }) {
  const view = useMemo(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const r of d.outline) for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]) }
    // Grote landen met verre eilanden: inzoomen op waar je was als dat veel kleiner is
    const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180)
    const W = 600, scale = W / Math.max(1e-6, (x1 - x0) * k)
    const H = Math.min(520, Math.max(220, (y1 - y0) * scale))
    const s = Math.min(scale, H / Math.max(1e-6, y1 - y0))
    const px = (x: number, y: number) => `${((x - x0) * k * s).toFixed(1)},${((y1 - y) * s).toFixed(1)}`
    const path = (r: number[]) => { let p = ''; for (let i = 0; i < r.length; i += 2) p += `${i ? 'L' : 'M'}${px(r[i], r[i + 1])}`; return p + 'Z' }
    return { w: (x1 - x0) * k * s, h: (y1 - y0) * s, px, path }
  }, [d])
  return (
    <svg className="region-map" viewBox={`-4 -4 ${view.w + 8} ${view.h + 8}`} role="img" aria-label={`Kaartje van ${d.name}`}>
      {d.parts.map((p) => p.rings.map((r, i) => <path key={`${p.code}${i}`} d={view.path(r)} className={p.visited ? 'part visited' : 'part'}><title>{p.name}{p.visited ? ` · sinds ${date(p.first!)}` : ' · nog niet geweest'}</title></path>))}
      {d.outline.map((r, i) => <path key={i} d={view.path(r)} className="outline" />)}
      {d.points.map(([x, y, m], i) => { const [cx, cy] = view.px(x, y).split(','); return <circle key={i} cx={cx} cy={cy} r={1.6} fill={modeColor(m)} /> })}
    </svg>
  )
}

/** Per jaar een strook met de maanden; hoe donkerder, hoe meer dagen. */
function YearStrips({ days }: { days: number[] }) {
  const byYear = new Map<number, number[]>()
  for (const t of days) { const d = new Date(t); const y = byYear.get(d.getFullYear()) ?? Array(12).fill(0); y[d.getMonth()]++; byYear.set(d.getFullYear(), y) }
  const years = [...byYear.keys()].sort((a, b) => b - a)
  return (
    <div className="year-strips">
      {years.map((y) => (
        <div key={y} className="year-strip">
          <span className="muted small">{y}</span>
          <span className="months">{byYear.get(y)!.map((n, m) => <span key={m} title={`${n} ${n === 1 ? 'dag' : 'dagen'}`} style={{ opacity: n ? Math.min(1, 0.25 + n / 10) : 0.08 }}>{MONTHS[m]}</span>)}</span>
          <span className="small">{byYear.get(y)!.reduce((a, b) => a + b, 0)} d</span>
        </div>
      ))}
    </div>
  )
}

export default function RegionPage({ id, allTrips, dataVersion, score, onBack, onOpenDay }: {
  id: string; allTrips: Trip[]; dataVersion: number; score?: number; onBack: () => void; onOpenDay: (r: { from: number; to: number; label: string }) => void
}) {
  const { data: d, error, loading } = useRegionPage(allTrips, dataVersion, id)
  const infoTarget = useMemo(() => (d ? { key: d.id, name: d.name } : null), [d])
  const [stepPhotos, setStepPhotos] = useState<Photo[]>([])
  useEffect(() => {
    const ids = new Set(d?.steps.map((s) => s.id) ?? [])
    if (!ids.size) return
    db.photos.filter((p) => !!p.step && ids.has(p.step)).toArray().then(setStepPhotos).catch(() => {})
  }, [d])
  if (error) return <section className="card"><button className="link small" onClick={onBack}>← Terug</button><p className="status error">{error}</p></section>
  if (loading || !d) return <section className="card"><button className="link small" onClick={onBack}>← Terug</button><p className="muted"><span className="spinner" aria-hidden />Gebied uitzoeken…</p></section>
  const totalKm = Object.values(d.kmByMode).reduce((a, b) => a + (b ?? 0), 0)
  const visited = d.parts.filter((p) => p.visited).length
  const lv = score !== undefined ? levelOf(score) : undefined
  return (
    <>
      <section className="card region-head">
        <button className="link small" onClick={onBack}>← Terug</button>
        <div className="muted small">{KIND[d.kind]}</div>
        <h2 className="region-title">{d.name}</h2>
        {lv && <div className="small region-level">{lv.emoji} {lv.title} · kennisscore <strong>{score}</strong></div>}
        <RegionMap d={d} />
        <div className="tiles">
          <div className="card tile"><div className="muted small">Eerste keer</div><div className="tile-value">{d.days.length ? date(d.days[0]) : '–'}</div></div>
          <div className="card tile"><div className="muted small">Laatste keer</div><div className="tile-value">{d.days.length ? date(d.days[d.days.length - 1]) : '–'}</div></div>
          <div className="card tile"><div className="muted small">Dagen</div><div className="tile-value">{fmt0(d.days.length)}</div><div className="muted small">{d.visits.length} {d.visits.length === 1 ? 'bezoek' : 'bezoeken'}</div></div>
          <div className="card tile"><div className="muted small">Afgelegd in het gebied</div><div className="tile-value">{km(totalKm)}</div></div>
          {d.parts.length > 0 && <div className="card tile"><div className="muted small">{SUB[d.kind]}</div><div className="tile-value">{visited} <span className="muted">/ {d.parts.length}</span></div></div>}
        </div>
      </section>
      {infoTarget && <section className="card"><h2>Over {d.name}</h2><RegionInfoCard target={infoTarget} /></section>}
      {totalKm > 0 && (
        <section className="card">
          <h2>Hoe je er reisde</h2>
          <div className="mode-bar tall">{MODE_ORDER.filter((m) => d.kmByMode[m]).map((m) => <span key={m} style={{ width: `${(d.kmByMode[m]! / totalKm) * 100}%`, background: MODES[m].color.light }} title={MODES[m].label} />)}</div>
          <div className="mode-legend small">{MODE_ORDER.filter((m) => d.kmByMode[m]).sort((a, b) => d.kmByMode[b]! - d.kmByMode[a]!).map((m) => <span key={m}>{MODES[m].emoji} {MODES[m].label} {km(d.kmByMode[m]!)} ({fmt0((d.kmByMode[m]! / totalKm) * 100)}%)</span>)}</div>
        </section>
      )}
      <section className="card">
        <h2>Wanneer je er was</h2>
        <YearStrips days={d.days} />
        <ul className="visit-list">
          {d.visits.slice(0, 30).map((v) => (
            <li key={v.from}>
              <span><strong>{date(v.from)}</strong>{v.days > 1 ? ` – ${date(v.to)}` : ''} <span className="muted small">· {v.days} {v.days === 1 ? 'dag' : 'dagen'}</span></span>
              <span className="small">{v.modes.map(modeEmoji).join(' ')}</span>
              <button className="link small" onClick={() => onOpenDay({ from: v.from, to: v.to + 86400000 - 1, label: `${d.name} (${date(v.from)})` })}>🗺️ Op de kaart</button>
            </li>
          ))}
        </ul>
        {d.visits.length > 30 && <p className="muted small">En nog {d.visits.length - 30} eerdere bezoeken.</p>}
      </section>
      {d.steps.length > 0 && (
        <section className="card">
          <h2>Uit je Polarsteps-dagboek <span className="muted small">{d.steps.length} {d.steps.length === 1 ? 'stap' : 'stappen'}</span></h2>
          <div className="step-list">{d.steps.slice(0, 40).map((st) => <StepNote key={st.id} st={st} photos={stepPhotos} />)}</div>
        </section>
      )}
      {d.parts.length > 0 && (
        <section className="card">
          <h2>{SUB[d.kind][0].toUpperCase() + SUB[d.kind].slice(1)} <span className="muted small">{visited} van {d.parts.length}</span></h2>
          <div className="part-chips">{d.parts.map((p) => <span key={p.code} className={`part-chip ${p.visited ? 'on' : ''}`} title={p.visited ? `Sinds ${date(p.first!)}` : 'Nog niet geweest'}>{p.visited ? '✓ ' : ''}{p.name}</span>)}</div>
        </section>
      )}
    </>
  )
}

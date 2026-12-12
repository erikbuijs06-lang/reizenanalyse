import { useMemo, useState } from 'react'
import type { Trip } from '../types'
import { useAchievementData } from '../achievements/useAchievementData'
import { MODES } from '../modes'
import { date, fmt0, km } from '../lib/format'
import { parseDateQuery } from '../lib/dateQuery'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const DAY = 86400000
const dayRange = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return { from: d.getTime(), to: d.getTime() + DAY - 1 } }

interface Hit { key: string; icon: string; title: string; sub: string; at: number; region?: string; range?: { from: number; to: number; label: string } }

/** "Wanneer was ik in …?": zoek in je gebieden en ritten; een resultaat opent die dag op de kaart. */
export function Search({ allTrips, dataVersion, onOpen, onOpenRegion }: { allTrips: Trip[]; dataVersion: number; onOpen: (r: { from: number; to: number; label: string }) => void; onOpenRegion: (id: string) => void }) {
  const [q, setQ] = useState('')
  const active = q.trim().length >= 2
  const { data, loading } = useAchievementData(allTrips, dataVersion, active)
  const hits = useMemo<Hit[]>(() => {
    if (!active) return []
    const n = norm(q.trim())
    const out: Hit[] = []
    // Een datum of periode ("juli 2025", "12 juli", "zomer 2024"): wat deed je toen?
    const dr = parseDateQuery(q)
    if (dr) {
      const inRange = allTrips.filter((t) => !t.virtual && t.start >= dr.from && t.start <= dr.to)
      const dist = inRange.reduce((a, t) => a + t.distanceM, 0) / 1000
      const label = dr.label.charAt(0).toUpperCase() + dr.label.slice(1)
      out.push({ key: `datum${dr.from}`, icon: '📅', title: label, at: dr.from, range: { from: dr.from, to: dr.to, label },
        sub: inRange.length ? `${fmt0(inRange.length)} ${inRange.length === 1 ? 'rit' : 'ritten'} · ${km(dist)} · tik om het op de kaart te zien` : 'Geen ritten in deze periode · tik voor de kaart' })
    }
    if (data) {
      const r = data.regions
      const add = (icon: string, kind: string, pre: string, m: Map<string, { name: string; first: number }>) => {
        for (const [code, v] of m) if (norm(v.name).includes(n)) out.push({ key: `${kind}${code}`, icon, title: v.name, sub: `${kind} · voor het eerst op ${date(v.first)} · tik voor de gebiedspagina`, at: v.first, region: `${pre}:${code}` })
      }
      add('🌍', 'Land', 'land', r.countries); add('🗺️', 'Regio', 'regio', r.admin1); add('🏞️', 'Provincie', 'prov', r.provincies); add('🏘️', 'Gemeente', 'gem', r.gemeenten)
    }
    const trips = allTrips.filter((t) => !t.virtual && norm(`${t.name ?? ''} ${t.subtype ?? ''}`).includes(n)).sort((a, b) => b.start - a.start)
    for (const t of trips.slice(0, 8)) out.push({ key: t.id, icon: MODES[t.mode].emoji, title: t.name || t.subtype, sub: `${date(t.start)} · ${km(t.distanceM / 1000)}${trips.length > 8 ? '' : ''}`, at: t.start })
    // Exacte en vroege treffers eerst
    return out.sort((a, b) => Number(!!b.range) - Number(!!a.range) || Number(norm(b.title).startsWith(n)) - Number(norm(a.title).startsWith(n))).slice(0, 12)
  }, [q, active, data, allTrips])

  return (
    <div className="search">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoek een plek, rit of datum" aria-label="Zoeken" />
      {active && (
        <ul className="search-results card">
          {hits.map((h) => (
            <li key={h.key}>
              <button onClick={() => { setQ(''); if (h.region) onOpenRegion(h.region); else if (h.range) onOpen(h.range); else onOpen({ ...dayRange(h.at), label: `${h.title} (${date(h.at)})` }) }}>
                <span className="search-icon">{h.icon}</span>
                <span><strong>{h.title}</strong><br /><span className="muted small">{h.sub}</span></span>
              </button>
            </li>
          ))}
          {!hits.length && <li className="muted small">{loading ? 'Zoeken…' : 'Niets gevonden. Zoek op een plaats, regio of land waar je was, de naam van een rit, of een datum zoals „juli 2025” of „12 juli”.'}</li>}
        </ul>
      )}
    </div>
  )
}

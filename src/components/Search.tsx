import { useMemo, useState } from 'react'
import type { Trip } from '../types'
import { useAchievementData } from '../achievements/useAchievementData'
import { MODES } from '../modes'
import { date, km } from '../lib/format'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const DAY = 86400000
const dayRange = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return { from: d.getTime(), to: d.getTime() + DAY - 1 } }

interface Hit { key: string; icon: string; title: string; sub: string; at: number; region?: string }

/** "Wanneer was ik in …?": zoek in je gebieden en ritten; een resultaat opent die dag op de kaart. */
export function Search({ allTrips, dataVersion, onOpen, onOpenRegion }: { allTrips: Trip[]; dataVersion: number; onOpen: (r: { from: number; to: number; label: string }) => void; onOpenRegion: (id: string) => void }) {
  const [q, setQ] = useState('')
  const active = q.trim().length >= 2
  const { data, loading } = useAchievementData(allTrips, dataVersion, active)
  const hits = useMemo<Hit[]>(() => {
    if (!active) return []
    const n = norm(q.trim())
    const out: Hit[] = []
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
    return out.sort((a, b) => Number(norm(b.title).startsWith(n)) - Number(norm(a.title).startsWith(n))).slice(0, 12)
  }, [q, active, data, allTrips])

  return (
    <div className="search">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 Wanneer was ik in…? (plaats, regio, land of rit)" aria-label="Zoeken" />
      {active && (
        <ul className="search-results card">
          {hits.map((h) => (
            <li key={h.key}>
              <button onClick={() => { setQ(''); if (h.region) onOpenRegion(h.region); else onOpen({ ...dayRange(h.at), label: `${h.title} (${date(h.at)})` }) }}>
                <span className="search-icon">{h.icon}</span>
                <span><strong>{h.title}</strong><br /><span className="muted small">{h.sub}</span></span>
              </button>
            </li>
          ))}
          {!hits.length && <li className="muted small">{loading ? 'Zoeken…' : 'Niets gevonden. Je zoekt in plaatsen, regio\'s en landen waar je was, en in namen van ritten.'}</li>}
        </ul>
      )}
    </div>
  )
}

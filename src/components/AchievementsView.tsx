import { useMemo, useState } from 'react'
import type { Trip } from '../types'
import { useAchievementData } from '../achievements/useAchievementData'
import { CATEGORIES, computeAchievements, type Achievement, type Category } from '../achievements/compute'
import type { SeenPoint } from '../achievements/points'
import { GROUP_NAMES, admin1Label, type Regions } from '../achievements/regions'
import { MODES } from '../modes'
import { date, fmt0, fmt1 } from '../lib/format'

const flag = (code: string) =>
  /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '🏳️'

function Progress({ value, max, label }: { value: number; max: number; label?: string }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0
  return (
    <div className="progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
      <div className="progress-fill" style={{ width: `${pct}%` }} />
    </div>
  )
}

function Badge({ a }: { a: Achievement }) {
  const { current, target, unit } = a.progress
  return (
    <div className={`badge ${a.achieved ? 'done' : 'locked'}`}>
      <div className="badge-icon" aria-hidden>{a.icon}</div>
      <div className="badge-body">
        <div className="badge-title">{a.title}{a.achieved && <span className="sr-only"> (behaald)</span>}</div>
        <div className="muted small">{a.description}</div>
        {a.achieved ? (
          <div className="badge-date small">✓ {a.achievedAt ? `Behaald op ${date(a.achievedAt)}` : 'Behaald'}</div>
        ) : (
          <>
            <Progress value={current} max={target} label={a.title} />
            <div className="muted small">{fmt0(current)} / {target < 100 ? fmt1(target) : fmt0(target)}{unit ? ` ${unit}` : ''}</div>
          </>
        )}
      </div>
    </div>
  )
}

function where(p: SeenPoint, r: Regions) {
  const g = r.gemeenten.lookupNear(p.lng, p.lat, 0.01)
  if (g) return `${g.properties.name}, Nederland`
  const c = r.countries.lookupNear(p.lng, p.lat)
  return c ? `${flag(c.properties.code)} ${c.properties.name}` : 'Op zee'
}

export default function AchievementsView({ allTrips, dataVersion }: { allTrips: Trip[]; dataVersion: number }) {
  const { data, error, loading } = useAchievementData(allTrips, dataVersion)
  const [category, setCategory] = useState<Category | 'all'>('all')

  const achievements = useMemo(
    () => computeAchievements({ trips: allTrips, regions: data?.regions, tiles: data?.tiles }),
    [allTrips, data],
  )

  if (error) return <p className="card status error">Kon de achievements niet berekenen: {error}</p>
  if (loading || !data) return <p className="card muted">Gebieden en tegels berekenen…</p>

  const { regions, extremes, tiles, regionsData } = data
  const done = achievements.filter((a) => a.achieved)
  const recent = [...done].filter((a) => a.achievedAt).sort((a, b) => b.achievedAt! - a.achievedAt!).slice(0, 4)
  const shown = achievements.filter((a) => category === 'all' || a.category === category)
    .sort((a, b) => Number(b.achieved) - Number(a.achieved) || b.progress.current / b.progress.target - a.progress.current / a.progress.target)

  const provRows = [...regions.gemeentenPerProv.entries()].map(([code, total]) => {
    const visited = [...regions.gemeenten.values()].filter((g) => g.prov === code).length
    return { code, name: regions.provNames.get(code) ?? code, visited, total }
  }).sort((a, b) => b.visited / b.total - a.visited / a.total || a.name.localeCompare(b.name))

  const countries = [...regions.countries.values()].sort((a, b) => a.first - b.first)
  const abroad = countries.filter((c) => regions.admin1Totals.has(c.code)).map((c) => {
    const visited = [...regions.admin1.values()].filter((r) => r.country === c.code).sort((a, b) => a.name.localeCompare(b.name))
    const t = regions.admin1Totals.get(c.code)!
    return { code: c.code, name: c.name, total: t.units, groupsTotal: t.groups, groups: new Set(visited.map((v) => v.group).filter(Boolean)), visited, label: admin1Label(c.code) }
  }).filter((c) => c.visited.length > 0)

  return (
    <>
      <section className="card hero">
        <div>
          <div className="muted small">Achievements</div>
          <div className="hero-value">{done.length} <span className="muted">van {achievements.length}</span></div>
          <Progress value={done.length} max={achievements.length} label="Achievements behaald" />
        </div>
        {recent.length > 0 && (
          <div className="recent">
            <div className="muted small">Laatst behaald</div>
            <div className="recent-list">
              {recent.map((a) => (
                <span key={a.id} className="recent-item" title={a.description}>
                  <span aria-hidden>{a.icon}</span> {a.title} <span className="muted small">{date(a.achievedAt!)}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="tiles">
        <div className="card tile">
          <div className="muted small">Provincies</div>
          <div className="tile-value">{regions.provincies.size} <span className="muted">/ 12</span></div>
          <Progress value={regions.provincies.size} max={12} label="Provincies" />
        </div>
        <div className="card tile">
          <div className="muted small">Gemeenten</div>
          <div className="tile-value">{regions.gemeenten.size} <span className="muted">/ 342</span></div>
          <Progress value={regions.gemeenten.size} max={342} label="Gemeenten" />
        </div>
        <div className="card tile">
          <div className="muted small">Landen</div>
          <div className="tile-value">{regions.countries.size}</div>
          <div className="muted small">{fmt1((regions.countries.size / 195) * 100)}% van de wereld</div>
        </div>
        <div className="card tile">
          <div className="muted small">Continenten</div>
          <div className="tile-value">{regions.continents.size} <span className="muted">/ 6</span></div>
          <div className="muted small">{[...regions.continents.keys()].join(', ')}</div>
        </div>
        <div className="card tile">
          <div className="muted small">Tegels op eigen kracht</div>
          <div className="tile-value">{fmt0(tiles.tiles.size)}</div>
          <div className="muted small">grootste vierkant {tiles.maxSquare.size}×{tiles.maxSquare.size}</div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Badges</h2>
          <div className="segmented" role="group" aria-label="Categorie">
            <button aria-pressed={category === 'all'} onClick={() => setCategory('all')}>Alle</button>
            {CATEGORIES.filter((c) => achievements.some((a) => a.category === c)).map((c) => (
              <button key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>
            ))}
          </div>
        </div>
        <div className="badge-grid">{shown.map((a) => <Badge key={a.id} a={a} />)}</div>
      </section>

      <div className="two-col">
        <section className="card">
          <div className="card-head"><h2>Gemeenten per provincie</h2></div>
          <table>
            <tbody>
              {provRows.map((p) => (
                <tr key={p.code}>
                  <td>{regions.provincies.has(p.code) ? '✓ ' : ''}{p.name}</td>
                  <td style={{ width: '45%' }}><Progress value={p.visited} max={p.total} label={p.name} /></td>
                  <td className="num">{p.visited}/{p.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <div className="card-head"><h2>Landen <span className="muted small">in volgorde van je eerste bezoek</span></h2></div>
          <table>
            <tbody>
              {countries.map((c) => (
                <tr key={c.code}>
                  <td>{flag(c.code)} {c.name}</td>
                  <td className="muted small">{c.continent}</td>
                  <td className="small">{[...c.modes].map((m) => MODES[m].emoji).join(' ')}</td>
                  <td className="num small">{date(c.first)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {abroad.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>Regio's in het buitenland <span className="muted small">klik op een land voor de lijst</span></h2></div>
          <div className="abroad">
            {abroad.map((c) => (
              <details key={c.code} className="abroad-row">
                <summary>
                  <span className="abroad-name">{flag(c.code)} {c.name}</span>
                  <span className="abroad-bar"><Progress value={c.visited.length} max={c.total} label={c.name} /></span>
                  <span className="num small">{c.visited.length} / {c.total} {c.label.unit}{c.groupsTotal ? ` · ${c.groups.size} / ${c.groupsTotal} ${c.label.group}` : ''}</span>
                </summary>
                <ul className="abroad-list">
                  {c.visited.map((r) => <li key={r.code}>{r.name} <span className="muted small">{r.group ? `${GROUP_NAMES[r.group] ?? r.group} · ` : ''}{date(r.first)}</span></li>)}
                </ul>
              </details>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head"><h2>Uiterste punten</h2></div>
        <div className="extremes">
          {([['⬆️ Noordelijkst', extremes.north], ['⬇️ Zuidelijkst', extremes.south], ['➡️ Oostelijkst', extremes.east], ['⬅️ Westelijkst', extremes.west]] as const).map(([label, p]) =>
            p && (
              <div key={label}>
                <div className="muted small">{label}</div>
                <strong>{where(p, regionsData)}</strong>
                <div className="muted small">{fmt1(Math.abs(p.lat))}° {p.lat >= 0 ? 'N' : 'Z'}, {fmt1(Math.abs(p.lng))}° {p.lng >= 0 ? 'O' : 'W'} · {date(p.t)}</div>
              </div>
            ))}
          {extremes.farthest && (
            <div>
              <div className="muted small">🏠 Verst van huis</div>
              <strong>{fmt0(extremes.farthest.km)} km</strong>
              <div className="muted small">{where(extremes.farthest, regionsData)} · {date(extremes.farthest.t)}</div>
            </div>
          )}
        </div>
      </section>
      <p className="muted small">
        Achievements tellen al je gegevens, los van de filters. Grenzen: CBS/PDOK (gemeentelijke indeling 2026, vereenvoudigd) en Natural Earth.
        Vlak bij een grens kan een plek soms aan de buurgemeente worden toegekend.
      </p>
    </>
  )
}

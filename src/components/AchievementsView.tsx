import { useEffect, useMemo, useState } from 'react'
import type { Trip } from '../types'
import { useAchievementData, useKnowledge, usePeaks, useRoadCoverage } from '../achievements/useAchievementData'
import { guessHome } from '../journeys'
import { CATEGORIES, computeAchievements, type Achievement, type Category } from '../achievements/compute'
import type { SeenPoint } from '../achievements/points'
import { GROUP_NAMES, admin1Label, type Regions } from '../achievements/regions'
import { MODES } from '../modes'
import { Medal } from './Medal'
import { TIER_LABEL, groupSeries, takeNewlyAchieved, tiers, type SeriesAchievement, type Tier } from '../achievements/tiers'
import { confetti } from '../lib/confetti'
import { howFor, type HowGo } from '../achievements/howto'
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

const TIER_DOT: Record<Tier, string> = { bronze: '#c8814a', silver: '#aab3be', gold: '#f2c230', platinum: '#7fc6da', diamond: '#b48cf2' }

/** Eén achievement met al zijn niveaus: de medaille toont het hoogst behaalde niveau. Tikken opent de uitleg. */
function SeriesBadge({ s, fresh, onOpen }: { s: SeriesAchievement; fresh: Set<string>; onOpen: () => void }) {
  const shownLevel = s.current ?? s.levels[0]
  const target = s.next
  const isNew = s.levels.some((l) => fresh.has(l.id))
  return (
    <button className={`badge ${s.current ? 'done' : 'locked'} tier-${s.current?.tier ?? 'none'} ${isNew ? 'new' : ''}`} onClick={onOpen} aria-label={`${s.name}: uitleg`}>
      <div className="badge-icon"><Medal icon={shownLevel.icon} tier={shownLevel.tier} locked={!s.current} /></div>
      <div className="badge-body">
        <div className="badge-title">{s.name} <span className="badge-info" aria-hidden>ⓘ</span></div>
        <div className="muted small">
          {s.current ? <>{!s.unique && <strong className={`tier-label tier-${s.current.tier}`}>{TIER_LABEL[s.current.tier]}</strong>}{!s.unique && ' · '}{s.unique ? s.current.description : s.current.title}</> : s.unique ? s.levels[0].description : 'Nog niet behaald'}
        </div>
        {!s.unique && (
          <span className="tier-pips" aria-hidden>
            {s.levels.map((l) => <span key={l.id} style={{ background: l.achieved ? TIER_DOT[l.tier] : undefined }} />)}
            <span className="muted small">{s.levels.filter((l) => l.achieved).length}/{s.levels.length}</span>
          </span>
        )}
        {target ? (
          <>
            {!s.unique && <div className="badge-next small"><strong>Volgende:</strong> {target.description}</div>}
            <Progress value={target.progress.current} max={target.progress.target} label={target.title} />
            <div className="muted small">{fmt0(target.progress.current)} / {target.progress.target < 100 ? fmt1(target.progress.target) : fmt0(target.progress.target)}{target.progress.unit ? ` ${target.progress.unit}` : ''}</div>
          </>
        ) : (
          <div className="badge-date small">✓ {s.unique ? '' : 'Alle niveaus · '}{s.current?.achievedAt ? date(s.current.achievedAt) : 'behaald'}</div>
        )}
      </div>
    </button>
  )
}

const amount = (v: number, unit?: string) => `${v < 100 && !Number.isInteger(v) ? fmt1(v) : fmt0(v)}${unit ? ` ${unit}` : ''}`

/** Uitleg bij een prestatie: wat je moet doen, wat meetelt, je voortgang, alle niveaus en een tip. */
function AchievementDetail({ s, onClose, onGo }: { s: SeriesAchievement; onClose: () => void; onGo?: (go: HowGo) => void }) {
  const how = howFor(s.key)
  const target = s.next
  const shownLevel = s.current ?? s.levels[0]
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-backdrop open" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet card ach-detail" role="dialog" aria-modal="true" aria-label={s.name}>
        <div className="sheet-head">
          <h2>{s.name}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Sluiten">✕</button>
        </div>
        <div className="ach-detail-top">
          <Medal icon={shownLevel.icon} tier={shownLevel.tier} locked={!s.current} size={72} />
          <div>
            <div className="muted small">{s.category}{s.current && !s.unique ? <> · nu <strong className={`tier-label tier-${s.current.tier}`}>{TIER_LABEL[s.current.tier]}</strong></> : ''}</div>
            <p className="ach-detail-wat">{how?.wat ?? s.levels[0].description}</p>
          </div>
        </div>
        {target ? (
          <section className="ach-detail-block">
            <h3>{s.unique ? 'Je voortgang' : `Voor ${TIER_LABEL[target.tier].toLowerCase()}`}</h3>
            <p>{target.description}</p>
            <Progress value={target.progress.current} max={target.progress.target} label={target.title} />
            <p className="muted small">{amount(target.progress.current, target.progress.unit)} van {amount(target.progress.target, target.progress.unit)}{target.progress.target > target.progress.current ? ` · nog ${amount(target.progress.target - target.progress.current, target.progress.unit)}` : ''}</p>
          </section>
        ) : (
          <section className="ach-detail-block"><p>✓ {s.unique ? 'Behaald' : 'Alle niveaus behaald'}{s.current?.achievedAt ? ` op ${date(s.current.achievedAt)}` : ''}.</p></section>
        )}
        {how && (
          <section className="ach-detail-block">
            <h3>Wat telt mee</h3>
            <p>{how.telt}</p>
            {how.tip && <p className="ach-detail-tip">💡 {how.tip}</p>}
            {how.go && onGo && <button className="btn-primary" onClick={() => { onClose(); onGo(how.go!) }}>{how.goLabel ?? 'Ga erheen'}</button>}
          </section>
        )}
        {!s.unique && (
          <section className="ach-detail-block">
            <h3>Alle niveaus</h3>
            <ol className="ach-levels">
              {s.levels.map((l) => (
                <li key={l.id} className={l.achieved ? 'done' : ''}>
                  <span className="dot" style={{ background: l.achieved ? TIER_DOT[l.tier] : 'var(--border)' }} />
                  <span><strong>{TIER_LABEL[l.tier]}</strong> · {l.description}</span>
                  <span className="muted small">{l.achieved ? `✓ ${l.achievedAt ? date(l.achievedAt) : 'behaald'}` : `${amount(l.progress.current, l.progress.unit)} / ${amount(l.progress.target, l.progress.unit)}`}</span>
                </li>
              ))}
            </ol>
          </section>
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

export default function AchievementsView({ allTrips, dataVersion, onGo }: { allTrips: Trip[]; dataVersion: number; onGo?: (go: HowGo) => void }) {
  const [detail, setDetail] = useState<string | null>(null)
  const { data, error, loading } = useAchievementData(allTrips, dataVersion)
  const [category, setCategory] = useState<Category | 'all'>('all')

  const home = useMemo(() => data ? data.extremes.home ?? guessHome(allTrips, data.points) : undefined, [data, allTrips])
  const know = useKnowledge(allTrips, dataVersion, home, !!data)
  const rc = useRoadCoverage(allTrips, dataVersion, !!data)
  const pk = usePeaks(allTrips, dataVersion, !!data)
  const achievements = useMemo(
    () => computeAchievements({
      trips: allTrips, regions: data?.regions, tiles: data?.tiles,
      knowledge: know.data && { scores: know.data.regions, streets: know.data.streets.map((s) => (s.totalM ? s.seenM / s.totalM : 0)) },
      summits: pk.data?.summits,
      roads: rc.data && {
        aShare: rc.data.totals.A.seenM / Math.max(1, rc.data.totals.A.totalM), nShare: rc.data.totals.N.seenM / Math.max(1, rc.data.totals.N.totalM),
        aComplete: rc.data.totals.A.complete, nComplete: rc.data.totals.N.complete,
      },
    }),
    [allTrips, data, know.data, rc.data, pk.data],
  )

  const tierOf = useMemo(() => tiers(achievements), [achievements])
  const series = useMemo(() => groupSeries(achievements), [achievements])
  // Nieuwe badges sinds je vorige bezoek: confetti en een melding
  const [fresh, setFresh] = useState<Achievement[]>([])
  useEffect(() => {
    if (!data) return
    const n = takeNewlyAchieved(achievements)
    if (!n.length) return
    // Heel even wachten, zodat de pagina eerst staat en de confetti erover valt
    const show = setTimeout(() => { setFresh(n); confetti(n.length > 3 ? 220 : 140) }, 250)
    const hide = setTimeout(() => setFresh([]), 9000)
    return () => { clearTimeout(show); clearTimeout(hide) }
  }, [achievements, data])
  const freshIds = useMemo(() => new Set(fresh.map((a) => a.id)), [fresh])

  if (error) return <p className="card status error">Kon de achievements niet berekenen: {error}</p>
  if (loading || !data) return <p className="card muted">Gebieden en tegels berekenen…</p>

  const { regions, extremes, tiles, regionsData } = data
  const done = achievements.filter((a) => a.achieved)
  const recent = [...done].filter((a) => a.achievedAt).sort((a, b) => b.achievedAt! - a.achievedAt!).slice(0, 4)
  const almost = achievements.filter((a) => !a.achieved && a.progress.target > 0 && a.progress.current / a.progress.target >= 0.75)
    .sort((a, b) => b.progress.current / b.progress.target - a.progress.current / a.progress.target).slice(0, 4)
  const rank = (x: SeriesAchievement) => (x.current ? x.levels.indexOf(x.current) + 1 : 0)
  const frac = (x: SeriesAchievement) => (x.next ? x.next.progress.current / x.next.progress.target : 1)
  const shown = series.filter((x) => category === 'all' || x.category === category)
    .sort((a, b) => Number(!!b.current) - Number(!!a.current) || Number(!b.next) - Number(!a.next) || rank(b) - rank(a) || frac(b) - frac(a))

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
      {fresh.length > 0 && (
        <div className="unlock-toast" role="status">
          <div className="unlock-medals">
            {fresh.slice(0, 3).map((a) => <Medal key={a.id} icon={a.icon} tier={tierOf.get(a.id) ?? 'silver'} size={48} />)}
          </div>
          <div>
            <strong>{fresh.length === 1 ? 'Nieuwe badge!' : `${fresh.length} nieuwe badges!`}</strong>
            <div className="small">{fresh.slice(0, 3).map((a) => a.title).join(' · ')}{fresh.length > 3 ? ` en nog ${fresh.length - 3}` : ''}</div>
          </div>
          <button className="link small" onClick={() => setFresh([])} aria-label="Sluiten">✕</button>
        </div>
      )}
      <section className="card hero">
        <div>
          <div className="muted small">Medailles behaald</div>
          <div className="hero-value">{done.length} <span className="muted">van {achievements.length}</span></div>
          <Progress value={done.length} max={achievements.length} label="Medailles behaald" />
          <div className="muted small">Verdeeld over {series.length} reeksen: in {series.filter((x) => x.current).length} heb je er minstens één, {series.filter((x) => !x.next).length} heb je helemaal af.</div>
        </div>
        {almost.length > 0 && (
          <div className="recent">
            <div className="muted small">Bijna binnen</div>
            <div className="recent-list">
              {almost.map((a) => (
                <span key={a.id} className="recent-item" title={a.description}>
                  <Medal icon={a.icon} tier={tierOf.get(a.id) ?? 'bronze'} size={22} /> {a.title} <span className="muted small">nog {fmt0(a.progress.target - a.progress.current)}{a.progress.unit ? ` ${a.progress.unit}` : ''}</span>
                </span>
              ))}
            </div>
          </div>
        )}
        {recent.length > 0 && (
          <div className="recent">
            <div className="muted small">Laatst behaald</div>
            <div className="recent-list">
              {recent.map((a) => (
                <span key={a.id} className="recent-item" title={a.description}>
                  <Medal icon={a.icon} tier={tierOf.get(a.id) ?? 'silver'} size={22} /> {a.title} <span className="muted small">{date(a.achievedAt!)}</span>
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
        <div className="badge-grid">{shown.map((x) => <SeriesBadge key={x.key} s={x} fresh={freshIds} onOpen={() => setDetail(x.key)} />)}</div>
        {detail && shown.find((x) => x.key === detail) && <AchievementDetail s={shown.find((x) => x.key === detail)!} onClose={() => setDetail(null)} onGo={onGo} />}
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

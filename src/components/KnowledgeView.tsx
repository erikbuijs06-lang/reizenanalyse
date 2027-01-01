import { useMemo, useState } from 'react'
import type { EChartsOption } from 'echarts'
import type { Trip } from '../types'
import { db } from '../db'
import { useAchievementData, useKnowledge, useRoadCoverage } from '../achievements/useAchievementData'
import { date } from '../lib/format'
import { guessHome } from '../journeys'
import { KIND_LABEL, LEVELS, SCORE_MAX, levelOf, type KnowledgeRegion, type RegionKind } from '../knowledge/score'
import { AXES, AXIS_LABEL, type Profile } from '../knowledge/profile'
import { STREETS_CONSENT_KEY, fetchStreets } from '../knowledge/streets'
import type { KnowledgeData } from '../knowledge/computeKnowledge'
import { decodeCompare, encodeCompare, type CompareCode } from '../knowledge/compare'
import { EChart } from './EChart'
import { PeaksCard } from './PeaksCard'
import { WishlistCard } from './WishlistCard'
import { fmt0, fmt1 } from '../lib/format'

const flag = (code: string) =>
  /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '🏳️'

const LEVEL_COLOR = ['#9ca3af', '#f59e0b', '#ef4444', '#c026d3', '#7c3aed', '#4c1d95']
const levelColor = (score: number) => LEVEL_COLOR[LEVELS.indexOf(levelOf(score))]

function ProfileCard({ p, dark }: { p: Profile; dark: boolean }) {
  const max = Math.max(...AXES.map((a) => p.share[a]), 0.01)
  const option = useMemo<EChartsOption>(() => ({
    radar: {
      indicator: AXES.map((a) => ({ name: AXIS_LABEL[a], max: max * 1.05 })),
      radius: '62%', splitNumber: 4,
      axisName: { color: dark ? '#d1d5db' : '#374151', fontSize: 12 },
      splitLine: { lineStyle: { color: dark ? '#374151' : '#e5e7eb' } }, splitArea: { show: false },
      axisLine: { lineStyle: { color: dark ? '#374151' : '#e5e7eb' } },
    },
    series: [{ type: 'radar', data: [{ value: AXES.map((a) => p.share[a]), areaStyle: { color: 'rgba(124,58,237,.28)' }, lineStyle: { color: '#7c3aed', width: 2 }, itemStyle: { color: '#7c3aed' } }] }],
    tooltip: { show: false },
  }), [p, max, dark])
  const pos = (p.cultureNature + 100) / 2
  return (
    <section className="card profile-card">
      <div className="profile-head">
        <div className="profile-emoji">{p.persona.emoji}</div>
        <div>
          <div className="muted small">Jouw reizigersprofiel</div>
          <h2 className="profile-title">{p.persona.title}</h2>
          <p className="small">{p.persona.text}</p>
        </div>
      </div>
      <div className="profile-body">
        <EChart option={option} height={280} label="Reizigersprofiel" />
        <div className="profile-side">
          <div className="cn-meter">
            <div className="cn-labels small"><span>🏛️ Cultuur</span><span>Natuur 🌿</span></div>
            <div className="cn-track"><span className="cn-dot" style={{ left: `${pos}%` }} /></div>
            <div className="muted small">{p.cultureNature === 0 ? 'Precies in balans' : p.cultureNature < 0 ? `${Math.abs(p.cultureNature)}% meer cultuur dan natuur` : `${p.cultureNature}% meer natuur dan cultuur`}</div>
          </div>
          <div className="axis-list small">
            {AXES.map((a) => <div key={a}><span>{AXIS_LABEL[a]}</span><strong>{fmt0(p.share[a] * 100)}%</strong></div>)}
          </div>
          <p className="muted small">Op basis van waar je je tijd doorbrengt. Erdoorheen rijden of vliegen telt nauwelijks mee. Plaatsen: GeoNames (CC BY 4.0), kust en meren: Natural Earth.</p>
        </div>
      </div>
    </section>
  )
}

const duration = (h: number) => {
  if (h < 48) return `${fmt1(h)} uur`
  return `${h < 240 ? fmt1(h / 24) : fmt0(h / 24)} etmalen`
}

/** De score van een gebied stap voor stap, met de eigen getallen ingevuld. */
function ScoreFormula({ r }: { r: KnowledgeRegion }) {
  const c = r.calc
  const rows = [
    { key: 'spread', label: '🗺️ Verkend', how: `√(${fmt1(c.tiles)} ÷ ${fmt0(c.tilesTotal)} vakjes)`, note: 'Vakjes waar je was, gedeeld door alle vakjes. Lopend telt een vakje voor 1, fietsend 0,8, met de auto 0,35, met de trein 0,15.' },
    { key: 'days', label: '📅 Dagen', how: `ln(1 + 20 × ${fmt0(c.days)} ÷ ${fmt0(c.daysFull)} dagen) ÷ ln(21)`, note: `Alle punten na ${fmt0(c.daysFull)} dagen, bij elkaar opgeteld over al je bezoeken. Het gaat om de dagen dat je er echt was: je verbleef er, liep, fietste, maakte een foto, of een rit begon of eindigde er. Dagen dat je er alleen doorheen kwam staan hierboven wel in het aantal dagen, maar tellen in de score alleen mee via de vakjes en de tijd.` },
    { key: 'time', label: '⏱️ Tijd', how: `1 − e^(−${fmt0(c.hours)} ÷ ${fmt0(c.hoursScale)} uur)`, note: 'Uren die je er was, met dezelfde weging: een uur verblijf of lopen telt voor 1, een uur auto voor 0,35. Tijd die in twee bronnen staat telt één keer. Dit kan daardoor afwijken van de totale tijd hierboven.' },
    { key: 'variety', label: '🍂 Veelzijdig', how: `${c.seasons} van 4 seizoenen × 70%${c.human ? ' + 30%' : ''}`, note: 'De 30% krijg je als je er ook liep, hardliep of fietste.' },
  ] as const
  return (
    <details className="know-formula" onClick={(e) => e.stopPropagation()}>
      <summary>🧮 Zo is {r.score} berekend</summary>
      <ul>
        {rows.map((x) => (
          <li key={x.key}>
            <strong>{x.label}</strong>
            <span className="know-formula-pts">{fmt1(r.parts[x.key] * SCORE_MAX[x.key])} van {SCORE_MAX[x.key]}</span>
            <code>{x.how} = {fmt0(r.parts[x.key] * 100)}%</code>
            <span className="muted">{x.note}</span>
          </li>
        ))}
        <li className="know-formula-sum"><strong>Samen, afgerond</strong><span className="know-formula-pts">{r.score} van 100</span></li>
      </ul>
      <p className="muted">Bij dagen en tijd levert het begin het meeste op en daarna steeds iets minder. Hoe groter het gebied, hoe meer dagen en uren je nodig hebt.</p>
      <p className="muted">Geschatte tijd: soms is er een tijd niets vastgelegd, bijvoorbeeld in je hotel. Was je vlak ervoor en erna in hetzelfde gebied, dan telt de tijd ertussen mee. Dat geldt tot 4 dagen, of tot 21 dagen als je er met een vlucht aankwam of wegging.</p>
    </details>
  )
}

function RegionRow({ r, rank, onOpen }: { r: KnowledgeRegion; rank: number; onOpen: (id: string, score: number) => void }) {
  const [open, setOpen] = useState(false)
  const lv = levelOf(r.score)
  const next = LEVELS[LEVELS.indexOf(lv) + 1]
  return (
    <li className={`know-row ${open ? 'open' : ''}`} onClick={() => setOpen(!open)}>
      <span className="know-rank muted">{rank}</span>
      <span className="know-name">
        <strong>{r.kind === 'land' ? `${flag(r.code)} ` : ''}{r.name}</strong>
        <span className="know-level small" style={{ color: levelColor(r.score) }}>{lv.emoji} {lv.title}</span>
      </span>
      <span className="know-bar" aria-hidden>
        <span style={{ width: `${r.score}%`, background: levelColor(r.score) }} />
      </span>
      <span className="know-score" style={{ color: levelColor(r.score) }}>{r.score}</span>
      {open && (
        <div className="know-detail small">
          <div className="know-parts">
            <span>🗺️ {fmt0(r.parts.spread * 100)}% verkend <span className="muted">({fmt0(r.tilesSeen)} van {fmt0(r.tilesTotal)} vakjes)</span></span>
            <span>📅 {fmt0(r.days)} {r.days === 1 ? 'dag' : 'dagen'} geweest{r.daysThrough > 0 && <span className="muted"> (waarvan {fmt0(r.daysThrough)} alleen erdoorheen)</span>}</span>
            <span>⏱️ {duration(r.hours)} in totaal{r.hoursGuessed >= 1 && <span className="muted"> (waarvan {duration(r.hoursGuessed)} geschat)</span>}</span>
            <span>🍂 veelzijdigheid {fmt0(r.parts.variety * 100)}%</span>
          </div>
          <ScoreFormula r={r} />
          <button className="link small region-open" onClick={(e) => { e.stopPropagation(); onOpen(r.id, r.score) }}>📍 Gebiedspagina openen →</button>
          <div>💡 {r.tip}{next ? ` Nog ${next.min - r.score} punten tot ${next.emoji} ${next.title}.` : ''}</div>
        </div>
      )}
    </li>
  )
}

function StreetsCard({ k, gemeenten, onChanged, onShow }: {
  k: KnowledgeData; gemeenten: KnowledgeRegion[]; onChanged: () => void; onShow: (code: string) => void
}) {
  const [consent, setConsent] = useState(() => localStorage.getItem(STREETS_CONSENT_KEY) === '1')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const done = new Set(k.streets.map((s) => s.code))
  const options = gemeenten.filter((g) => !done.has(g.code))
  const fetchOne = async () => {
    const g = gemeenten.find((x) => x.code === (code || options[0]?.code))
    if (!g) return
    setBusy(g.name); setError(null)
    try {
      const { loadRegions } = await import('../achievements/regions')
      const regions = await loadRegions()
      const f = regions.gemeenten.features.find((x) => x.properties.code === g.code)
      if (!f) throw new Error('Grens van deze gemeente niet gevonden')
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (const poly of f.geometry.coordinates) for (const [x, y] of poly[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
      const ways = await fetchStreets(g.code, [x0, y0, x1, y1], f.geometry.coordinates, (n) => setBusy(`${g.name}: ${n} wegvakken`))
      if (!ways.length) throw new Error('Geen straten gevonden')
      await db.streets.put({ code: g.code, name: g.name, fetchedAt: Date.now(), ways })
      setCode('')
      onChanged()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(null) }
  }
  return (
    <section className="card">
      <div className="card-head"><h2>Straten ontdekken</h2><span className="muted small">Hoeveel van de straten in een gemeente heb je al gezien?</span></div>
      {k.streets.length > 0 && (
        <ul className="streets-list">
          {k.streets.map((s) => {
            const pct = s.totalM ? (s.seenM / s.totalM) * 100 : 0
            return (
              <li key={s.code}>
                <div className="streets-head"><strong>{s.name}</strong><span className="streets-pct">{fmt1(pct)}%</span></div>
                <div className="progress"><div className="progress-fill" style={{ width: `${pct}%` }} /></div>
                <div className="muted small">{fmt0(s.seenM / 1000)} van {fmt0(s.totalM / 1000)} km straat gezien ·{' '}
                  <button className="link small" onClick={() => onShow(s.code)}>🗺️ Toon op kaart</button>{' · '}
                  <button className="link small" onClick={async () => { await db.streets.delete(s.code); onChanged() }}>Verwijderen</button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {options.length > 0 && (
        <div className="streets-add">
          <select value={code} onChange={(e) => setCode(e.target.value)} aria-label="Gemeente">
            {options.map((g) => <option key={g.code} value={g.code}>{g.name} ({levelOf(g.score).title.toLowerCase()})</option>)}
          </select>
          <button disabled={!consent || !!busy} onClick={fetchOne}>{busy ? `Ophalen… ${busy}` : 'Straten ophalen'}</button>
        </div>
      )}
      {error && <p className="status error">{error}</p>}
      <p className="muted small">
        🔒 De app vraagt de straten van die ene gemeente op bij PDOK (het Nationaal Wegenbestand van de overheid), en als
        dat niet lukt bij OpenStreetMap. Daarbij gaat alleen de gemeente mee, niet je routes; het uitrekenen gebeurt in je
        eigen browser. Grote steden kunnen een minuut duren.
      </p>
      <label className="small"><input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); localStorage.setItem(STREETS_CONSENT_KEY, e.target.checked ? '1' : '0') }} /> Ik vind het goed dat de app straten opvraagt bij PDOK of OpenStreetMap</label>
    </section>
  )
}

/** Wegnummer als bordje: rood voor snelwegen, geel voor N-wegen (zoals langs de weg) */
export function RoadShield({ n }: { n: string }) {
  return <span className={`road-shield ${n[0] === 'A' ? 'a' : 'n'}`}>{n}</span>
}

function MotorwaysCard({ allTrips, dataVersion, onShow }: { allTrips: Trip[]; dataVersion: number; onShow: () => void }) {
  const { data, loading, error } = useRoadCoverage(allTrips, dataVersion)
  const [kind, setKind] = useState<'A' | 'N'>('A')
  const [sort, setSort] = useState<'pct' | 'nr'>('pct')
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  if (error) return <section className="card"><h2>Snelwegen en N-wegen</h2><p className="status error">{error}</p></section>
  if (loading || !data) return <section className="card"><h2>Snelwegen en N-wegen</h2><p className="muted small"><span className="spinner" aria-hidden />Uitrekenen welke wegen je reed…</p></section>
  const pct = (r: { seenM: number; totalM: number }) => (r.totalM ? (r.seenM / r.totalM) * 100 : 0)
  const list = data.roads.filter((r) => r.kind === kind && (!q || r.n.toLowerCase().includes(q.toLowerCase().replace(/\s/g, ''))))
    .sort((a, b) => sort === 'nr' ? parseInt(a.n.slice(1)) - parseInt(b.n.slice(1)) : pct(b) - pct(a) || parseInt(a.n.slice(1)) - parseInt(b.n.slice(1)))
  const driven = list.filter((r) => r.seenM > 0).length
  return (
    <section className="card">
      <div className="card-head"><h2>Snelwegen en N-wegen</h2><button className="link small" onClick={onShow}>🗺️ Toon op kaart</button></div>
      <div className="road-totals">
        {(['A', 'N'] as const).map((k) => {
          const t = data.totals[k]
          return (
            <button key={k} className={`road-total ${k === kind ? 'active' : ''}`} onClick={() => { setKind(k); setAll(false) }}>
              <span className="muted small">{k === 'A' ? 'Snelwegen (A)' : 'N-wegen'}</span>
              <span className="road-total-pct">{fmt1(pct(t))}%</span>
              <span className="progress"><span className={`progress-fill ${k === 'A' ? 'fill-a' : 'fill-n'}`} style={{ width: `${pct(t)}%` }} /></span>
              <span className="muted small">{fmt0(t.seenM / 1000)} van {fmt0(t.totalM / 1000)} km · {t.complete} van {t.roads} wegen helemaal</span>
            </button>
          )
        })}
      </div>
      <div className="road-tools">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'A' ? 'Zoek, bijv. A12' : 'Zoek, bijv. N201'} aria-label="Zoek een weg" />
        <div className="segmented" role="group" aria-label="Sorteren">
          <button aria-pressed={sort === 'pct'} onClick={() => setSort('pct')}>Meest gereden</button>
          <button aria-pressed={sort === 'nr'} onClick={() => setSort('nr')}>Op nummer</button>
        </div>
      </div>
      <p className="muted small">{driven} van de {list.length} {kind === 'A' ? 'snelwegen' : 'N-wegen'} heb je (deels) gereden. Een stuk telt als je er met de auto of bus langs kwam.</p>
      <ul className="road-list">
        {(all || q ? list : list.filter((r) => r.seenM > 0).slice(0, 15)).map((r) => (
          <li key={r.n} className={pct(r) >= 90 ? 'done' : r.seenM ? '' : 'none'}>
            <RoadShield n={r.n} />
            <span className="road-bar"><span className={r.kind === 'A' ? 'fill-a' : 'fill-n'} style={{ width: `${pct(r)}%` }} /></span>
            <span className="road-pct">{pct(r) >= 90 ? '✓ ' : ''}{fmt0(pct(r))}%</span>
            <span className="muted small road-km">{fmt0(r.seenM / 1000)}/{fmt0(r.totalM / 1000)} km{r.first ? ` · sinds ${date(r.first)}` : ''}</span>
          </li>
        ))}
      </ul>
      {!q && list.length > Math.min(15, driven) && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Alleen gereden wegen' : `Ook de ${list.length - Math.min(15, driven)} andere tonen`}</button>}
    </section>
  )
}

const NAME_KEY = 'mijn-reizen:naam'

function CompareCard({ k }: { k: KnowledgeData }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '')
  const [input, setInput] = useState('')
  const [copied, setCopied] = useState(false)
  const code = useMemo(() => encodeCompare(k, name), [k, name])
  let other: CompareCode | null = null, err = ''
  if (input.trim()) { try { other = decodeCompare(input.trim()) } catch (e) { err = e instanceof Error ? e.message : String(e) } }
  const mine = new Map(k.regions.map((r) => [r.id, r]))
  const rows = other ? Object.entries(other.r)
    .map(([id, s]) => ({ id, name: other!.n2[id] ?? id, me: mine.get(id)?.score ?? 0, them: s }))
    .concat(k.regions.filter((r) => !(r.id in other!.r) && (r.kind === 'land' || r.kind === 'regio')).map((r) => ({ id: r.id, name: r.name, me: r.score, them: 0 })))
    .filter((x) => x.id.startsWith('land:') || x.id.startsWith('regio:'))
    .sort((a, b) => Math.max(b.me, b.them) - Math.max(a.me, a.them)).slice(0, 25) : []
  const wins = rows.filter((r) => r.me > r.them).length
  return (
    <section className="card">
      <div className="card-head"><h2>Vergelijk met een vriend</h2><span className="muted small">Wie kent Duitsland beter?</span></div>
      <div className="compare-grid">
        <div>
          <label className="small">Je naam (staat in je code)
            <input value={name} onChange={(e) => { setName(e.target.value); localStorage.setItem(NAME_KEY, e.target.value) }} placeholder="Bijv. Erik" />
          </label>
          <button onClick={async () => { await navigator.clipboard?.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? '✓ Gekopieerd' : '📋 Mijn vergelijkcode kopiëren'}</button>
          <p className="muted small">Stuur je code naar een vriend die ook Mijn Reizen gebruikt. De code bevat alleen je scores per land en regio en je profiel: geen plekken, routes of datums.</p>
        </div>
        <div>
          <label className="small">Code van je vriend
            <textarea rows={3} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Plak hier de code (begint met MR1.)" />
          </label>
          {err && <p className="status error">{err}</p>}
        </div>
      </div>
      {other && (
        <>
          <p><strong>Jij</strong> {k.profile.persona.emoji} {k.profile.persona.title} · <strong>{other.name || 'Je vriend'}</strong> {other.p.e} {other.p.t}
            <br /><span className="muted small">Jij kent {wins} van deze {rows.length} gebieden beter.</span></p>
          <table className="compare-table small">
            <thead><tr><th>Gebied</th><th>Jij</th><th /><th>{other.name || 'Vriend'}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.id.startsWith('land:') ? flag(r.id.slice(5)) + ' ' : ''}{r.name}</td>
                  <td className="num" style={{ color: r.me >= r.them ? levelColor(r.me) : undefined, fontWeight: r.me >= r.them ? 700 : 400 }}>{r.me}</td>
                  <td className="vs"><span className="vs-bar"><span className="me" style={{ width: `${r.me / 2}%` }} /><span className="them" style={{ width: `${r.them / 2}%` }} /></span></td>
                  <td className="num" style={{ color: r.them > r.me ? levelColor(r.them) : undefined, fontWeight: r.them > r.me ? 700 : 400 }}>{r.them}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}

/** Tab "Kennis": hoe goed ken je je gebieden, wat voor reiziger ben je, en straten ontdekken. */
export default function KnowledgeView({ allTrips, dataVersion, dark, onShowStreets, onShowKnowledgeMap, onShowMotorways, onShowPeaks, onShowWishes, onOpenRegion }: {
  allTrips: Trip[]; dataVersion: number; dark: boolean; onShowStreets: (code: string) => void; onShowKnowledgeMap: () => void; onShowMotorways: () => void; onShowPeaks: () => void; onShowWishes: () => void; onOpenRegion: (id: string, score: number) => void
}) {
  const ach = useAchievementData(allTrips, dataVersion)
  const home = useMemo(() => ach.data ? ach.data.extremes.home ?? guessHome(allTrips, ach.data.points) : undefined, [ach.data, allTrips])
  const [refresh, setRefresh] = useState(0)
  const { data, loading, error } = useKnowledge(allTrips, dataVersion, home, !!ach.data, refresh)
  const [kind, setKind] = useState<RegionKind>('land')
  const [all, setAll] = useState(false)

  if (error || ach.error) return <p className="card status error">Kon de gebiedskennis niet berekenen: {error ?? ach.error}</p>
  if (loading || !data) return <p className="card muted"><span className="spinner" aria-hidden />Gebiedskennis berekenen… (de eerste keer duurt dit even)</p>

  const list = data.regions.filter((r) => r.kind === kind)
  const kinds = (Object.keys(KIND_LABEL) as RegionKind[]).filter((x) => data.regions.some((r) => r.kind === x))
  const best = data.regions.filter((r) => r.kind === 'land' && r.code !== 'NL')[0]
  return (
    <>
      <ProfileCard p={data.profile} dark={dark} />
      <section className="card">
        <div className="card-head">
          <h2>Hoe goed ken je…</h2>
          <div className="segmented" role="group" aria-label="Soort gebied">
            {kinds.map((x) => <button key={x} aria-pressed={kind === x} onClick={() => { setKind(x); setAll(false) }}>{KIND_LABEL[x]}</button>)}
          </div>
        </div>
        <p className="muted small">
          Een score van 0 tot 100: hoeveel van het gebied je zag, hoe lang en hoe vaak je er was, en hoe (lopen en fietsen tellen zwaarder dan erdoorheen rijden).
          {best ? ` Buiten Nederland ken je ${flag(best.code)} ${best.name} het best.` : ''} Tik op een gebied voor details en een tip.
        </p>
        <div className="level-legend small">{LEVELS.map((l, i) => <span key={l.title} style={{ color: LEVEL_COLOR[i] }}>{l.emoji} {l.title} <span className="muted">{l.min}+</span></span>)}</div>
        <ol className="know-list">{(all ? list : list.slice(0, 12)).map((r, i) => <RegionRow key={r.id} r={r} rank={i + 1} onOpen={onOpenRegion} />)}</ol>
        <div className="import-actions">
          {list.length > 12 && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Minder tonen' : `Alle ${list.length} tonen`}</button>}
          <button className="link small" onClick={onShowKnowledgeMap}>🗺️ Bekijk als kaart</button>
        </div>
      </section>
      <WishlistCard allTrips={allTrips} dataVersion={dataVersion} onShow={onShowWishes} />
      <PeaksCard allTrips={allTrips} dataVersion={dataVersion} onShow={onShowPeaks} />
      <MotorwaysCard allTrips={allTrips} dataVersion={dataVersion} onShow={onShowMotorways} />
      <StreetsCard k={data} gemeenten={data.regions.filter((r) => r.kind === 'gem')} onChanged={() => setRefresh((n) => n + 1)} onShow={onShowStreets} />
      <CompareCard k={data} />
    </>
  )
}

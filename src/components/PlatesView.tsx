import { useEffect, useMemo, useRef, useState } from 'react'
import { db } from '../db'
import { COUNTRIES, country, flagOf, lookupRegion, PLATE_DATA_CREDIT, type PlateCountry } from '../plates/data'
import { codeFromLink, compare, friendId, giftCode, giftToAdd, readGiftCode, type GiftData, inRound, makeSighting, readShareCode, roundActive, scoreboard, shareCode, shareLink, summarize, type PlateFriend, type PlateRound, type PlateSighting, type ShareData } from '../plates/store'
import { fmt0 } from '../lib/format'
import { PlatesMap } from './PlatesMap'

const DEFAULT_FAVS = ['D', 'B', 'F', 'UK', 'L', 'PL', 'CH', 'A', 'DK', 'CZ', 'I', 'E', 'NL', 'RO', 'BG', 'LT']
const SELECTED = 'mijn-reizen:nummerbord-land'
const NAME = 'mijn-reizen:nummerbord-naam'
const POS = 'mijn-reizen:nummerbord-plek'

type Tab = 'invoer' | 'verzameling' | 'kaart' | 'vergelijken'
const time = (t: number) => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
const day = (t: number) => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
/** Periode van een ronde, kort: '1–14 aug 2027' of 'vanaf 1 aug' */
const period = (r: Pick<PlateRound, 'from' | 'to'>) => {
  const f = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleDateString('nl-NL', o)
  return r.to === undefined ? `vanaf ${f(r.from, { day: 'numeric', month: 'short' })}` : `${f(r.from, { day: 'numeric', month: 'short' })} – ${f(r.to, { day: 'numeric', month: 'short', year: 'numeric' })}`
}
const toDay = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const dayStart = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime() }
const dayEnd = (s: string) => dayStart(s) + 86400000 - 1
const regionName = (c: PlateCountry | undefined, code?: string) => (code && c?.regions?.find((r) => r.code === code)?.name) || ''

/**
 * Nummerborden bijhouden: snel invoeren onderweg (land met één tik, regiocode typen en Enter), je verzameling per
 * land en regio, en vergelijken met vrienden via een code.
 */
export default function PlatesView({ onClose, incoming }: { onClose: () => void; incoming?: string }) {
  const isGift = !!incoming?.startsWith('NBG1.')
  const [tab, setTab] = useState<Tab>(incoming && !isGift ? 'vergelijken' : 'invoer')
  const [list, setList] = useState<PlateSighting[]>([])
  useEffect(() => { db.plates.orderBy('at').toArray().then(setList) }, [])
  const summary = useMemo(() => summarize(list), [list])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const add = async (s: PlateSighting) => { await db.plates.put(s); setList((l) => [...l, s]) }
  const remove = async (id: string) => { await db.plates.delete(id); setList((l) => l.filter((x) => x.id !== id)) }

  // Vakantierondes: een periode die apart telt (eventueel met spelers op één telefoon)
  const [rounds, setRounds] = useState<PlateRound[]>([])
  useEffect(() => { db.plateRounds.orderBy('from').reverse().toArray().then(setRounds).catch(() => {}) }, [])
  const [now] = useState(() => Date.now())
  const active = rounds.find((r) => roundActive(r, now))
  const [scopeSel, setScopeSel] = useState<string | null>(null)
  const scopeId = scopeSel ?? active?.id ?? 'all'
  const scopeRound = rounds.find((r) => r.id === scopeId)
  const scopedList = useMemo(() => (scopeRound ? list.filter((x) => inRound(x, scopeRound)) : list), [list, scopeRound])
  const scopedSummary = useMemo(() => summarize(scopedList), [scopedList])
  // Standen van vrienden en familie (uit een gedeelde link)
  const [friends, setFriends] = useState<PlateFriend[]>([])
  const [received, setReceived] = useState<{ id?: string; name?: string; error?: boolean } | null>(null)
  // Nummerborden die iemand je doorgaf (meegereden): eerst laten zien, pas toevoegen als je dat wilt
  const [gift, setGift] = useState<GiftData | 'error' | { added: number; had: number; name: string } | null>(null)
  const acceptGift = async (g: GiftData) => {
    const add = giftToAdd(g, list)
    await db.plates.bulkPut(add)
    setList((l) => [...l, ...add].sort((a, b) => a.at - b.at))
    setGift({ added: add.length, had: g.sightings.length - add.length, name: g.name })
  }
  const saveFriend = async (d: ShareData, code: string) => {
    const f: PlateFriend = { id: friendId(d), name: d.name, code, ...(d.round ? { round: d.round } : {}), ...(d.updatedAt ? { updatedAt: d.updatedAt } : {}), receivedAt: Date.now() }
    await db.plateFriends.put(f)
    setFriends((all) => [f, ...all.filter((x) => x.id !== f.id)])
    return f.id
  }
  const removeFriend = async (id: string) => { await db.plateFriends.delete(id); setFriends((all) => all.filter((x) => x.id !== id)) }
  useEffect(() => {
    let ok = true
    db.plateFriends.orderBy('receivedAt').reverse().toArray().then(async (all) => {
      if (!ok) return
      setFriends(all)
      // Geopend via een gedeelde link: die stand meteen bewaren (een nieuwere link van dezelfde persoon vervangt de oude)
      if (incoming?.startsWith('NBG1.')) { setGift(readGiftCode(incoming) ?? 'error'); return }
      if (incoming) {
        const d = readShareCode(incoming)
        if (!d) { setReceived({ error: true }); return }
        const id = await saveFriend(d, incoming)
        if (ok) { setReceived({ id, name: d.name }); setTab('vergelijken') }
      }
    }).catch(() => {})
    return () => { ok = false }
  }, [incoming]) // eslint-disable-line react-hooks/exhaustive-deps
  const saveRound = async (r: PlateRound) => { await db.plateRounds.put(r); setRounds((all) => [r, ...all.filter((x) => x.id !== r.id)].sort((a, b) => b.from - a.from)) }
  const deleteRound = async (id: string) => { await db.plateRounds.delete(id); setRounds((all) => all.filter((x) => x.id !== id)); setScopeSel('all') }
  const shown = tab === 'invoer' ? (active ? summarize(list.filter((x) => inRound(x, active))) : summary) : scopedSummary
  const regionsSeen = [...shown.values()].reduce((a, c) => a + c.regions.size, 0)

  return (
    <div className="plates" role="dialog" aria-modal="true" aria-label="Nummerborden">
      <header className="plates-top">
        <strong>Nummerborden</strong>
        <span className="plates-sum">{(tab === 'invoer' ? active : scopeRound) ? '🏁 ' : ''}{fmt0(shown.size)} {shown.size === 1 ? 'land' : 'landen'} · {fmt0(regionsSeen)} {regionsSeen === 1 ? 'regio' : 'regio\'s'}</span>
        <button className="plates-close" onClick={onClose} aria-label="Sluiten">✕</button>
      </header>
      <nav className="plates-tabs" role="tablist">
        {(['invoer', 'verzameling', 'kaart', 'vergelijken'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t === 'invoer' ? 'Invoeren' : t === 'verzameling' ? 'Verzameling' : t === 'kaart' ? 'Kaart' : 'Vergelijken'}</button>
        ))}
      </nav>
      {tab !== 'invoer' && rounds.length > 0 && (
        <div className="plates-scope">
          <label>Bekijk
            <select value={scopeId} onChange={(e) => setScopeSel(e.target.value)}>
              <option value="all">Alles</option>
              {rounds.map((r) => <option key={r.id} value={r.id}>🏁 {r.name} ({period(r)})</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="plates-body">
        {gift && <GiftPanel gift={gift} onAccept={acceptGift} onClose={() => setGift(null)} />}
        {tab === 'invoer' && <Entry list={list} summary={summary} active={active} onAdd={add} onRemove={remove} onSaveRound={saveRound} />}
        {tab === 'verzameling' && <Collection summary={scopedSummary} round={scopeRound} list={list} onSaveRound={saveRound} onDeleteRound={deleteRound} />}
        {tab === 'kaart' && <PlatesMap summary={scopedSummary} list={scopedList} />}
        {tab === 'vergelijken' && received && (
          <div className={`plate-toast ${received.error ? '' : 'fresh'}`} role="status">
            <span>{received.error ? 'Deze link bevat geen geldige stand.' : `Stand van ${received.name} ontvangen en bewaard.`}</span>
            <button className="btn-text" onClick={() => setReceived(null)}>OK</button>
          </div>
        )}
        {tab === 'vergelijken' && <Compare key={received?.id ?? 'vergelijken'} list={list} summary={scopedSummary} round={scopeRound} friends={friends} focusId={received?.id} onSaveFriend={saveFriend} onRemoveFriend={removeFriend} />}
      </div>
    </div>
  )
}

// ---------- invoeren ----------
function Entry({ list, summary, active, onAdd, onRemove, onSaveRound }: { list: PlateSighting[]; summary: ReturnType<typeof summarize>; active?: PlateRound; onAdd: (s: PlateSighting) => Promise<void>; onRemove: (id: string) => Promise<void>; onSaveRound: (r: PlateRound) => Promise<void> }) {
  const roundSummary = useMemo(() => (active ? summarize(list.filter((x) => inRound(x, active))) : undefined), [list, active])
  const [player, setPlayer] = useState<string | undefined>(() => (active ? localStorage.getItem(`mijn-reizen:speler-${active.id}`) ?? active.players[0] : undefined))
  const who = active?.players.length ? (player && active.players.includes(player) ? player : active.players[0]) : undefined
  const [selected, setSelected] = useState(() => localStorage.getItem(SELECTED) ?? 'D')
  const [typed, setTyped] = useState('')
  const [letters, setLetters] = useState(false)
  const [search, setSearch] = useState<string | null>(null)
  const [toast, setToast] = useState<{ s: PlateSighting; text: string; fresh: boolean } | null>(null)
  const [usePos, setUsePos] = useState(() => localStorage.getItem(POS) === 'ja')
  const pos = useRef<{ lat: number; lng: number } | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const c = country(selected)

  // Plek: tijdens het invoeren de positie bijhouden, zodat een waarneming meteen een plek heeft (blijft op je apparaat)
  useEffect(() => {
    if (!usePos || !navigator.geolocation) return
    const id = navigator.geolocation.watchPosition((p) => { pos.current = { lat: p.coords.latitude, lng: p.coords.longitude } }, () => {}, { enableHighAccuracy: false, maximumAge: 60000 })
    return () => navigator.geolocation.clearWatch(id)
  }, [usePos])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t) }, [toast])

  // Je meest gebruikte landen vooraan, aangevuld met de gebruikelijke buurlanden
  const favs = useMemo(() => {
    const used = [...summary.values()].sort((a, b) => b.count - a.count).map((x) => x.code)
    return [...new Set([...used, ...DEFAULT_FAVS])].slice(0, 16).map((code) => country(code)).filter(Boolean) as PlateCountry[]
  }, [summary])

  const save = async (countryCode: string, region?: string) => {
    const cc = country(countryCode)
    const base = makeSighting(countryCode, region, undefined, usePos ? pos.current : undefined)
    const s = who ? { ...base, player: who } : base
    const has = (sum?: ReturnType<typeof summarize>) => { const c2 = sum?.get(s.country); return s.region ? !!c2?.regions.has(s.region) : !!c2 }
    const prev = summary.get(s.country)
    const fresh = !has(summary)
    const freshRound = !!roundSummary && !has(roundSummary)
    const times = (s.region ? prev?.regions.get(s.region)?.count : prev?.count) ?? 0
    await onAdd(s)
    navigator.vibrate?.(fresh || freshRound ? [30, 40, 30] : 20)
    const label = s.region ? `${s.region} · ${regionName(cc, s.region) || 'onbekende code'}` : cc?.name ?? s.country
    const by = who ? `${who}: ` : ''
    setToast({ s, fresh: fresh || freshRound, text: `${by}${label}: ${fresh ? 'nieuw!' : freshRound ? 'nieuw in deze ronde!' : `al ${times + 1}× gezien`}${who && (fresh || freshRound) ? ' +1 punt' : ''}` })
    setTyped('')
    input.current?.focus()
  }
  const pickCountry = (cc: PlateCountry) => {
    setSearch(null)
    if (!cc.regions) { save(cc.code); return }
    setSelected(cc.code); localStorage.setItem(SELECTED, cc.code); setTyped(''); setLetters(false)
    setTimeout(() => input.current?.focus(), 0)
  }
  const { exact, matches } = c ? lookupRegion(c, typed) : { exact: undefined, matches: [] }
  // Cijfertoetsenbord voor landen met cijfercodes; met de ABC-knop toch letters (bijv. 2A en 2B voor Corsica)
  const inputMode = c && ['F', 'TR', 'RKS', 'BY'].includes(c.code) && !letters ? 'numeric' : 'text'
  const submit = () => {
    if (!c || !typed.trim()) return
    if (exact) save(c.code, exact.code)
    else if (matches.length === 1) save(c.code, matches[0].code)
  }
  const recent = [...list].sort((a, b) => b.at - a.at).slice(0, 8)
  // Zoeken: eerst de exacte landcode, dan codes die zo beginnen, dan namen
  const found = (() => {
    if (search === null) return []
    const q = search.trim().toLowerCase()
    if (!q) return COUNTRIES.slice(0, 30)
    const rank = (x: PlateCountry) => (x.code.toLowerCase() === q ? 0 : x.code.toLowerCase().startsWith(q) ? 1 : x.name.toLowerCase().startsWith(q) ? 2 : x.name.toLowerCase().includes(q) ? 3 : 9)
    return COUNTRIES.filter((x) => rank(x) < 9).sort((a, b) => rank(a) - rank(b)).slice(0, 30)
  })()

  return (
    <div className="plates-entry">
      <RoundBar active={active} roundSummary={roundSummary} who={who} onPick={(p) => { setPlayer(p); if (active) localStorage.setItem(`mijn-reizen:speler-${active.id}`, p) }} onSave={onSaveRound} />
      {toast && (
        <div className={`plate-toast ${toast.fresh ? 'fresh' : ''}`} role="status">
          <span>{flagOf(country(toast.s.country)?.iso2 ?? '')} {toast.text}</span>
          <button className="btn-text" onClick={() => { onRemove(toast.s.id); setToast(null) }}>Ongedaan maken</button>
        </div>
      )}

      {c?.regions && (
        <form className="plate-region" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <label htmlFor="plate-input"><span className="plate-flag">{flagOf(c.iso2)}</span> {c.name}: regiocode <span className="muted small">{c.hint}</span></label>
          <div className="plate-input-row">
            <input id="plate-input" ref={input} value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} autoFocus
              autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} inputMode={inputMode} enterKeyHint="done" maxLength={4} placeholder={c.regions[0].code} />
            {inputMode === 'numeric' && <button type="button" className="plate-kbd" onClick={() => { setLetters(true); setTimeout(() => input.current?.focus(), 0) }} title="Toetsenbord met letters">ABC</button>}
            <button className="btn-primary" type="submit" disabled={!exact && matches.length !== 1}>Opslaan</button>
          </div>
          <div className="plate-suggest">
            {typed && !matches.length && !(c.code === 'F' && typed === '20') && <span className="muted small">Geen regio met „{typed}”. <button type="button" className="btn-text" onClick={() => save(c.code, typed)}>Toch opslaan</button></span>}
            {matches.slice(0, 11).map((m, i) => {
              const seen = summary.get(c.code)?.regions.get(m.code)
              return (
                <button type="button" key={`${m.code}-${i}`} className={`plate-chip ${m === exact ? 'exact' : ''} ${seen ? 'seen' : ''}`} onClick={() => save(c.code, m.code)}>
                  <strong>{m.code}</strong> {m.name}{seen ? ` · ${seen.count}×` : ''}
                </button>
              )
            })}
          </div>
          <button type="button" className="btn-text small" onClick={() => save(c.code)}>Alleen het land tellen (regio niet gezien)</button>
        </form>
      )}

      <div className="plate-countries">
        {favs.map((x) => (
          <button key={x.code} className={`plate-country ${x.regions && x.code === selected ? 'on' : ''} ${x.regions ? 'has-regions' : ''}`} onClick={() => pickCountry(x)} title={x.name}>
            <span className="plate-flag">{flagOf(x.iso2)}</span><span className="plate-code">{x.code}</span>
          </button>
        ))}
        <button className="plate-country more" onClick={() => setSearch(search === null ? '' : null)}>＋<span className="plate-code">Ander</span></button>
      </div>
      <p className="muted small plates-help">Tik op een land om het te tellen. Landen met <span className="plate-dot" /> hebben regiocodes: tik erop en typ de code.</p>
      {search !== null && (
        <div className="plate-search">
          <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Landcode of naam, bijv. NOR of Noorwegen" aria-label="Land zoeken" />
          <div className="plate-search-list">
            {found.map((x) => <button key={x.code} onClick={() => pickCountry(x)}><span>{flagOf(x.iso2)}</span> <strong>{x.code}</strong> {x.name}{x.regions ? ' · met regio’s' : ''}</button>)}
          </div>
        </div>
      )}

      <label className="small plates-pos">
        <input type="checkbox" checked={usePos} onChange={(e) => { setUsePos(e.target.checked); localStorage.setItem(POS, e.target.checked ? 'ja' : 'nee') }} />
        {' '}Plek erbij bewaren (je browser vraagt toestemming; de plek blijft op je apparaat)
      </label>

      {recent.length > 0 && (
        <section className="plates-recent">
          <h3>Laatst ingevoerd</h3>
          <ul>
            {recent.map((s) => {
              const cc = country(s.country)
              return (
                <li key={s.id}>
                  <span>{flagOf(cc?.iso2 ?? '')} <strong>{s.country}{s.region ? ` ${s.region}` : ''}</strong> <span className="muted">{regionName(cc, s.region) || (s.region ? '' : cc?.name)}</span></span>
                  <span className="muted small">{time(s.at)}</span>
                  <button className="plate-del" onClick={() => onRemove(s.id)} aria-label="Verwijderen">✕</button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      <p className="muted small">Typ alleen als je niet zelf rijdt. {PLATE_DATA_CREDIT}.</p>
    </div>
  )
}

// ---------- vakantieronde ----------
function RoundBar({ active, roundSummary, who, onPick, onSave }: { active?: PlateRound; roundSummary?: ReturnType<typeof summarize>; who?: string; onPick: (p: string) => void; onSave: (r: PlateRound) => Promise<void> }) {
  const [form, setForm] = useState(false)
  const [name, setName] = useState('')
  const [from, setFrom] = useState(() => toDay(Date.now()))
  const [to, setTo] = useState('')
  const [players, setPlayers] = useState('')
  const [now] = useState(() => Date.now())
  if (active) {
    const regions = [...(roundSummary?.values() ?? [])].reduce((a, c) => a + c.regions.size, 0)
    const dayNr = Math.floor((now - active.from) / 86400000) + 1
    return (
      <div className="plate-round">
        <div className="plate-round-head">
          <span><strong>🏁 {active.name}</strong> <span className="muted small">dag {dayNr} · {fmt0(roundSummary?.size ?? 0)} landen · {fmt0(regions)} regio's</span></span>
          <button className="btn-text small" onClick={() => { if (confirm(`Ronde „${active.name}” afsluiten? Je kunt hem daarna nog bekijken en vergelijken.`)) onSave({ ...active, to: Date.now() }) }}>Afsluiten</button>
        </div>
        {active.players.length > 0 && (
          <div className="plate-players" role="radiogroup" aria-label="Wie zag hem?">
            <span className="muted small">Wie zag hem?</span>
            {active.players.map((p) => <button key={p} role="radio" aria-checked={p === who} className={`plate-player ${p === who ? 'on' : ''}`} onClick={() => onPick(p)}>{p}</button>)}
          </div>
        )}
      </div>
    )
  }
  if (!form) return <button className="plate-round-start" onClick={() => { setName(`Vakantie ${new Date().toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })}`); setForm(true) }}>🏁 Vakantieronde starten <span className="muted small">alles vanaf nu apart tellen, eventueel met de hele familie</span></button>
  const list = players.split(',').map((x) => x.trim()).filter(Boolean)
  return (
    <form className="plate-round plate-round-form" onSubmit={async (e) => {
      e.preventDefault()
      await onSave({ id: `ronde:${Date.now()}`, name: name.trim() || 'Vakantie', from: dayStart(from), ...(to ? { to: dayEnd(to) } : {}), players: [...new Set(list)] })
      setForm(false)
    }}>
      <strong>Nieuwe vakantieronde</strong>
      <label>Naam<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="plate-round-dates">
        <label>Vanaf<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Tot en met <span className="muted small">(mag leeg)</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <label>Spelers op deze telefoon <span className="muted small">(namen met komma's; leeg = alleen jij)</span><input value={players} onChange={(e) => setPlayers(e.target.value)} placeholder="Erik, Mama, Papa, Sanne" /></label>
      <p className="muted small">Met spelers tik je bij het invoeren aan wie hem zag. Wie een land of regio in deze ronde als eerste zag, krijgt het punt.</p>
      <div className="import-actions">
        <button className="btn-primary" type="submit">Ronde starten</button>
        <button className="btn-text" type="button" onClick={() => setForm(false)}>Annuleren</button>
      </div>
    </form>
  )
}

// ---------- verzameling ----------
function Collection({ summary, round, list, onSaveRound, onDeleteRound }: { summary: ReturnType<typeof summarize>; round?: PlateRound; list: PlateSighting[]; onSaveRound: (r: PlateRound) => Promise<void>; onDeleteRound: (id: string) => Promise<void> }) {
  const [open, setOpen] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const rows = [...summary.values()].sort((a, b) => b.regions.size - a.regions.size || b.count - a.count)
  const board = useMemo(() => (round ? scoreboard(list, round) : []), [list, round])
  const [now] = useState(() => Date.now())
  const roundCard = round && (
    <section className="plate-round">
      <div className="plate-round-head">
        <span><strong>🏁 {round.name}</strong> <span className="muted small">{period(round)}</span></span>
        <span className="import-actions">
          {roundActive(round, now) && <button className="btn-text small" onClick={() => onSaveRound({ ...round, to: Date.now() })}>Afsluiten</button>}
          <button className="btn-text small" onClick={() => { if (confirm(`Ronde „${round.name}” verwijderen? Je waarnemingen blijven gewoon bewaard.`)) onDeleteRound(round.id) }}>Verwijderen</button>
        </span>
      </div>
      {board.length > 0 && (round.players.length > 0 || board.length > 1) && (
        <ol className="plate-board">
          {board.map((b, i) => (
            <li key={b.player} className={i === 0 && b.points > 0 && b.points > (board[1]?.points ?? -1) ? 'lead' : ''}>
              <span className="plate-board-rank">{i + 1}</span>
              <strong>{b.player}</strong>
              <span className="muted small">{fmt0(b.sightings)}× ingevoerd</span>
              <span className="plate-board-pts">{fmt0(b.points)} {b.points === 1 ? 'punt' : 'punten'}</span>
            </li>
          ))}
        </ol>
      )}
      {round.players.length > 0 && <p className="muted small">Een punt voor wie een land of regio in deze ronde als eerste zag.</p>}
    </section>
  )
  if (!rows.length) return <div className="plates-collection">{roundCard}<p className="muted">{round ? 'Nog niets in deze ronde.' : 'Nog geen nummerborden. Begin bij Invoeren.'}</p></div>
  return (
    <div className="plates-collection">
      {roundCard}
      {rows.map((s) => {
        const c = country(s.code)
        const total = c?.regions?.filter((r) => !r.old).length ?? 0
        const seenCurrent = c?.regions ? c.regions.filter((r) => !r.old && s.regions.has(r.code)).length : 0
        const isOpen = open === s.code
        return (
          <section key={s.code} className="plate-row">
            <button className="plate-row-head" onClick={() => setOpen(isOpen ? null : s.code)} aria-expanded={isOpen}>
              <span className="plate-flag big">{flagOf(c?.iso2 ?? '')}</span>
              <span className="plate-row-name"><strong>{c?.name ?? s.code}</strong><span className="muted small">{s.code} · {fmt0(s.count)}× gezien · sinds {day(s.first)}</span></span>
              {total > 0 && <span className="plate-row-prog"><span className="plate-row-num">{seenCurrent} / {total}</span><span className="plate-bar"><span style={{ width: `${(seenCurrent / total) * 100}%` }} /></span></span>}
            </button>
            {/* Meteen zien welke regio's je hebt; tikken toont ook wat je nog mist */}
            {!isOpen && s.regions.size > 0 && (
              <button className="plate-seen-codes" onClick={() => setOpen(s.code)} aria-label={`Regio's van ${c?.name ?? s.code}`}>
                {[...s.regions.keys()].sort().map((code) => <span key={code} className="plate-codechip seen" title={c ? regionName(c, code) : code}>{code}</span>)}
                {total > seenCurrent && <span className="muted small plate-seen-more">+ nog {total - seenCurrent} te gaan</span>}
              </button>
            )}
            {isOpen && c?.regions && (
              <div className="plate-regions">
                <label className="small"><input type="checkbox" checked={missing} onChange={(e) => setMissing(e.target.checked)} /> Alleen wat ik nog niet zag</label>
                {[...new Set(c.regions.map((r) => r.group))].map((g) => {
                  const inGroup = c.regions!.filter((r) => r.group === g && (!missing || !s.regions.has(r.code)))
                  if (!inGroup.length) return null
                  const seenN = c.regions!.filter((r) => r.group === g && s.regions.has(r.code)).length
                  return (
                    <div key={g} className="plate-group">
                      {g && <h4>{g} <span className="muted small">{seenN} / {c.regions!.filter((r) => r.group === g).length}</span></h4>}
                      <div className="plate-codes">
                        {inGroup.map((r) => {
                          const seen = s.regions.get(r.code)
                          return <span key={r.code} className={`plate-codechip ${seen ? 'seen' : ''}`} title={`${r.name}${seen ? ` · ${seen.count}× · eerst op ${day(seen.first)}` : ''}`}>{r.code}</span>
                        })}
                      </div>
                    </div>
                  )
                })}
                {[...s.regions.keys()].filter((code) => !c.regions!.some((r) => r.code === code)).length > 0 && (
                  <p className="muted small">Onbekende codes: {[...s.regions.keys()].filter((code) => !c.regions!.some((r) => r.code === code)).join(', ')}</p>
                )}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

// ---------- doorgegeven nummerborden ----------
const dayFmt = (t: number) => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
function GiftPanel({ gift, onAccept, onClose }: { gift: GiftData | 'error' | { added: number; had: number; name: string }; onAccept: (g: GiftData) => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  if (gift === 'error') return <div className="plate-gift" role="status"><p>Deze link bevat geen geldige nummerborden.</p><button className="btn-text" onClick={onClose}>OK</button></div>
  if ('added' in gift) {
    return (
      <div className="plate-gift done" role="status">
        <p>✓ {gift.added} {gift.added === 1 ? 'nummerbord' : 'nummerborden'} van {gift.name} toegevoegd aan je verzameling{gift.had ? ` (${gift.had} had je al)` : ''}.</p>
        <button className="btn-text" onClick={onClose}>OK</button>
      </div>
    )
  }
  const s = gift.sightings
  const countries = new Set(s.map((x) => x.country)).size
  const from = s[0]?.at, to = s[s.length - 1]?.at
  return (
    <div className="plate-gift" role="region" aria-label="Doorgegeven nummerborden">
      <p><strong>{gift.name} geeft je {s.length} {s.length === 1 ? 'nummerbord' : 'nummerborden'} door</strong><br />
        <span className="small">{countries} {countries === 1 ? 'land' : 'landen'}{from ? ` · ${dayFmt(from)}${to && dayFmt(to) !== dayFmt(from) ? ` – ${dayFmt(to)}` : ''}` : ''}. Reed je mee? Dan tellen ze ook voor jou, met hetzelfde tijdstip.</span></p>
      <div className="import-actions">
        <button className="btn-primary" disabled={busy} onClick={async () => { setBusy(true); await onAccept(gift) }}>Toevoegen aan mijn verzameling</button>
        <button className="btn-text" onClick={onClose}>Niet toevoegen</button>
      </div>
    </div>
  )
}

/** Doorgeven aan een meerijder: de nummerborden van een dag (of meer dagen) als link. */
function GiveSection({ list, name }: { list: PlateSighting[]; name: string }) {
  const [day] = useState(() => toDay(Date.now()))
  const [from, setFrom] = useState(day)
  const [to, setTo] = useState(day)
  const [copied, setCopied] = useState(false)
  const picked = list.filter((x) => x.at >= dayStart(from) && x.at <= dayEnd(to || from))
  const text = `${name}: ${picked.length} ${picked.length === 1 ? 'nummerbord' : 'nummerborden'} ${from === to ? `van ${dayFmt(dayStart(from))}` : `van ${dayFmt(dayStart(from))} tot en met ${dayFmt(dayStart(to))}`}. Reed je mee? Open de link om ze aan je eigen verzameling toe te voegen:`
  const link = () => `${location.origin}${location.pathname}#nb=${giftCode(name, picked)}`
  const share = async () => {
    const url = link()
    if (navigator.share) { try { await navigator.share({ title: 'Nummerborden', text, url }); return } catch { /* geannuleerd */ } }
    await navigator.clipboard?.writeText(`${text}\n${url}`); setCopied(true); setTimeout(() => setCopied(false), 2500)
  }
  return (
    <section>
      <h3>Doorgeven aan een meerijder</h3>
      <p className="muted small">Reed er iemand mee die zelf niets invulde? Geef je nummerborden van die dag door: die voegt ze met één tik toe aan de eigen verzameling.</p>
      <div className="plate-round-dates">
        <label>Vanaf<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (!to || e.target.value > to) setTo(e.target.value) }} /></label>
        <label>Tot en met<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <p className="small">{picked.length ? `${picked.length} ${picked.length === 1 ? 'nummerbord' : 'nummerborden'} in deze periode.` : 'Geen nummerborden in deze periode.'}</p>
      <div className="import-actions">
        <button className="btn-primary" disabled={!picked.length} onClick={share}>{copied ? 'Link gekopieerd' : 'Link delen'}</button>
        {picked.length > 0 && <a className="btn-text" href="https://wa.me/" onClick={(e) => { e.currentTarget.href = `https://wa.me/?text=${encodeURIComponent(`${text}\n${link()}`)}` }} target="_blank" rel="noreferrer">Via WhatsApp</a>}
      </div>
      <p className="muted small">In de link staan alleen land, regio en tijdstip van elk nummerbord: geen plekken.</p>
    </section>
  )
}

// ---------- vergelijken ----------
/** Link met je stand van nu (met het tijdstip erin) */
const makeLink = (name: string, summary: ReturnType<typeof summarize>, round?: ShareData['round']) =>
  shareLink(shareCode(name, summary, round, Date.now()), `${location.origin}${location.pathname}`)

function Compare({ list, summary, round, friends, focusId, onSaveFriend, onRemoveFriend }: {
  list: PlateSighting[]; summary: ReturnType<typeof summarize>; round?: PlateRound
  friends: PlateFriend[]; focusId?: string; onSaveFriend: (d: ShareData, code: string) => Promise<string>; onRemoveFriend: (id: string) => Promise<void>
}) {
  const [name, setName] = useState(() => localStorage.getItem(NAME) ?? '')
  const [paste, setPaste] = useState('')
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState<{ from: string; to: string } | null>(null)
  const [sel, setSel] = useState<string | undefined>(focusId)
  const selId = sel && friends.some((f) => f.id === sel) ? sel : friends[0]?.id
  const friendRow = friends.find((f) => f.id === selId)
  const friend = useMemo(() => (friendRow ? readShareCode(friendRow.code) : undefined), [friendRow])
  // Jouw stand: wat je nu bekijkt (alles, of een vakantieronde met de periode erin)
  const [sharedAt] = useState(() => Date.now())
  const myName = name.trim() || 'Ik'
  const roundInfo = round ? { name: round.name, from: round.from, to: round.to } : undefined
  const link = () => makeLink(myName, summary, roundInfo)
  const text = `${round ? `Mijn nummerborden van „${round.name}”` : 'Mijn nummerborden'} in Mijn Reizen. Open de link om te vergelijken:`
  const share = async () => {
    const url = link()
    if (navigator.share) { try { await navigator.share({ title: 'Mijn nummerborden', text, url }); return } catch { /* geannuleerd */ } }
    await navigator.clipboard?.writeText(`${text}\n${url}`); setCopied(true); setTimeout(() => setCopied(false), 2500)
  }
  // Vergelijken over dezelfde periode: zelf gekozen, anders die van je vriend, anders je eigen ronde
  const periodUsed = manual && manual.from ? { name: 'gekozen periode', from: dayStart(manual.from), ...(manual.to ? { to: dayEnd(manual.to) } : {}) } : friend?.round ?? roundInfo
  const mineFor = (p?: { from: number; to?: number }) => readShareCode(shareCode(myName, summarize(p ? list.filter((x) => inRound(x, p)) : list)))!
  const mine: ShareData = useMemo(() => mineFor(periodUsed), [list, myName, periodUsed?.from, periodUsed?.to]) // eslint-disable-line react-hooks/exhaustive-deps
  const rows = friend ? compare(mine, friend) : []
  const tot = (d: ShareData) => ({ countries: Object.keys(d.countries).length, regions: Object.values(d.countries).reduce((a, x) => a + x.length, 0) })
  const pasted = paste ? readShareCode(codeFromLink(paste) ?? paste) : undefined
  // Standenlijst: jij en iedereen van wie je een stand hebt (elk over de eigen periode van zijn link)
  const standings = useMemo(() => {
    const me = { id: 'ik', name: myName, ...tot(mineFor(roundInfo)), when: sharedAt, me: true, round: undefined as string | undefined }
    const others = friends.map((f) => { const d = readShareCode(f.code); return d ? { id: f.id, name: f.name, ...tot(d), when: f.updatedAt ?? f.receivedAt, me: false, round: f.round?.name } : undefined }).filter(Boolean) as { id: string; name: string; regions: number; countries: number; when: number; me: boolean; round?: string }[]
    return [me, ...others].sort((a, b) => b.regions - a.regions || b.countries - a.countries)
  }, [friends, list, myName, round]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="plates-compare">
      <section>
        <h3>Jouw stand delen</h3>
        <label className="small">Je naam (staat in de link) <input value={name} onChange={(e) => { setName(e.target.value); localStorage.setItem(NAME, e.target.value) }} placeholder="Bijv. Erik" /></label>
        <div className="import-actions">
          <button className="btn-primary" onClick={share}>{copied ? 'Link gekopieerd' : 'Stand delen'}</button>
          <a className="btn-text" href={`https://wa.me/?text=${encodeURIComponent(`${text}\n`)}`} onClick={(e) => { e.currentTarget.href = `https://wa.me/?text=${encodeURIComponent(`${text}\n${link()}`)}` }} target="_blank" rel="noreferrer">Via WhatsApp</a>
        </div>
        <p className="muted small">Wie de link opent, ziet meteen jullie vergelijking en bewaart jouw stand. Stuur later gewoon een nieuwe link voor de nieuwste stand. {round ? `Dit is je stand van „${round.name}” (${period(round)}), met de periode erbij. ` : ''}In de link staan alleen je naam, landen, regio's{round ? ', de periode' : ''} en het tijdstip: geen plekken.</p>
      </section>

      <GiveSection list={list} name={myName} />

      {friends.length > 0 && (
        <section>
          <h3>Stand</h3>
          <ol className="plate-board">
            {standings.map((x, i) => (
              <li key={x.id} className={`${x.me ? 'me' : ''} ${x.id === selId ? 'sel' : ''}`} onClick={() => { if (!x.me) { setSel(x.id); setManual(null) } }}>
                <span className="plate-board-rank">{i + 1}</span>
                <strong>{x.name}{x.me ? ' (jij)' : ''}</strong>
                <span className="muted small">{x.countries} {x.countries === 1 ? 'land' : 'landen'} · {x.me ? 'nu' : `bijgewerkt ${new Date(x.when).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}{x.round ? ` · ${x.round}` : ''}</span>
                <span className="plate-board-pts">{x.regions} {x.regions === 1 ? 'regio' : 'regio\'s'}</span>
              </li>
            ))}
          </ol>
          <p className="muted small">Iedereen telt over de periode van zijn eigen link. Tik op iemand voor de vergelijking per land.</p>
        </section>
      )}

      {friend && friendRow && (
        <>
          <section className="plate-period">
            <div className="plate-round-head">
              <strong>Jij en {friend.name}</strong>
              <button className="btn-text small" onClick={() => { if (confirm(`De stand van ${friend.name} weghalen?`)) onRemoveFriend(friendRow.id) }}>Weghalen</button>
            </div>
            <p className="small">{periodUsed ? <>Vergeleken over <strong>{periodUsed.name}</strong> ({period(periodUsed)}): alleen wat jullie in die dagen zagen.</> : 'Vergeleken over alles wat jullie ooit zagen.'}</p>
            <div className="plate-round-dates">
              <label>Vanaf<input type="date" value={manual?.from ?? (periodUsed ? toDay(periodUsed.from) : '')} onChange={(e) => setManual({ from: e.target.value, to: manual?.to ?? (periodUsed?.to ? toDay(periodUsed.to) : '') })} /></label>
              <label>Tot en met<input type="date" value={manual?.to ?? (periodUsed?.to ? toDay(periodUsed.to) : '')} onChange={(e) => setManual({ from: manual?.from ?? (periodUsed ? toDay(periodUsed.from) : ''), to: e.target.value })} /></label>
            </div>
            {manual && <button className="btn-text small" onClick={() => setManual(null)}>Periode terugzetten</button>}
            {friend.round && <p className="muted small">De stand van {friend.name} is voor „{friend.round.name}” en telt alleen die periode; de periode hierboven verandert alleen jouw kant.</p>}
          </section>
          {(() => {
            const a = tot(mine), b = tot(friend)
            return (
              <section>
                <div className="plates-score">
                  <div><strong>{a.regions}</strong><span>regio's · {a.countries} landen</span><span className="muted">{name.trim() || 'Jij'}</span></div>
                  <div className="vs">tegen</div>
                  <div><strong>{b.regions}</strong><span>regio's · {b.countries} landen</span><span className="muted">{friend.name}</span></div>
                </div>
                <ul className="plates-compare-list">
                  {rows.map((r) => {
                    const c = country(r.code)
                    return (
                      <li key={r.code}>
                        <div className="plates-compare-head">
                          <span>{flagOf(c?.iso2 ?? '')} <strong>{c?.name ?? r.code}</strong></span>
                          <span className={r.mine > r.theirs ? 'win' : ''}>{c?.regions ? r.mine : r.mineHas ? '✓' : '–'}</span>
                          <span className={r.theirs > r.mine ? 'win' : ''}>{c?.regions ? r.theirs : r.theirsHas ? '✓' : '–'}</span>
                        </div>
                        {(r.onlyMine.length > 0 || r.onlyTheirs.length > 0) && (
                          <div className="plates-diff small">
                            {r.onlyMine.length > 0 && <span>Alleen jij: {r.onlyMine.join(' ')}</span>}
                            {r.onlyTheirs.length > 0 && <span>Alleen {friend.name}: {r.onlyTheirs.join(' ')}</span>}
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })()}
        </>
      )}

      <details className="plates-paste">
        <summary>Een link of code plakken</summary>
        <textarea value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Plak hier een link of code (begint met NB1.)" rows={3} />
        {paste && !pasted && <p className="status error">Hier staat geen geldige stand in.</p>}
        {pasted && <button className="btn-primary" onClick={async () => { const id = await onSaveFriend(pasted, codeFromLink(paste) ?? paste.trim()); setSel(id); setPaste('') }}>Stand van {pasted.name} bewaren</button>}
      </details>
    </div>
  )
}

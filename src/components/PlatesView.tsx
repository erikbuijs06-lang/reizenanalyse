import { useEffect, useMemo, useRef, useState } from 'react'
import { db } from '../db'
import { COUNTRIES, country, flagOf, lookupRegion, PLATE_DATA_CREDIT, type PlateCountry } from '../plates/data'
import { compare, makeSighting, readShareCode, shareCode, summarize, type PlateSighting, type ShareData } from '../plates/store'
import { fmt0 } from '../lib/format'
import { PlatesMap } from './PlatesMap'

const DEFAULT_FAVS = ['D', 'B', 'F', 'UK', 'L', 'PL', 'CH', 'A', 'DK', 'CZ', 'I', 'E', 'NL', 'RO', 'BG', 'LT']
const SELECTED = 'mijn-reizen:nummerbord-land'
const NAME = 'mijn-reizen:nummerbord-naam'
const POS = 'mijn-reizen:nummerbord-plek'

type Tab = 'invoer' | 'verzameling' | 'kaart' | 'vergelijken'
const time = (t: number) => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
const day = (t: number) => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
const regionName = (c: PlateCountry | undefined, code?: string) => (code && c?.regions?.find((r) => r.code === code)?.name) || ''

/**
 * Nummerborden bijhouden: snel invoeren onderweg (land met één tik, regiocode typen en Enter), je verzameling per
 * land en regio, en vergelijken met vrienden via een code.
 */
export default function PlatesView({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('invoer')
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
  const regionsSeen = [...summary.values()].reduce((a, c) => a + c.regions.size, 0)

  return (
    <div className="plates" role="dialog" aria-modal="true" aria-label="Nummerborden">
      <header className="plates-top">
        <strong>Nummerborden</strong>
        <span className="plates-sum">{fmt0(summary.size)} landen · {fmt0(regionsSeen)} regio's</span>
        <button className="plates-close" onClick={onClose} aria-label="Sluiten">✕</button>
      </header>
      <nav className="plates-tabs" role="tablist">
        {(['invoer', 'verzameling', 'kaart', 'vergelijken'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t === 'invoer' ? 'Invoeren' : t === 'verzameling' ? 'Verzameling' : t === 'kaart' ? 'Kaart' : 'Vergelijken'}</button>
        ))}
      </nav>
      <div className="plates-body">
        {tab === 'invoer' && <Entry list={list} summary={summary} onAdd={add} onRemove={remove} />}
        {tab === 'verzameling' && <Collection summary={summary} />}
        {tab === 'kaart' && <PlatesMap summary={summary} list={list} />}
        {tab === 'vergelijken' && <Compare summary={summary} />}
      </div>
    </div>
  )
}

// ---------- invoeren ----------
function Entry({ list, summary, onAdd, onRemove }: { list: PlateSighting[]; summary: ReturnType<typeof summarize>; onAdd: (s: PlateSighting) => Promise<void>; onRemove: (id: string) => Promise<void> }) {
  const [selected, setSelected] = useState(() => localStorage.getItem(SELECTED) ?? 'D')
  const [typed, setTyped] = useState('')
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
    const s = makeSighting(countryCode, region, undefined, usePos ? pos.current : undefined)
    const prev = summary.get(s.country)
    const fresh = s.region ? !prev?.regions.has(s.region) : !prev
    const times = (s.region ? prev?.regions.get(s.region)?.count : prev?.count) ?? 0
    await onAdd(s)
    navigator.vibrate?.(fresh ? [30, 40, 30] : 20)
    const label = s.region ? `${s.region} · ${regionName(cc, s.region) || 'onbekende code'}` : cc?.name ?? s.country
    setToast({ s, fresh, text: fresh ? `${label}: nieuw!` : `${label}: al ${times + 1}× gezien` })
    setTyped('')
    input.current?.focus()
  }
  const pickCountry = (cc: PlateCountry) => {
    setSearch(null)
    if (!cc.regions) { save(cc.code); return }
    setSelected(cc.code); localStorage.setItem(SELECTED, cc.code); setTyped('')
    setTimeout(() => input.current?.focus(), 0)
  }
  const { exact, matches } = c ? lookupRegion(c, typed) : { exact: undefined, matches: [] }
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
              autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} inputMode={['F', 'TR', 'RKS', 'BY'].includes(c.code) ? 'numeric' : 'text'} enterKeyHint="done" maxLength={4} placeholder={c.regions[0].code} />
            <button className="btn-primary" type="submit" disabled={!exact && matches.length !== 1}>Opslaan</button>
          </div>
          <div className="plate-suggest">
            {typed && !matches.length && <span className="muted small">Geen regio met „{typed}”. <button type="button" className="btn-text" onClick={() => save(c.code, typed)}>Toch opslaan</button></span>}
            {matches.slice(0, 8).map((m) => {
              const seen = summary.get(c.code)?.regions.get(m.code)
              return (
                <button type="button" key={m.code} className={`plate-chip ${m === exact ? 'exact' : ''} ${seen ? 'seen' : ''}`} onClick={() => save(c.code, m.code)}>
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

// ---------- verzameling ----------
function Collection({ summary }: { summary: ReturnType<typeof summarize> }) {
  const [open, setOpen] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const rows = [...summary.values()].sort((a, b) => b.regions.size - a.regions.size || b.count - a.count)
  if (!rows.length) return <p className="muted">Nog geen nummerborden. Begin bij Invoeren.</p>
  return (
    <div className="plates-collection">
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

// ---------- vergelijken ----------
function Compare({ summary }: { summary: ReturnType<typeof summarize> }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME) ?? '')
  const [friendCode, setFriendCode] = useState('')
  const [copied, setCopied] = useState(false)
  const code = useMemo(() => shareCode(name.trim() || 'Ik', summary), [name, summary])
  const friend = friendCode ? readShareCode(friendCode) : undefined
  const mine: ShareData = useMemo(() => readShareCode(code)!, [code])
  const rows = friend ? compare(mine, friend) : []
  const share = async () => {
    const text = `Mijn nummerborden in Mijn Reizen. Plak deze code bij Nummerborden → Vergelijken:\n${code}`
    if (navigator.share) { try { await navigator.share({ text }); return } catch { /* geannuleerd */ } }
    await navigator.clipboard?.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2500)
  }
  const tot = (d: ShareData) => ({ countries: Object.keys(d.countries).length, regions: Object.values(d.countries).reduce((a, x) => a + x.length, 0) })
  return (
    <div className="plates-compare">
      <section>
        <h3>Jouw code</h3>
        <label className="small">Je naam (staat in de code) <input value={name} onChange={(e) => { setName(e.target.value); localStorage.setItem(NAME, e.target.value) }} placeholder="Bijv. Erik" /></label>
        <button className="btn-primary" onClick={share}>{copied ? 'Gekopieerd' : 'Mijn code delen'}</button>
        <p className="muted small">In de code staan alleen je naam en welke landen en regio's je zag: geen datums of plekken.</p>
      </section>
      <section>
        <h3>Code van een vriend</h3>
        <textarea value={friendCode} onChange={(e) => setFriendCode(e.target.value)} placeholder="Plak hier de code (begint met NB1.)" rows={3} />
        {friendCode && !friend && <p className="status error">Dit is geen geldige code.</p>}
      </section>
      {friend && (() => {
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
    </div>
  )
}

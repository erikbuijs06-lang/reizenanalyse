import { useEffect, useState, type ReactNode } from 'react'
import { hasWikiConsent, regionInfo, setWikiConsent, type InfoTarget, type RegionInfo } from '../lib/regionInfo'
import { fmt0 } from '../lib/format'

const shorten = (s: string, max = 900) => (s.length > max ? `${s.slice(0, s.lastIndexOf('. ', max) + 1 || max)}…` : s)

/** Vlag, wapen, feiten en een korte tekst over een gebied (van Wikipedia), met toestemming vooraf. */
export function RegionInfoCard({ target }: { target: InfoTarget }) {
  const [consent, setConsent] = useState(hasWikiConsent)
  // Resultaat per gebied: zo hoort een oud antwoord nooit bij een nieuw gebied
  const [res, setRes] = useState<{ key: string; info?: RegionInfo | null; error?: string } | null>(null)
  useEffect(() => {
    if (!consent) return
    let live = true
    regionInfo(target).then((info) => { if (live) setRes({ key: target.key, info }) }, (e) => { if (live) setRes({ key: target.key, error: e instanceof Error ? e.message : String(e) }) })
    return () => { live = false }
  }, [consent, target])
  if (!consent) {
    return (
      <div className="region-info consent">
        <p className="small"><strong>Meer over {target.name}</strong>: vlag, wapen, inwoners en een korte beschrijving. Die haalt de app op bij Wikipedia en Wikidata.
          Daarbij ziet Wikipedia alleen welk gebied je opzoekt, niet waar je bent geweest.</p>
        <button className="btn-primary" onClick={() => { setWikiConsent(true); setConsent(true) }}>Ophalen bij Wikipedia</button>
      </div>
    )
  }
  const cur = res?.key === target.key ? res : null
  if (!cur) return <div className="region-info"><p className="muted small"><span className="spinner" aria-hidden />Informatie ophalen…</p></div>
  if (cur.error) return <div className="region-info"><p className="status error small">Kon de informatie niet ophalen ({cur.error}). Heb je internet?</p></div>
  const i = cur.info
  if (!i) return <div className="region-info"><p className="muted small">Geen informatie gevonden over {target.name}.</p></div>
  const facts: [string, string][] = []
  if (i.capital) facts.push(['Hoofdstad', i.capital])
  if (i.population) facts.push(['Inwoners', `${fmt0(i.population)}${i.populationYear ? ` (${i.populationYear})` : ''}`])
  if (i.areaKm2) facts.push(['Oppervlakte', `${fmt0(i.areaKm2)} km²`])
  if (i.population && i.areaKm2) facts.push(['Dichtheid', `${fmt0(i.population / i.areaKm2)} per km²`])
  return (
    <div className="region-info">
      <div className="region-info-head">
        {(i.flag || i.arms || i.image) && (
          <div className="region-info-pics">
            {i.flag && <img src={i.flag} alt={`Vlag van ${i.title}`} className="flag" loading="lazy" />}
            {i.arms && <img src={i.arms} alt={`Wapen van ${i.title}`} className="arms" loading="lazy" />}
            {i.image && <img src={i.image} alt="" className="pic" loading="lazy" />}
          </div>
        )}
        <div>
          <strong className="region-info-title">{i.title}</strong>
          {i.description && <div className="muted small">{i.description}</div>}
        </div>
      </div>
      {facts.length > 0 && <dl className="region-facts">{facts.map(([k, v]) => <div key={k}><dt className="muted small">{k}</dt><dd>{v}</dd></div>)}</dl>}
      {i.extract && <p className="region-info-text">{shorten(i.extract)}</p>}
      <p className="small">
        <a href={i.url} target="_blank" rel="noreferrer">Verder lezen op Wikipedia ↗</a>
        {i.website && <> · <a href={i.website} target="_blank" rel="noreferrer">Officiële website ↗</a></>}
      </p>
      <p className="muted small">Bron: {i.english ? 'Engelstalige ' : ''}Wikipedia (CC BY-SA) en Wikidata.</p>
    </div>
  )
}

/** Hetzelfde als venster, bijv. vanaf een pop-up op de kaart. `extra` komt boven de informatie (bijv. je kentekencodes). */
export function RegionInfoSheet({ target, extra, onClose }: { target: InfoTarget; extra?: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-backdrop open" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet card region-info-sheet" role="dialog" aria-modal="true" aria-label={target.name}>
        <div className="sheet-head"><h2>{target.name}</h2><button className="icon-btn" onClick={onClose} aria-label="Sluiten">✕</button></div>
        {extra}
        <RegionInfoCard target={target} />
      </div>
    </div>
  )
}

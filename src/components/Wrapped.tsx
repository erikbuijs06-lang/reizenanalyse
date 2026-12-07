import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Trip } from '../types'
import { useAchievementData } from '../achievements/useAchievementData'
import { computeAchievements } from '../achievements/compute'
import { detectJourneys, guessHome } from '../journeys'
import { db } from '../db'
import type { Visit } from '../types'
import { monthName, yearReview, type YearReview } from '../wrapped'
import { MODES } from '../modes'
import { date, fmt0, fmt1, km } from '../lib/format'
import { confetti } from '../lib/confetti'

interface Slide { emoji: string; kicker: string; big: string; text: string; bg: [string, string] }

const BGS: [string, string][] = [
  ['#ff6b6b', '#c0392b'], ['#4facfe', '#1f4fd8'], ['#43e97b', '#0f9b6c'], ['#fa709a', '#a2238f'],
  ['#f6d365', '#e07b10'], ['#a18cd1', '#5b3fbf'], ['#30cfd0', '#2a5298'], ['#ff9a8b', '#d0457a'],
]

function slidesFor(r: YearReview): Slide[] {
  const s: Omit<Slide, 'bg'>[] = []
  s.push({ emoji: '🎁', kicker: `Jouw ${r.year}`, big: 'in beeld', text: 'Tik of klik om verder te gaan' })
  s.push({ emoji: '🌍', kicker: 'Je legde af', big: km(r.km), text: r.km > 40075 ? `Dat is ${fmt1(r.km / 40075)}× rond de aarde!` : `Dat is ${fmt0((r.km / 40075) * 100)}% van een rondje om de aarde` })
  s.push({ emoji: '📅', kicker: 'Onderweg op', big: `${fmt0(r.activeDays)} dagen`, text: `${fmt0(r.trips)} verplaatsingen, samen ${fmt0(r.hours)} uur onderweg` })
  if (r.modes.length) {
    const [m, k] = r.modes[0]
    s.push({ emoji: MODES[m].emoji, kicker: 'Je favoriete vervoer', big: MODES[m].label, text: `${km(k)}${r.modes[1] ? ` · daarna ${MODES[r.modes[1][0]].label.toLowerCase()} (${km(r.modes[1][1])})` : ''}` })
  }
  if (r.longest) s.push({ emoji: '🏆', kicker: 'Je langste rit', big: km(r.longest.distanceM / 1000), text: `${MODES[r.longest.mode].emoji} ${r.longest.name || MODES[r.longest.mode].label} op ${date(r.longest.start)}` })
  if (r.busiestMonth) s.push({ emoji: '🔥', kicker: 'Je drukste maand', big: monthName(r.busiestMonth.month), text: `${km(r.busiestMonth.km)}${r.bestDay ? ` · topdag ${date(r.bestDay.day)} met ${km(r.bestDay.km)}` : ''}` })
  if (r.journeys.length) s.push({ emoji: '🧳', kicker: 'Op reis', big: `${r.journeys.length}× weg`, text: `${fmt0(r.journeys.reduce((a, j) => a + j.days.length, 0))} dagen op pad` })
  if (r.newCountries.length || r.newGemeenten.length) s.push({ emoji: '🗺️', kicker: 'Nieuw ontdekt', big: r.newCountries.length ? `${r.newCountries.length} ${r.newCountries.length === 1 ? 'land' : 'landen'}` : `${r.newGemeenten.length} gemeenten`, text: r.newCountries.length ? `${r.newCountries.slice(0, 4).join(', ')}${r.newGemeenten.length ? ` · en ${r.newGemeenten.length} nieuwe gemeenten` : ''}` : r.newGemeenten.slice(0, 5).join(', ') })
  if (r.earliest) s.push({ emoji: '🌅', kicker: 'Vroege vogel', big: new Date(r.earliest.start).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }), text: `Je vroegste vertrek, op ${date(r.earliest.start)}` })
  if (r.badges.length) s.push({ emoji: '🏅', kicker: 'Badges behaald', big: `${r.badges.length}`, text: r.badges.slice(0, 3).map((b) => `${b.icon} ${b.title}`).join(' · ') })
  if (r.vsLastYear !== undefined) s.push({ emoji: r.vsLastYear >= 0 ? '📈' : '📉', kicker: `Vergeleken met ${r.year - 1}`, big: `${r.vsLastYear >= 0 ? '+' : ''}${fmt0(r.vsLastYear)}%`, text: r.vsLastYear >= 0 ? 'Meer kilometers dan vorig jaar' : 'Iets rustiger dan vorig jaar' })
  s.push({ emoji: '✨', kicker: `Dat was ${r.year}`, big: 'Op naar meer!', text: 'Bewaar of deel je jaar als afbeelding' })
  return s.map((x, i) => ({ ...x, bg: BGS[i % BGS.length] }))
}

/** Tekent een overzichtsafbeelding (1080×1920, formaat voor verhalen) om te bewaren of te delen. */
async function renderImage(r: YearReview): Promise<Blob | null> {
  const W = 1080, H = 1920
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, W, H)
  grad.addColorStop(0, '#1f4fd8'); grad.addColorStop(0.55, '#5b3fbf'); grad.addColorStop(1, '#d0457a')
  g.fillStyle = grad; g.fillRect(0, 0, W, H)
  // zachte cirkels als decoratie
  g.globalAlpha = 0.12; g.fillStyle = '#fff'
  for (const [x, y, rad] of [[900, 220, 260], [120, 1500, 340], [980, 1700, 180]]) { g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill() }
  g.globalAlpha = 1
  const font = (w: number, s: number) => `${w} ${s}px Inter, system-ui, -apple-system, Segoe UI, sans-serif`
  g.fillStyle = '#fff'; g.textBaseline = 'top'
  g.font = font(600, 44); g.fillText('🗺️ Mijn Reizen', 80, 100)
  g.font = font(800, 150); g.fillText(String(r.year), 80, 170)
  const rows: [string, string, string][] = [
    ['🌍', km(r.km), 'afgelegd'],
    ['📅', `${fmt0(r.activeDays)} dagen`, `onderweg · ${fmt0(r.trips)} ritten`],
    ...(r.modes[0] ? [[MODES[r.modes[0][0]].emoji, MODES[r.modes[0][0]].label, `favoriet · ${km(r.modes[0][1])}`] as [string, string, string]] : []),
    ...(r.longest ? [['🏆', km(r.longest.distanceM / 1000), 'langste rit'] as [string, string, string]] : []),
    ...(r.busiestMonth ? [['🔥', monthName(r.busiestMonth.month), 'drukste maand'] as [string, string, string]] : []),
    ...(r.journeys.length ? [['🧳', `${r.journeys.length} ${r.journeys.length === 1 ? 'reis' : 'reizen'}`, `${fmt0(r.journeys.reduce((a, j) => a + j.days.length, 0))} dagen op pad`] as [string, string, string]] : []),
    ...(r.newCountries.length ? [['🗺️', `${r.newCountries.length} nieuwe landen`, r.newCountries.slice(0, 3).join(', ')] as [string, string, string]] : r.newGemeenten.length ? [['🏘️', `${r.newGemeenten.length} gemeenten`, 'nieuw ontdekt'] as [string, string, string]] : []),
    ...(r.badges.length ? [['🏅', `${r.badges.length} badges`, 'behaald'] as [string, string, string]] : []),
  ]
  let y = 440
  for (const [e, big, small] of rows.slice(0, 8)) {
    g.fillStyle = 'rgba(255,255,255,0.14)'
    g.beginPath(); g.roundRect(70, y, W - 140, 150, 28); g.fill()
    g.fillStyle = '#fff'
    g.font = font(400, 70); g.fillText(e, 100, y + 38)
    g.font = font(800, 64); g.fillText(big, 210, y + 22)
    g.font = font(500, 34); g.globalAlpha = 0.85; g.fillText(small.length > 42 ? small.slice(0, 41) + '…' : small, 212, y + 96); g.globalAlpha = 1
    y += 175
  }
  g.font = font(500, 30); g.globalAlpha = 0.7; g.fillText('Gemaakt met Mijn Reizen · alles bleef op mijn eigen apparaat', 80, H - 90); g.globalAlpha = 1
  return new Promise((res) => c.toBlob(res, 'image/png'))
}

export function Wrapped({ allTrips, dataVersion, year, onClose }: { allTrips: Trip[]; dataVersion: number; year: number; onClose: () => void }) {
  const { data } = useAchievementData(allTrips, dataVersion)
  const [visits, setVisits] = useState<Visit[]>([])
  useEffect(() => { db.visits.toArray().then((v) => setVisits(v as Visit[])) }, [dataVersion])
  const review = useMemo(() => {
    const achievements = data ? computeAchievements({ trips: allTrips, regions: data.regions, tiles: data.tiles }) : []
    const home = data?.extremes.home ?? guessHome(allTrips, data?.points)
    const journeys = detectJourneys(allTrips, visits, home, [], data?.points)
    return yearReview(allTrips, year, { regions: data?.regions, achievements, journeys })
  }, [allTrips, year, data, visits])
  const slides = useMemo(() => slidesFor(review), [review])
  const [i, setI] = useState(0)
  const [busy, setBusy] = useState(false)
  const last = i === slides.length - 1

  const next = useCallback(() => setI((n) => Math.min(slides.length - 1, n + 1)), [slides.length])
  const prev = useCallback(() => setI((n) => Math.max(0, n - 1)), [])
  // Automatisch verder na een paar seconden, behalve op de laatste
  useEffect(() => {
    if (last) { confetti(180); return }
    const t = setTimeout(next, 5000)
    return () => clearTimeout(t)
  }, [i, last, next])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') prev() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [next, prev, onClose])

  const save = async (share: boolean) => {
    setBusy(true)
    try {
      const blob = await renderImage(review)
      if (!blob) return
      const file = new File([blob], `mijn-reizen-${year}.png`, { type: 'image/png' })
      if (share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `Mijn ${year} in reizen` }).catch(() => {})
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob); a.download = file.name; a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
      }
    } finally { setBusy(false) }
  }

  const s = slides[i]
  return (
    <div className="wrapped" style={{ background: `linear-gradient(160deg, ${s.bg[0]}, ${s.bg[1]})` }} role="dialog" aria-label={`Jouw ${year} in beeld`}>
      <div className="wrapped-bars">
        {slides.map((_, n) => <span key={n} className={n < i ? 'done' : n === i ? 'now' : ''} />)}
      </div>
      <button className="wrapped-close" onClick={onClose} aria-label="Sluiten">✕</button>
      <div className="wrapped-tap left" onClick={prev} />
      <div className="wrapped-tap right" onClick={next} />
      <div className="wrapped-slide" key={i}>
        <div className="wrapped-emoji">{s.emoji}</div>
        <div className="wrapped-kicker">{s.kicker}</div>
        <div className="wrapped-big">{s.big}</div>
        <div className="wrapped-text">{s.text}</div>
        {last && (
          <div className="wrapped-actions">
            <button disabled={busy} onClick={() => save(false)}>⬇️ Afbeelding opslaan</button>
            {'share' in navigator && <button disabled={busy} onClick={() => save(true)}>📤 Delen</button>}
            <button onClick={() => setI(0)}>↺ Opnieuw</button>
          </div>
        )}
      </div>
    </div>
  )
}

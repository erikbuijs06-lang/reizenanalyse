/**
 * Een zoekterm als datum of periode lezen: "2025", "juli 2025", "jul", "12 juli 2025", "12-7-2025",
 * "2025-07-12", "zomer 2024", "kerst 2023". Zonder jaar: de laatste keer dat het was (vóór `now`).
 */
const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']
const SEASONS: Record<string, [number, number, number, number]> = {
  // [startmaand, startdag, eindmaand, einddag] (maanden 0-11; winter loopt door in het volgende jaar)
  lente: [2, 21, 5, 20], voorjaar: [2, 21, 5, 20], zomer: [5, 21, 8, 22], herfst: [8, 23, 11, 20], najaar: [8, 23, 11, 20],
  winter: [11, 21, 2, 20], kerst: [11, 24, 11, 26], oudjaar: [11, 31, 11, 31], 'oud en nieuw': [11, 31, 0, 1],
}
export interface DateRange { from: number; to: number; label: string; kind: 'dag' | 'maand' | 'jaar' | 'periode' }

const monthOf = (w: string) => {
  if (w.length < 3) return -1
  return MONTHS.findIndex((m) => m.startsWith(w) || (w === 'mrt' && m === 'maart'))
}
const end = (y: number, m: number, d: number) => new Date(y, m, d, 23, 59, 59, 999).getTime()
const fmt = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleDateString('nl-NL', o)

export function parseDateQuery(raw: string, now = Date.now()): DateRange | null {
  const q = raw.trim().toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ')
  const today = new Date(now)
  const yNow = today.getFullYear()
  // Zonder jaar: het laatste jaar waarin die datum al geweest is
  const lastYear = (m: number, d = 1) => (new Date(yNow, m, d).getTime() <= now ? yNow : yNow - 1)
  const day = (y: number, m: number, d: number): DateRange | null => {
    const t = new Date(y, m, d)
    if (t.getMonth() !== m || t.getDate() !== d) return null
    return { from: t.getTime(), to: end(y, m, d), label: fmt(t.getTime(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), kind: 'dag' }
  }
  let m: RegExpMatchArray | null
  if ((m = q.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return day(+m[1], +m[2] - 1, +m[3])
  if ((m = q.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{2}|\d{4}))?$/))) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : lastYear(+m[2] - 1, +m[1])
    return day(y, +m[2] - 1, +m[1])
  }
  if ((m = q.match(/^(\d{4})$/)) && +m[1] > 1900 && +m[1] <= yNow + 1) {
    const y = +m[1]
    return { from: new Date(y, 0, 1).getTime(), to: end(y, 11, 31), label: String(y), kind: 'jaar' }
  }
  if ((m = q.match(/^(\d{1,2}) ([a-z]+)(?: (\d{4}))?$/))) {
    const mo = monthOf(m[2])
    if (mo >= 0) return day(m[3] ? +m[3] : lastYear(mo, +m[1]), mo, +m[1])
  }
  if ((m = q.match(/^([a-z]+)(?: (\d{4}))?$/))) {
    const mo = monthOf(m[1])
    if (mo >= 0) {
      const y = m[2] ? +m[2] : lastYear(mo)
      return { from: new Date(y, mo, 1).getTime(), to: end(y, mo + 1, 0), label: `${MONTHS[mo]} ${y}`, kind: 'maand' }
    }
  }
  if ((m = q.match(/^([a-z ]+?)(?: (\d{4}))?$/)) && SEASONS[m[1]]) {
    const [sm, sd, em, ed] = SEASONS[m[1]]
    const wraps = em < sm
    const y = m[2] ? +m[2] : lastYear(sm, sd)
    return { from: new Date(y, sm, sd).getTime(), to: end(wraps ? y + 1 : y, em, ed), label: `${m[1]} ${y}`, kind: 'periode' }
  }
  return null
}

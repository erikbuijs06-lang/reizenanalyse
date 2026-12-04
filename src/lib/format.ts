const nf0 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 })
const nf1 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 })
const nf2 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 })

export const fmt0 = (n: number) => nf0.format(n)
export const fmt1 = (n: number) => nf1.format(n)
export const fmt2 = (n: number) => nf2.format(n)
export const km = (n: number) => `${n >= 100 ? fmt0(n) : fmt1(n)} km`

export function duration(seconds: number) {
  const h = Math.floor(seconds / 3600)
  const m = Math.round((seconds % 3600) / 60)
  return h > 0 ? `${h}u ${String(m).padStart(2, '0')}m` : `${m} min`
}

export const date = (ms: number) =>
  new Date(ms).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })

export const kmh = (ms: number) => `${fmt1(ms * 3.6)} km/u`

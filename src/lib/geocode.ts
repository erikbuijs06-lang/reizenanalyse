/**
 * Adressen en plaatsnamen opzoeken met Nominatim (OpenStreetMap). Gebruiksregels: hoogstens één verzoek per
 * seconde; resultaten worden bewaard zodat hetzelfde adres maar één keer wordt opgezocht.
 * Privacy: de zoektekst (bijv. "Stationsplein, Utrecht") gaat naar nominatim.openstreetmap.org.
 */
const CACHE_KEY = 'mijn-reizen:geocode'
let cache: Record<string, [number, number] | null> | null = null
const load = () => (cache ??= JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, [number, number] | null>)
const save = () => localStorage.setItem(CACHE_KEY, JSON.stringify(cache))

let last = 0
const wait = async () => {
  const d = last + 1100 - Date.now()
  if (d > 0) await new Promise((r) => setTimeout(r, d))
  last = Date.now()
}

/** Zoekt een adres/plaats op; `near` (lng,lat) geeft de voorkeur aan resultaten in die buurt. */
export async function geocode(text: string, near?: [number, number], fetcher: typeof fetch = fetch): Promise<[number, number] | undefined> {
  const key = text.trim().toLowerCase()
  if (!key) return undefined
  const c = load()
  if (key in c) return c[key] ?? undefined
  await wait()
  const params = new URLSearchParams({ format: 'jsonv2', limit: '1', q: text, 'accept-language': 'nl' })
  if (near) {
    const [x, y] = near, d = 0.6
    params.set('viewbox', `${x - d},${y + d},${x + d},${y - d}`)
  }
  const res = await fetcher(`https://nominatim.openstreetmap.org/search?${params}`)
  if (!res.ok) throw new Error('Adreszoeker niet bereikbaar')
  const hit = ((await res.json()) as { lat: string; lon: string }[])[0]
  const result: [number, number] | null = hit ? [Number(hit.lon), Number(hit.lat)] : null
  c[key] = result
  save()
  return result ?? undefined
}

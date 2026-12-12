/**
 * Schets van een reis voor als er geen foto's zijn: alle plekken als stipjes, de dagen verbonden in volgorde
 * en het verste punt gemarkeerd. Zonder ondergrond, als een kaartje uit een reisdagboek.
 */
export function RouteSketch({ points, days, far, className }: {
  points: { lat: number; lng: number }[]
  days: { lat: number; lng: number }[]
  far?: { lat: number; lng: number }
  className?: string
}) {
  const all = [...points, ...days]
  if (!all.length) return <div className={`route-sketch ${className ?? ''}`} />
  // Inzoomen op waar je echt was: de heen- en terugreis (een paar punten ver weg) niet laten bepalen hoe groot alles is
  const q = (v: number[], f: number) => { const a = [...v].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.round(f * (a.length - 1))))] }
  const lats = all.map((p) => p.lat), lngs = all.map((p) => p.lng)
  let y0 = q(lats, 0.08), y1 = q(lats, 0.92), x0 = q(lngs, 0.08), x1 = q(lngs, 0.92)
  const my = Math.max((y1 - y0) * 0.25, 0.02), mx = Math.max((x1 - x0) * 0.25, 0.02)
  y0 -= my; y1 += my; x0 -= mx; x1 += mx
  const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180)
  const W = 400, H = 300, pad = 20
  const w = Math.max((x1 - x0) * k, 0.01), h = Math.max(y1 - y0, 0.01)
  const s = Math.min((W - 2 * pad) / w, (H - 2 * pad) / h)
  const ox = (W - w * s) / 2, oy = (H - h * s) / 2
  const pt = (p: { lat: number; lng: number }): [number, number] => [ox + (p.lng - x0) * k * s, oy + (y1 - p.lat) * s]
  // Niet duizenden stipjes tekenen: een raster van 4 px is genoeg
  const seen = new Set<string>()
  const dots: [number, number][] = []
  for (const p of points) { const [x, y] = pt(p); if (x < -10 || y < -10 || x > W + 10 || y > H + 10) continue; const key = `${Math.round(x / 4)},${Math.round(y / 4)}`; if (!seen.has(key)) { seen.add(key); dots.push([x, y]) } }
  const path = days.map((d, i) => `${i ? 'L' : 'M'}${pt(d).map((v) => v.toFixed(1)).join(',')}`).join('')
  const f = far ? pt(far) : undefined
  return (
    <svg className={`route-sketch ${className ?? ''}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <pattern id="sketch-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" className="sketch-grid" /></pattern>
      </defs>
      <rect width={W} height={H} fill="url(#sketch-grid)" />
      {dots.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.6} className="sketch-dot" />)}
      {days.length > 1 && <path d={path} className="sketch-path" />}
      {f && <circle cx={f[0]} cy={f[1]} r={6} className="sketch-far" />}
    </svg>
  )
}

import { useEffect, useRef, useState } from 'react'

/**
 * Een beeld om in rond te kijken. Een 360°-panorama (equirectangulair) kun je met slepen draaien en met
 * scrollen of de knoppen in- en uitzoomen; een gewone foto staat zo groot mogelijk, nooit afgesneden.
 * Laadt het beeld niet, dan zeggen we dat (in plaats van een zwart vlak).
 */
export function PanoView({ src, pano, alt, onSkip }: { src?: string; pano: boolean; alt: string; onSkip?: () => void }) {
  const [x, setX] = useState(0)
  const [zoom, setZoom] = useState(1.6)
  const [state, setState] = useState<'loading' | 'ok' | 'error'>(src ? 'loading' : 'error')
  const drag = useRef<{ x0: number; start: number } | null>(null)
  useEffect(() => {
    if (!src) return
    let ok = true
    const im = new Image()
    im.onload = () => { if (ok) setState('ok') }
    im.onerror = () => { if (ok) setState('error') }
    im.src = src
    const t = setTimeout(() => { if (ok) setState((s) => (s === 'loading' ? 'error' : s)) }, 20000)
    return () => { ok = false; clearTimeout(t) }
  }, [src])

  if (state !== 'ok') {
    return (
      <div className="pano pano-state">
        {state === 'loading'
          ? <><span className="spinner" aria-hidden /> Beeld laden…</>
          : <><p>Dit beeld wil niet laden.</p>{onSkip && <button className="btn-primary" onClick={onSkip}>Ronde overslaan</button>}</>}
      </div>
    )
  }
  if (!pano) {
    return (
      <div className="pano flat">
        <div className="pano-bg" style={{ backgroundImage: `url(${src})` }} />
        <img src={src} alt={alt} draggable={false} />
      </div>
    )
  }
  return (
    <div className="pano sphere"
      style={{ backgroundImage: `url(${src})`, backgroundSize: `auto ${zoom * 100}%`, backgroundPosition: `${x}px 50%` }}
      onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x0: e.clientX, start: x } }}
      onPointerMove={(e) => { if (drag.current) setX(drag.current.start + (e.clientX - drag.current.x0)) }}
      onPointerUp={() => { drag.current = null }}
      onPointerCancel={() => { drag.current = null }}
      onWheel={(e) => setZoom((z) => Math.min(3.5, Math.max(1.1, z - e.deltaY * 0.0015)))}
      role="img" aria-label={`${alt} (sleep om rond te kijken)`}>
      <div className="pano-tools">
        <button onPointerDown={(e) => e.stopPropagation()} onClick={() => setZoom((z) => Math.min(3.5, z + 0.4))} aria-label="Inzoomen">＋</button>
        <button onPointerDown={(e) => e.stopPropagation()} onClick={() => setZoom((z) => Math.max(1.1, z - 0.4))} aria-label="Uitzoomen">−</button>
      </div>
      <div className="pano-hint">↔ Sleep om rond te kijken</div>
    </div>
  )
}

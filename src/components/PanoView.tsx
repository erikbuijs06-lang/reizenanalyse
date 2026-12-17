import { useRef, useState } from 'react'

/**
 * Een beeld om in rond te kijken. Een 360°-panorama (equirectangulair) kun je met slepen draaien en met
 * scrollen of de knoppen in- en uitzoomen; een gewone foto staat zo groot mogelijk, nooit afgesneden.
 */
export function PanoView({ src, pano, alt }: { src: string; pano: boolean; alt: string }) {
  const [x, setX] = useState(0)
  const [zoom, setZoom] = useState(1.6)
  const drag = useRef<{ x0: number; start: number } | null>(null)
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
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x0: e.clientX, start: x } }}
      onPointerMove={(e) => { if (drag.current) setX(drag.current.start + (e.clientX - drag.current.x0)) }}
      onPointerUp={() => { drag.current = null }}
      onWheel={(e) => setZoom((z) => Math.min(3.5, Math.max(1.1, z - e.deltaY * 0.0015)))}
      role="img" aria-label={`${alt} (sleep om rond te kijken)`}>
      <div className="pano-tools">
        <button onClick={() => setZoom((z) => Math.min(3.5, z + 0.4))} aria-label="Inzoomen">＋</button>
        <button onClick={() => setZoom((z) => Math.max(1.1, z - 0.4))} aria-label="Uitzoomen">−</button>
      </div>
      <div className="pano-hint">↔ Sleep om rond te kijken</div>
    </div>
  )
}

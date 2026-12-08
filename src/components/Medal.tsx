import type { Tier } from '../achievements/tiers'

// Kleuren per medaille: licht, midden, donker (voor het verloop) en het lint
const COLORS: Record<Tier | 'locked', [string, string, string, string]> = {
  bronze: ['#f3c79b', '#c8814a', '#8a4f24', '#c0392b'],
  silver: ['#ffffff', '#c3cad3', '#7d8794', '#2e6fd8'],
  gold: ['#fff4b0', '#f2c230', '#a8780b', '#d63031'],
  platinum: ['#ffffff', '#b9e6f2', '#5aa6bd', '#6c5ce7'],
  diamond: ['#ffffff', '#e3d4ff', '#8f62e8', '#2d3436'],
  locked: ['#eeeeee', '#cfcfcf', '#a0a0a0', '#bdbdbd'],
}

/** Een medaille met lint, in SVG; het pictogram van de badge staat in het midden. */
export function Medal({ icon, tier, locked, size = 56 }: { icon: string; tier: Tier; locked?: boolean; size?: number }) {
  const [light, mid, dark, ribbon] = COLORS[locked ? 'locked' : tier]
  const id = `m-${locked ? 'locked' : tier}`
  return (
    <svg width={size} height={size * 1.15} viewBox="0 0 100 115" aria-hidden className="medal">
      <defs>
        <radialGradient id={`${id}-g`} cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor={light} />
          <stop offset="55%" stopColor={mid} />
          <stop offset="100%" stopColor={dark} />
        </radialGradient>
        <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.7" />
          <stop offset="45%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* lint */}
      <path d="M30 0 L48 0 L56 38 L40 44 Z" fill={ribbon} opacity={locked ? 0.5 : 0.95} />
      <path d="M70 0 L52 0 L44 38 L60 44 Z" fill={ribbon} opacity={locked ? 0.4 : 0.75} />
      {/* medaille */}
      <circle cx="50" cy="70" r="40" fill={`url(#${id}-g)`} />
      <circle cx="50" cy="70" r="33" fill="none" stroke={dark} strokeOpacity="0.45" strokeWidth="2.5" />
      <circle cx="50" cy="70" r="40" fill={`url(#${id}-shine)`} />
      {(tier === 'platinum' || tier === 'diamond') && !locked && (
        <g fill="#fff" opacity="0.9">
          <path d="M20 40 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2 Z" />
          <path d="M82 92 l1.5 4 l4 1.5 l-4 1.5 l-1.5 4 l-1.5 -4 l-4 -1.5 l4 -1.5 Z" />
        </g>
      )}
      <text x="50" y="72" textAnchor="middle" dominantBaseline="central" fontSize="34" style={{ filter: locked ? 'grayscale(1)' : undefined }} opacity={locked ? 0.45 : 1}>{icon}</text>
    </svg>
  )
}

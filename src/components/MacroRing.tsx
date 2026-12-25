/** The three parts of the ring (protein, carbs, fat), as in the app icon. */
const PART = 70
const TURN = 88
const WHOLE = 2 * Math.PI * 42

/** The app's loading sign: the ring's three parts fill in turn, around and around. Plain SVG and CSS. */
export function MacroRing({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" className={`macro-ring ${className}`}>
      <g transform="rotate(-80 80 80)">
        {[0, 1, 2].map((part) => (
          <circle key={`track${part}`} cx="80" cy="80" r="42" className="macro-ring-track" strokeDasharray={`${PART} ${WHOLE - PART}`} strokeDashoffset={-part * TURN} />
        ))}
        {[0, 1, 2].map((part) => (
          <circle key={part} cx="80" cy="80" r="42" className={`macro-ring-part macro-ring-${part}`} style={{ strokeDashoffset: -part * TURN }} />
        ))}
      </g>
    </svg>
  )
}

/** The app's logo: bold white "Fl" on a slate tile with a short green line under it. For sign-in screens and the side menu. */
export function AppLogo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect width="64" height="64" rx="14" fill="var(--color-ink)" />
      <text x="32" y="38" textAnchor="middle" fill="var(--color-card)" fontFamily="var(--font-sans)" fontSize="27" fontWeight="700" letterSpacing="-0.5">
        Fl
      </text>
      <rect x="22" y="45" width="20" height="4" rx="2" fill="var(--color-accent-bright)" />
    </svg>
  )
}

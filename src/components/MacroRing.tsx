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

/** The app's logo: the macro ring in the main blue on pale blue. For sign-in screens and the side menu. */
export function AppLogo({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect width="160" height="160" rx="44" fill="var(--g-blue)" />
      <circle cx="80" cy="80" r="42" fill="none" stroke="var(--g-main)" strokeWidth="14" strokeLinecap="round" strokeDasharray="70 18" transform="rotate(-80 80 80)" />
      <circle cx="80" cy="80" r="10" fill="var(--g-blue-ink)" />
    </svg>
  )
}

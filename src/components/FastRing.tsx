import { useEffect, useState, type ReactNode } from 'react'

/** The time now, moved on at each new minute, so a fast's clock stays right while a screen is open. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    let timer: number
    const tick = () => {
      setNow(Date.now())
      timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50)
    }
    timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50)
    // Back from the background, catch up at once.
    const back = () => document.visibilityState === 'visible' && setNow(Date.now())
    document.addEventListener('visibilitychange', back)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', back)
    }
  }, [])
  return now
}

/** The fast's ring: how much of the goal is done, pale green filling with forest green. Full once the goal is reached. */
export function FastRing({ share, size = 240, stroke = 18, label, children }: { share: number; size?: number; stroke?: number; label?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2 - 2
  const c = 2 * Math.PI * r
  const done = Math.min(1, Math.max(0, share))
  const mid = size / 2
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <circle cx={mid} cy={mid} r={r} fill="none" stroke="var(--color-fast-ring)" strokeWidth={stroke} />
        {done > 0 && (
          <circle
            cx={mid}
            cy={mid}
            r={r}
            fill="none"
            stroke="var(--color-fast-fill)"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${done >= 1 ? c : Math.max(0.5, c * done)} ${c}`}
            transform={`rotate(-90 ${mid} ${mid})`}
          />
        )}
        {size > 120 && (
          <>
            <circle cx={mid} cy={mid - r} r={5} fill="var(--color-card)" />
            <circle cx={mid} cy={mid + r} r={5} fill="var(--color-card)" />
          </>
        )}
      </svg>
      {children && <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 text-center">{children}</div>}
    </div>
  )
}

/** A small round-cornered label, such as "Started Sun 7:00 pm". */
export const Chip = ({ children, active = false, onClick }: { children: ReactNode; active?: boolean; onClick?: () => void }) =>
  onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} className={`rounded-full px-3 py-1.5 text-xs font-bold ${active ? 'bg-brand text-card' : 'bg-soft text-brand'}`}>
      {children}
    </button>
  ) : (
    <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${active ? 'bg-brand text-card' : 'bg-soft text-brand'}`}>{children}</span>
  )

/** An on and off switch, as in Settings. */
export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 ${on ? 'justify-end bg-accent' : 'justify-start bg-edge'}`}
    >
      <span className="size-6 rounded-full bg-card shadow-card" />
    </button>
  )
}

import { useState } from 'react'
import { ChevronRightIcon } from './icons.tsx'
import type { Entry, ProfileSettings } from '../services/db.ts'
import { EXTRAS, sumExtras } from '../services/nutrition.ts'

const KEY = 'food-log-more-nutrients-open'
const readOpen = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

const TARGET = { fiber: 'fiberTarget', sugar: 'sugarTarget', sodium: 'sodiumTarget' } as const

/** Fiber, sugar and sodium, folded away under the macros so the main card stays calm. Unknown is shown as unknown, never as zero. */
export default function MoreNutrients({ entries, settings }: { entries: Entry[]; settings: ProfileSettings }) {
  const [open, setOpen] = useState(readOpen)
  const sums = sumExtras(entries.filter((e) => !e.pending))
  const toggle = () => {
    setOpen(!open)
    try {
      localStorage.setItem(KEY, open ? '0' : '1')
    } catch {
      // Remembering is only a convenience.
    }
  }

  return (
    <div className="rounded-card border border-line bg-card px-card shadow-card">
      <button onClick={toggle} aria-expanded={open} className="flex w-full items-center justify-between py-3 text-left text-sm font-bold">
        More nutrients
        <ChevronRightIcon className={`size-4 text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="grid grid-cols-3 gap-3 pb-card" aria-label="More nutrients">
          {EXTRAS.map(({ key, label, unit }) => {
            const s = sums[key]
            const target = settings[TARGET[key]]
            const over = key !== 'fiber' && !!target && s.total > target
            return (
              <div key={key}>
                <p className="text-xs text-muted">{label}</p>
                <p className={`mt-0.5 text-title font-extrabold tabular-nums ${over ? 'text-danger' : ''}`}>
                  {s.known ? `${s.total}${unit === 'g' ? 'g' : ' mg'}` : '–'}
                </p>
                <p className="text-xs text-muted tabular-nums">
                  {target ? `of ${target} ${unit}` : 'no target'}
                  {s.unknown > 0 && s.known + s.unknown > 0 ? ` · ${s.unknown} unknown` : ''}
                </p>
                {!!target && (
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line">
                    <div className={`h-full rounded-full ${over ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${Math.min(100, (s.total / target) * 100)}%` }} />
                  </div>
                )}
              </div>
            )
          })}
          {entries.length > 0 && sums.fiber.unknown + sums.sugar.unknown + sums.sodium.unknown > 0 && (
            <p className="col-span-3 text-xs text-muted">"Unknown" means a food has no number for it, so it isn't counted as zero.</p>
          )}
        </div>
      )}
    </div>
  )
}

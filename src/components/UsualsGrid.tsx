import { useState } from 'react'
import { LinkButton, SectionTitle } from './ui.tsx'
import { PlusIcon, StarIcon } from './icons.tsx'
import type { Food, Meal } from '../services/db.ts'
import type { Shortcut } from '../services/habits.ts'
import type { Usual } from '../services/usuals.ts'

interface Props {
  usuals: Usual[]
  onLog: (food: Food) => void
  onStar: (food: Food) => void
  /** Set when foods were ordered for this time of day. */
  timedFor?: Meal
  shortcuts: Shortcut[]
  onShortcut: (shortcut: Shortcut) => void
  onHide: (shortcut: Shortcut) => void
  onManage: () => void
}

const SHOWN = 4

/** Foods I really log. Tap a card to log my usual amount; tap the star to pin it first. */
export default function UsualsGrid({ usuals, onLog, onStar, timedFor, shortcuts, onShortcut, onHide, onManage }: Props) {
  const [all, setAll] = useState(false)
  const shown = all ? usuals : usuals.slice(0, SHOWN)

  return (
    <section>
      <SectionTitle
        action={
          <span className="flex items-center gap-3">
            <LinkButton aria-label="Manage your usuals" onClick={onManage}>
              Manage
            </LinkButton>
            {usuals.length > SHOWN && <LinkButton onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'See all →'}</LinkButton>}
          </span>
        }
      >
        Your usuals
      </SectionTitle>
      {timedFor && <p className="-mt-2 mb-3 text-xs text-muted">Your {timedFor} foods first</p>}
      {!usuals.length && !shortcuts.length && <p className="text-sm text-muted">Foods you log will show up here, ready for one tap.</p>}
      {shortcuts.length > 0 && (
        <div className="mb-3 space-y-2">
          {shortcuts.map((s) => (
            <div key={s.key} className="flex items-center rounded-control border border-line bg-card shadow-card">
              <button onClick={() => onShortcut(s)} aria-label={`Log shortcut ${s.name}`} className="flex min-w-0 flex-1 items-center gap-2 p-3 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{s.name}</span>
                  <span className="block truncate text-xs text-muted tabular-nums">
                    {s.calories} kcal · {s.detail}
                  </span>
                </span>
                <PlusIcon className="size-4 shrink-0 text-brand" />
              </button>
              <button onClick={() => onHide(s)} aria-label={`Remove suggestion ${s.name}`} className="shrink-0 py-3 pr-3 pl-1 text-lg leading-none text-muted">
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {shown.map(({ food, grams, calories }) => (
          <div key={food.id} className="relative min-w-0 rounded-control border border-line bg-card shadow-card">
            <button onClick={() => onLog(food)} aria-label={`Log ${food.name}`} className="w-full p-3 text-left">
              <span className="block truncate pr-7 text-sm font-bold">{food.name}</span>
              <span className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                <span className="truncate tabular-nums">
                  {calories} kcal · {grams} g
                </span>
                <PlusIcon className="size-4 shrink-0 text-brand" />
              </span>
            </button>
            <button
              onClick={() => onStar(food)}
              aria-label={food.favorite ? `Unpin ${food.name}` : `Pin ${food.name}`}
              aria-pressed={!!food.favorite}
              className={`absolute top-1.5 right-1.5 p-1.5 ${food.favorite ? 'text-brand' : 'text-muted'}`}
            >
              <StarIcon filled={food.favorite} className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

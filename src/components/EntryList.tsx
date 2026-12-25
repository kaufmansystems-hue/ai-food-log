import LoadingWords from './LoadingWords.tsx'
import { useRef, useState } from 'react'
import { Button } from './ui.tsx'
import { BreakfastIcon, CheckIcon, DinnerIcon, LunchIcon, PlusIcon, SnackIcon, TrashIcon } from './icons.tsx'
import { MEALS, type Entry, type Meal } from '../services/db.ts'
import { useDesktop } from '../services/desktop.ts'
import { formatTime, timeOfEntry } from '../services/mealTimes.ts'
import { sumMacros } from '../services/nutrition.ts'

interface Props {
  entries: Entry[]
  onEdit: (entry: Entry) => void
  onDelete: (entry: Entry) => void
  onSaveMeal: (meal: Meal, items: Entry[]) => void
  /** Add a food straight into this meal. */
  onAddFood?: (meal: Meal) => void
  /** Ticking foods to change several at once. */
  selected?: Set<string>
  onToggle?: (entry: Entry) => void
}

const MEAL_LABEL: Record<Meal, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snacks',
}

/** The same meal always gets the same color and picture. The names are written out so Tailwind keeps them. */
const MEAL_LOOK: Record<Meal, { surface: string; Icon: typeof SnackIcon }> = {
  breakfast: { surface: 'on-yellow', Icon: BreakfastIcon },
  lunch: { surface: 'on-green', Icon: LunchIcon },
  dinner: { surface: 'on-teal', Icon: DinnerIcon },
  snack: { surface: 'on-purple', Icon: SnackIcon },
}

const OPEN_KEY = 'food-log-meals-open'
/** Which meals are open to show each food. Remembered on this device. */
const readOpen = (): Meal[] => {
  try {
    return MEALS.filter((m) => (localStorage.getItem(OPEN_KEY) ?? '').split(',').includes(m))
  } catch {
    return []
  }
}

/** The day's food: one colored block a meal, which opens to show its foods. On a computer they are always open. */
export default function EntryList({ entries, onEdit, onDelete, onSaveMeal, onAddFood, selected, onToggle }: Props) {
  const selecting = !!selected && !!onToggle
  const desktop = useDesktop()
  const [open, setOpen] = useState(readOpen)
  const toggle = (meal: Meal) => {
    const next = open.includes(meal) ? open.filter((m) => m !== meal) : [...open, meal]
    setOpen(next)
    try {
      localStorage.setItem(OPEN_KEY, next.join(','))
    } catch {
      // Remembering is only a convenience.
    }
  }
  const empty = MEALS.filter((m) => !entries.some((e) => e.meal === m))
  return (
    <div className="space-y-2">
      {!entries.length && <p className="py-3 text-base text-muted">Nothing logged yet. Tap Log food and say what you ate.</p>}
      {MEALS.map((meal) => {
        const items = entries.filter((e) => e.meal === meal).sort((a, b) => timeOfEntry(a).localeCompare(timeOfEntry(b)))
        if (!items.length) return null
        const saveable = items.filter((e) => !e.pending)
        const { surface, Icon } = MEAL_LOOK[meal]
        const shown = desktop || selecting || open.includes(meal)
        const head = (
          <>
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-soft text-(--g-text)">
              <Icon filled />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-name font-medium">{MEAL_LABEL[meal]}</span>
              <span className="block truncate text-sm">
                {sumMacros(items).calories.toLocaleString()} cal{shown ? '' : `, ${items.map((e) => e.name.split(',')[0]).join(', ')}`}
              </span>
            </span>
            <span className="shrink-0 self-start pt-1.5 text-xs">{formatTime(timeOfEntry(items[0]))}</span>
          </>
        )
        return (
          <section key={meal} aria-label={MEAL_LABEL[meal]} className={`${surface} overflow-hidden rounded-card bg-card text-ink`}>
            {desktop || selecting ? (
              <div className="flex min-h-18 items-center gap-3 px-4 py-3">{head}</div>
            ) : (
              <button onClick={() => toggle(meal)} aria-expanded={shown} aria-label={`${MEAL_LABEL[meal]}, ${shown ? 'hide' : 'show'} foods`} className="flex min-h-18 w-full items-center gap-3 px-4 py-3 text-left">
                {head}
              </button>
            )}
            {shown && (
              <>
                <ul>
                  {items.map((e) =>
                    selecting ? (
                      <li key={e.id}>
                        <SelectRow entry={e} ticked={selected!.has(e.id!)} onTap={() => onToggle!(e)} />
                      </li>
                    ) : desktop ? (
                      <li key={e.id} className="flex items-center bg-card">
                        <div className="min-w-0 flex-1">
                          <EntryRow entry={e} onTap={() => onEdit(e)} />
                        </div>
                        {!e.pending && (
                          <button onClick={() => onDelete(e)} aria-label={`Delete ${e.name}`} className="mr-2 flex size-11 shrink-0 items-center justify-center rounded-full">
                            <TrashIcon className="size-5" />
                          </button>
                        )}
                      </li>
                    ) : (
                      <SwipeRow key={e.id} onDelete={() => onDelete(e)}>
                        <EntryRow entry={e} onTap={() => onEdit(e)} />
                      </SwipeRow>
                    ),
                  )}
                </ul>
                {!selecting && (
                  <div className="flex gap-2 px-4 pt-1 pb-4">
                    {onAddFood && (
                      <Button variant="soft" size="md" onClick={() => onAddFood(meal)} aria-label={`Add food to ${MEAL_LABEL[meal]}`}>
                        <PlusIcon className="size-5 shrink-0" />
                        Add food
                      </Button>
                    )}
                    {saveable.length > 0 && (
                      <Button variant="soft" size="md" onClick={() => onSaveMeal(meal, saveable)}>
                        Save as meal
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        )
      })}
      {onAddFood && !selecting && empty.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {empty.map((meal) => (
            <Button key={meal} variant="soft" size="md" onClick={() => onAddFood(meal)} aria-label={`Add food to ${MEAL_LABEL[meal]}`}>
              <PlusIcon className="size-5 shrink-0" />
              {MEAL_LABEL[meal]}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

function EntryRow({ entry, onTap }: { entry: Entry; onTap: () => void }) {
  return (
    <button
      onClick={entry.pending ? undefined : onTap}
      className="flex w-full items-center justify-between bg-card px-4 py-3 text-left"
    >
      <div className="min-w-0">
        <div className={`truncate font-medium ${entry.pending ? 'animate-pulse text-muted' : ''}`}>
          {entry.estimate && (
            <span className="mr-1.5 rounded bg-warn-soft px-1 py-0.5 align-middle text-xs font-bold text-warn">EST</span>
          )}
          {entry.name}
        </div>
        <div className="truncate text-xs text-muted">
          {entry.pending ? <LoadingWords label="Estimating" variant="inline" /> : `${formatTime(timeOfEntry(entry))}, ${entry.grams} g, P ${entry.protein}, C ${entry.carbs}, F ${entry.fat}`}
        </div>
      </div>
      <div className="ml-3 shrink-0 font-bold tabular-nums">{entry.pending ? '…' : entry.calories}</div>
    </button>
  )
}

const THRESHOLD = 90

function SwipeRow({ children, onDelete }: { children: React.ReactNode; onDelete: () => void }) {
  const [dx, setDx] = useState(0)
  const start = useRef<{ x: number; y: number; locked: boolean } | null>(null)
  const swiped = useRef(false)

  const onPointerDown = (e: React.PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY, locked: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current
    if (!s) return
    const mx = e.clientX - s.x
    const my = e.clientY - s.y
    if (!s.locked && Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) {
      s.locked = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    if (s.locked) setDx(Math.min(0, mx))
  }
  const end = () => {
    const wasLocked = start.current?.locked
    swiped.current = !!wasLocked
    start.current = null
    if (wasLocked && dx < -THRESHOLD) onDelete()
    setDx(0)
  }

  return (
    <li className="relative overflow-hidden bg-danger">
      <span className="absolute inset-y-0 right-4 flex items-center text-sm font-medium text-on-danger">Delete</span>
      <div
        className="relative touch-pan-y"
        style={{ transform: `translateX(${dx}px)`, transition: start.current ? 'none' : 'transform 150ms' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onClickCapture={(e) => {
          if (swiped.current) e.stopPropagation()
          swiped.current = false
        }}
      >
        {children}
      </div>
    </li>
  )
}

function SelectRow({ entry, ticked, onTap }: { entry: Entry; ticked: boolean; onTap: () => void }) {
  return (
    <button
      role="checkbox"
      aria-checked={ticked}
      aria-label={`Select ${entry.name}`}
      disabled={entry.pending}
      onClick={onTap}
      className={`flex w-full items-center gap-3 px-4 py-3 text-left bg-card`}
    >
      <span className={`flex size-5 shrink-0 items-center justify-center rounded-md border-2 border-ink ${ticked ? 'bg-ink text-card' : ''}`}>{ticked && <CheckIcon className="size-4" />}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{entry.name}</span>
        <span className="block truncate text-xs text-muted">
          {formatTime(timeOfEntry(entry))}, {entry.grams} g
        </span>
      </span>
      <span className="shrink-0 font-bold tabular-nums">{entry.calories}</span>
    </button>
  )
}

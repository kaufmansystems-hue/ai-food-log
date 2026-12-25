import LoadingWords from './LoadingWords.tsx'
import { useRef, useState } from 'react'
import { Button, Card } from './ui.tsx'
import { PlusIcon } from './icons.tsx'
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

export default function EntryList({ entries, onEdit, onDelete, onSaveMeal, onAddFood, selected, onToggle }: Props) {
  const selecting = !!selected && !!onToggle
  const desktop = useDesktop()
  if (!entries.length && !onAddFood) {
    return <p className="py-6 text-center text-sm text-muted">Nothing logged yet. Type what you ate above.</p>
  }
  return (
    <div className="space-y-4">
      {!entries.length && <p className="pt-2 text-center text-sm text-muted">Nothing logged yet. Type what you ate above, or add a food to a meal.</p>}
      {MEALS.map((meal) => {
        const items = entries.filter((e) => e.meal === meal).sort((a, b) => timeOfEntry(a).localeCompare(timeOfEntry(b)))
        if (!items.length && !onAddFood) return null
        const saveable = items.filter((e) => !e.pending)
        return (
          <section key={meal}>
            <div className="flex items-center justify-between pb-2">
              <h2 className="text-eyebrow font-bold uppercase tracking-wider text-muted">{MEAL_LABEL[meal]}</h2>
              <div className="flex items-center gap-3 text-xs text-muted">
                {saveable.length > 0 && !selecting && (
                  <Button variant="soft" size="sm" onClick={() => onSaveMeal(meal, saveable)}>
                    Save as meal
                  </Button>
                )}
                {items.length > 0 && <span className="font-semibold uppercase tabular-nums tracking-wide">{sumMacros(items).calories} kcal</span>}
              </div>
            </div>
            <Card className="overflow-hidden">
              <ul className="divide-y divide-line">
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
                        <button onClick={() => onDelete(e)} aria-label={`Delete ${e.name}`} className="shrink-0 py-3 pr-4 pl-1 text-sm font-bold text-danger">
                          Delete
                        </button>
                      )}
                    </li>
                  ) : (
                    <SwipeRow key={e.id} onDelete={() => onDelete(e)}>
                      <EntryRow entry={e} onTap={() => onEdit(e)} />
                    </SwipeRow>
                  ),
                )}
                {onAddFood && !selecting && (
                  <li>
                    <button
                      onClick={() => onAddFood(meal)}
                      aria-label={`Add food to ${MEAL_LABEL[meal]}`}
                      className="flex w-full items-center gap-2 bg-card px-4 py-3 text-left text-sm font-bold text-brand"
                    >
                      <PlusIcon className="size-4 shrink-0" />
                      Add food
                    </button>
                  </li>
                )}
              </ul>
            </Card>
          </section>
        )
      })}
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
            <span className="mr-1.5 rounded bg-warn-soft px-1 py-0.5 align-middle text-[10px] font-bold text-warn">EST</span>
          )}
          {entry.name}
        </div>
        <div className="truncate text-xs text-muted">
          {entry.pending ? <LoadingWords label="Estimating" variant="inline" /> : `${formatTime(timeOfEntry(entry))} · ${entry.grams} g · P ${entry.protein} · C ${entry.carbs} · F ${entry.fat}`}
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
      <span className="absolute inset-y-0 right-4 flex items-center text-sm font-medium text-card">Delete</span>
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
      className={`flex w-full items-center gap-3 px-4 py-3 text-left ${ticked ? 'bg-soft' : 'bg-card'}`}
    >
      <span className={`flex size-5 shrink-0 items-center justify-center rounded-md border-2 text-xs font-bold ${ticked ? 'border-accent bg-accent text-card' : 'border-edge bg-card'}`}>{ticked ? '✓' : ''}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{entry.name}</span>
        <span className="block truncate text-xs text-muted">
          {formatTime(timeOfEntry(entry))} · {entry.grams} g
        </span>
      </span>
      <span className="shrink-0 font-bold tabular-nums">{entry.calories}</span>
    </button>
  )
}

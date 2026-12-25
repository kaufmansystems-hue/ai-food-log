import { useState } from 'react'
import ReviewItemSheet from './ReviewItemSheet.tsx'
import { Button, inputClass } from './ui.tsx'
import { PlusIcon, TrashIcon } from './icons.tsx'
import type { Food, Macros, Per100g, SavedMealItem } from '../services/db.ts'
import { shareFood } from '../services/myFoods.ts'
import { per100gOf, scale, sumMacros } from '../services/nutrition.ts'
import { blankReviewItem, lineAsItem, type ReviewItem } from '../services/review.ts'

/** One food inside a meal or recipe being edited. `per100g` stays fixed so the amount can be cleared and retyped. */
export interface Line extends Macros {
  key: string
  foodId?: string
  name: string
  grams: number
  per100g: Per100g
}

let counter = 0
const nextKey = (): string => `line${counter++}`

export const lineFromItem = (item: SavedMealItem): Line => ({ ...item, key: nextKey(), per100g: per100gOf(item, item.grams) })

interface Props {
  lines: Line[]
  onChange: (lines: Line[]) => void
  addLabel: string
  /** What one line is called, like "ingredient". */
  noun?: string
  /** Point out lines with no food, as a recipe needs one for its numbers. */
  flagUnlinked?: boolean
}

export default function ItemsEditor({ lines, onChange, addLabel, noun, flagUnlinked }: Props) {
  const [adding, setAdding] = useState<ReviewItem | null>(null)
  const [editing, setEditing] = useState<{ line: Line; item: ReviewItem } | null>(null)
  /** The food just removed, and where it was, so Undo puts it back in the same place. */
  const [removed, setRemoved] = useState<{ line: Line; at: number } | null>(null)

  const remove = (line: Line) => {
    setRemoved({ line, at: lines.findIndex((l) => l.key === line.key) })
    onChange(lines.filter((l) => l.key !== line.key))
  }

  const undoRemove = () => {
    if (!removed) return
    const next = [...lines]
    next.splice(Math.min(removed.at, next.length), 0, removed.line)
    onChange(next)
    setRemoved(null)
  }

  // Used in something saved, so a food from the database joins the family library.
  const share = (food?: Food) => {
    if (food?.id) void shareFood(food.id)
  }

  const saveLine = (line: Line, { name, grams, macros, food }: ReviewItem) => {
    share(food)
    onChange(lines.map((l) => (l.key === line.key ? { ...l, name, grams, ...macros, foodId: food?.id, per100g: per100gOf(macros, grams) } : l)))
    setEditing(null)
  }

  const addLine = ({ name, grams, macros, food }: ReviewItem) => {
    share(food)
    onChange([...lines, { key: nextKey(), name, grams, ...macros, foodId: food?.id, per100g: per100gOf(macros, grams) }])
    setAdding(null)
  }

  const setGrams = (line: Line, value: string) => {
    const grams = Math.max(0, Number(value) || 0)
    onChange(lines.map((l) => (l.key === line.key ? { ...l, grams, ...(grams > 0 ? scale(l.per100g, grams) : {}) } : l)))
  }

  return (
    <div>
      {lines.length > 0 && (
        <ul className="divide-y divide-line">
          {lines.map((line) => (
            <li key={line.key} className="flex items-center gap-2 py-2">
              <button type="button" onClick={() => setEditing({ line, item: lineAsItem(line) })} aria-label={`Edit ${line.name}`} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-bold">{line.name}</span>
                {flagUnlinked && !line.foodId ? (
                  <span className="block text-xs font-bold text-warn">No food linked · tap to pick one</span>
                ) : (
                  <span className="block text-xs text-muted tabular-nums">{line.calories} kcal</span>
                )}
              </button>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                value={line.grams || ''}
                onChange={(e) => setGrams(line, e.target.value)}
                aria-label={`Amount of ${line.name} in grams`}
                className={`${inputClass} w-20! shrink-0 px-2!`}
              />
              <span className="text-xs text-muted">g</span>
              <button
                type="button"
                onClick={() => remove(line)}
                aria-label={`Remove ${line.name}`}
                className="flex size-9 shrink-0 items-center justify-center text-danger"
              >
                <TrashIcon className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {removed && (
        <div role="status" className="mt-2 flex items-center justify-between gap-3 rounded-control bg-soft px-3 py-2 text-sm">
          <span className="min-w-0 truncate">Removed {removed.line.name}</span>
          <button type="button" onClick={undoRemove} className="shrink-0 font-bold text-accent underline">
            Undo
          </button>
        </div>
      )}
      <Button variant="soft" size="md" onClick={() => setAdding(blankReviewItem())} className="mt-2 w-full">
        <PlusIcon className="size-4 shrink-0" />
        {addLabel}
      </Button>
      {editing && (
        <ReviewItemSheet
          item={editing.item}
          isNew={false}
          noun={noun}
          onSave={(item) => saveLine(editing.line, item)}
          onRemove={() => {
            remove(editing.line)
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {adding && <ReviewItemSheet item={adding} isNew noun={noun} onSave={addLine} onRemove={() => setAdding(null)} onClose={() => setAdding(null)} />}
    </div>
  )
}

/** What the foods add up to, updated as they're edited. */
export function LinesTotal({ lines }: { lines: Line[] }) {
  if (!lines.length) return null
  const t = sumMacros(lines)
  return (
    <p className="mt-3 rounded-control bg-page px-3 py-2 text-sm font-bold tabular-nums" aria-label="Total">
      Total {t.calories} kcal <span className="font-normal text-muted">· P {t.protein} · C {t.carbs} · F {t.fat}</span>
    </p>
  )
}

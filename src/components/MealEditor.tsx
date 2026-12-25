import { useState } from 'react'
import Sheet from './Sheet.tsx'
import ItemsEditor, { LinesTotal, lineFromItem, type Line } from './ItemsEditor.tsx'
import { Button, inputClass, labelClass } from './ui.tsx'
import { MEALS, type Meal, type SavedMeal } from '../services/db.ts'
import { createSavedMeal, deleteSavedMeal, updateSavedMeal } from '../services/meals.ts'
import { mealForNow } from '../services/mealTimes.ts'

interface Props {
  /** Leave out to create a new meal. */
  meal?: SavedMeal
  onClose: () => void
  onMessage: (message: string) => void
}

/** Create or change a saved meal. Foods already logged are separate copies, so they never change here. */
export default function MealEditor({ meal, onClose, onMessage }: Props) {
  const [name, setName] = useState(meal?.name ?? '')
  const [slot, setSlot] = useState<Meal>(meal?.meal ?? mealForNow())
  const [lines, setLines] = useState<Line[]>(() => (meal?.items ?? []).map(lineFromItem))
  const [confirming, setConfirming] = useState(false)

  const valid = name.trim() !== '' && lines.length > 0 && lines.every((l) => l.grams > 0)

  const save = () => {
    const items = lines.map(({ foodId, name, grams, calories, protein, carbs, fat }) => ({ foodId, name, grams, calories, protein, carbs, fat }))
    void (meal?.id ? updateSavedMeal(meal.id, name, slot, items) : createSavedMeal(name, slot, items))
    onClose()
    onMessage(`Saved ${name.trim()}`)
  }

  return (
    <Sheet title={meal ? 'Edit meal' : 'New meal'} onClose={onClose}>
      <label className={labelClass}>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={`${inputClass} mt-1`} />
      </label>
      <p className="mt-3 text-xs font-medium text-muted">Suggested at</p>
      <div className="mt-1 grid grid-cols-4 gap-2">
        {MEALS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={slot === m}
            onClick={() => setSlot(m)}
            className={`rounded-full py-2 text-xs font-bold capitalize ${slot === m ? 'bg-brand text-on-brand' : 'bg-soft text-brand'}`}
          >
            {m}
          </button>
        ))}
      </div>
      <div className="mt-3">
        <ItemsEditor lines={lines} onChange={setLines} addLabel="Add a food" />
      </div>
      <LinesTotal lines={lines} />
      {meal?.id && <p className="mt-2 text-xs text-muted">Saving changes this saved meal only. Foods you already logged stay as they are.</p>}
      <Button disabled={!valid} onClick={save} className="mt-4">
        {meal ? 'Save changes' : 'Save meal'}
      </Button>
      {meal?.id &&
        (confirming ? (
          <div className="mt-4 rounded-card bg-danger-soft p-4 text-pink-ink">
            <p className="mb-3 text-sm text-danger">Delete "{meal.name}"? Foods you already logged will stay.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="danger"
                onClick={() => {
                  void deleteSavedMeal(meal.id!)
                  onClose()
                  onMessage(`Deleted ${meal.name}`)
                }}
              >
                Yes, delete
              </Button>
              <Button variant="soft" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="dangerOutline" onClick={() => setConfirming(true)} className="mt-3">
            Delete this meal
          </Button>
        ))}
    </Sheet>
  )
}

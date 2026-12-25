import { useState } from 'react'
import Sheet from './Sheet.tsx'
import ItemsEditor, { LinesTotal, lineFromItem, type Line } from './ItemsEditor.tsx'
import { Button } from './ui.tsx'
import type { SavedMeal, SavedMealItem } from '../services/db.ts'
import { logMealItems } from '../services/meals.ts'

interface Props {
  meal: Pick<SavedMeal, 'name' | 'items'>
  date: string
  /** Logged: says what, with a way to undo it. */
  onLogged: (message: string, undo: () => Promise<void>) => void
  onClose: () => void
  /** What stays the same; the saved meal unless said otherwise. */
  note?: string
  /** How to log it, when it isn't a saved meal. */
  onLog?: (items: SavedMealItem[]) => Promise<() => Promise<void>>
}

/** Log a saved meal changed for this time only. The saved meal stays exactly as it is. */
export default function MealLogSheet({ meal, date, onLogged, onClose, note = 'Change anything for this time only. Your saved meal stays the same.', onLog }: Props) {
  const [lines, setLines] = useState<Line[]>(() => meal.items.map(lineFromItem))
  const valid = lines.length > 0 && lines.every((l) => l.grams > 0)

  const log = async () => {
    const items = lines.map(({ foodId, name, grams, calories, protein, carbs, fat }) => ({ foodId, name, grams, calories, protein, carbs, fat }))
    const undo = await (onLog ? onLog(items) : logMealItems(items, date))
    onClose()
    onLogged(`Logged ${meal.name}`, undo)
  }

  return (
    <Sheet title={`Log ${meal.name}`} onClose={onClose}>
      <p className="-mt-2 mb-3 text-sm text-muted">{note}</p>
      <ItemsEditor lines={lines} onChange={setLines} addLabel="Add a food" />
      <LinesTotal lines={lines} />
      <Button disabled={!valid} onClick={() => void log()} className="mt-4">
        Log {lines.length} food{lines.length === 1 ? '' : 's'}
      </Button>
    </Sheet>
  )
}

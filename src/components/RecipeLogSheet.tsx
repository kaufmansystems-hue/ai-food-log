import { useEffect, useState } from 'react'
import Sheet from './Sheet.tsx'
import ItemsEditor, { type Line } from './ItemsEditor.tsx'
import { Button, inputClass, labelClass } from './ui.tsx'
import { db, type Food, type Recipe } from '../services/db.ts'
import { mealForNow, nowTime } from '../services/mealTimes.ts'
import { ingredientLines, logRecipeOnce, recipeForFood, recipeNumbers } from '../services/recipes.ts'

interface Props {
  food: Food
  date: string
  /** Logged: says what, with a way to undo it. */
  onLogged: (message: string, undo: () => Promise<void>) => void
  onClose: () => void
}

/** Log a recipe changed for this time only. The family's recipe stays exactly as it is. */
export default function RecipeLogSheet({ food, date, onLogged, onClose }: Props) {
  const [recipe, setRecipe] = useState<Recipe | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [eaten, setEaten] = useState('1')

  useEffect(() => {
    void recipeForFood(food.id!).then(async (r) => {
      if (!r) return
      setRecipe(r)
      setLines(await ingredientLines(r))
    })
  }, [food.id])

  if (!recipe) return null
  const servings = Number(eaten) > 0 ? Number(eaten) : 0
  const n = recipeNumbers(lines, recipe.servings)
  const f = servings / Math.max(1, recipe.servings)
  const valid = servings > 0 && lines.length > 0 && lines.every((l) => l.grams > 0)

  const log = async () => {
    const id = await logRecipeOnce(recipe, food, lines, servings, { date, time: nowTime(), meal: mealForNow() })
    onClose()
    onLogged(`Logged ${recipe.name} (changed)`, async () => void (await db.entries.delete(id)))
  }

  return (
    <Sheet title={`Log ${recipe.name}`} onClose={onClose}>
      <p className="-mt-2 mb-3 text-sm text-muted">Change the ingredients for this time only. The family's recipe stays the same.</p>
      <ItemsEditor lines={lines} onChange={setLines} addLabel="Add an ingredient" noun="ingredient" flagUnlinked />
      <label className={`${labelClass} mt-3`}>
        Servings you ate (the recipe makes {recipe.servings})
        <input type="number" inputMode="decimal" min="0" step="0.5" value={eaten} onChange={(e) => setEaten(e.target.value)} className={`${inputClass} mt-1`} />
      </label>
      <p className="mt-3 rounded-control bg-page px-3 py-2 text-sm font-bold tabular-nums" aria-label="Total">
        You'll log {Math.round(n.total.calories * f)} kcal{' '}
        <span className="font-normal text-muted">
          · P {Math.round(n.total.protein * f * 10) / 10} · C {Math.round(n.total.carbs * f * 10) / 10} · F {Math.round(n.total.fat * f * 10) / 10}
        </span>
      </p>
      <Button disabled={!valid} onClick={() => void log()} className="mt-4">
        Log it
      </Button>
    </Sheet>
  )
}

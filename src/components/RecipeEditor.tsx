import { useState } from 'react'
import Sheet from './Sheet.tsx'
import ItemsEditor, { type Line } from './ItemsEditor.tsx'
import { Button, inputClass, labelClass } from './ui.tsx'
import { perServing, recipeNameTaken, saveRecipe, type RecipeDraft } from '../services/recipes.ts'

interface Props {
  onClose: () => void
  onMessage: (message: string) => void
}

/** Build a recipe by hand from my saved foods. */
export default function RecipeEditor({ onClose, onMessage }: Props) {
  const [name, setName] = useState('')
  const [servings, setServings] = useState('1')
  const [lines, setLines] = useState<Line[]>([])
  const [error, setError] = useState('')

  const count = Math.floor(Number(servings)) || 0
  const valid = name.trim() !== '' && count > 0 && lines.length > 0 && lines.every((l) => l.grams > 0)
  const draft: RecipeDraft = {
    name: name.trim(),
    servings: Math.max(1, count),
    sourceUrl: '',
    ingredients: lines.map(({ foodId, name, grams, calories, protein, carbs, fat }) => ({
      text: `${grams} g ${name}`,
      name,
      grams,
      foodId,
      calories,
      protein,
      carbs,
      fat,
      matched: true,
    })),
  }

  const save = async () => {
    // Saving under a used name would replace that recipe, so ask for another name instead.
    if (await recipeNameTaken(draft.name)) {
      setError('You already have a recipe with this name.')
      return
    }
    await saveRecipe(draft)
    onClose()
    onMessage(`Saved ${draft.name}`)
  }

  return (
    <Sheet title="New recipe" onClose={onClose}>
      <div className="grid grid-cols-3 gap-3">
        <label className={`${labelClass} col-span-2`}>
          Name
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError('')
            }}
            maxLength={60}
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className={labelClass}>
          Servings
          <input type="number" inputMode="numeric" min="1" value={servings} onChange={(e) => setServings(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
      </div>
      <div className="mt-3">
        <ItemsEditor lines={lines} onChange={setLines} addLabel="Add an ingredient" noun="ingredient" />
      </div>
      {lines.length > 0 && <p className="mt-3 text-sm text-muted tabular-nums">{perServing(draft).calories} kcal per serving</p>}
      {error && <p className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      <Button disabled={!valid} onClick={() => void save()} className="mt-4">
        Save recipe
      </Button>
    </Sheet>
  )
}

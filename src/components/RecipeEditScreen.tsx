import { useEffect, useState } from 'react'
import Sheet from './Sheet.tsx'
import ItemsEditor, { type Line } from './ItemsEditor.tsx'
import { ChangedBy } from './FoodEditor.tsx'
import { Button, inputClass, labelClass } from './ui.tsx'
import type { Food, Recipe } from '../services/db.ts'
import { allFilledIn, ingredientLines, recipeForFood, recipeNameTakenByOther, recipeNumbers, updateRecipe } from '../services/recipes.ts'

interface Props {
  food: Food
  onDelete: () => void
  onClose: () => void
  onMessage: (message: string) => void
}

/** Change a family recipe: its ingredients, servings and cooked weight. Things already logged keep their own numbers. */
export default function RecipeEditScreen({ food, onDelete, onClose, onMessage }: Props) {
  const [recipe, setRecipe] = useState<Recipe | null | undefined>(undefined)
  const [name, setName] = useState(food.name)
  const [servings, setServings] = useState('1')
  const [cooked, setCooked] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [finished, setFinished] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    void recipeForFood(food.id!).then(async (r) => {
      setRecipe(r ?? null)
      if (!r) return
      setServings(String(r.servings))
      setCooked(r.cookedGrams ? String(r.cookedGrams) : '')
      setLines(await ingredientLines(r))
    })
  }, [food.id])

  if (recipe === undefined) return null
  if (recipe === null)
    return (
      <Sheet title="Edit recipe" onClose={onClose}>
        <p className="text-sm text-muted">This recipe's ingredients aren't on this device yet. Try again once it has synced.</p>
      </Sheet>
    )

  const count = Math.floor(Number(servings)) || 0
  const cookedGrams = Number(cooked) > 0 ? Number(cooked) : undefined
  const n = recipeNumbers(lines, Math.max(1, count), cookedGrams)
  const filled = allFilledIn(lines)
  const valid = name.trim() !== '' && count > 0 && lines.length > 0 && lines.every((l) => l.grams > 0)

  const save = async () => {
    if (await recipeNameTakenByOther(name.trim(), recipe.id)) {
      setError('Another recipe already has this name.')
      return
    }
    await updateRecipe(recipe, { name: name.trim(), servings: count, cookedGrams, lines, finished: finished && filled })
    onClose()
    onMessage(`Saved ${name.trim()}`)
  }

  return (
    <Sheet title="Edit recipe" onClose={onClose}>
      <div className="space-y-3">
        <ChangedBy food={recipe} />
        {recipe.draft && (
          <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
            Draft: {filled ? 'every ingredient is filled in now, so you can mark it finished below.' : 'pick a food and an amount for every ingredient, then mark it finished.'}
          </p>
        )}
        {recipe.note && <p className="text-xs text-muted">{recipe.note}</p>}
        <label className={labelClass}>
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
        <div className="grid grid-cols-2 gap-3">
          <label className={labelClass}>
            Servings
            <input type="number" inputMode="numeric" min="1" value={servings} onChange={(e) => setServings(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
          <label className={labelClass}>
            Cooked weight (g)
            <input type="number" inputMode="decimal" min="0" value={cooked} placeholder={String(n.rawGrams)} onChange={(e) => setCooked(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
        </div>
        <p className="text-xs text-muted">The finished dish usually weighs less than the raw ingredients. Leave the cooked weight empty to use the ingredients' weight.</p>
        <div>
          <p className="mb-1 font-bold">Ingredients</p>
          <ItemsEditor lines={lines} onChange={setLines} addLabel="Add an ingredient" noun="ingredient" flagUnlinked />
        </div>
        <div className="rounded-control bg-page px-3 py-2 text-sm tabular-nums" aria-label="Recipe totals">
          <p>
            Ingredients weigh <b>{n.rawGrams} g</b>
            {cookedGrams ? (
              <>
                {' '}
                · cooked <b>{cookedGrams} g</b>
              </>
            ) : null}
          </p>
          <p>
            Whole recipe: {n.total.calories} kcal · P {n.total.protein} · C {n.total.carbs} · F {n.total.fat}
          </p>
          <p className="font-bold">
            Per serving ({n.servingGrams} g): {n.perServing.calories} kcal · P {n.perServing.protein} · C {n.perServing.carbs} · F {n.perServing.fat}
          </p>
        </div>
        {recipe.draft && (
          <label className={`flex items-center gap-2 text-sm ${filled ? 'text-ink' : 'text-muted'}`}>
            <input type="checkbox" checked={finished && filled} disabled={!filled} onChange={(e) => setFinished(e.target.checked)} className="size-5 accent-accent" />
            Mark this recipe as finished
          </label>
        )}
        <p className="text-xs text-muted">Recipes are shared with the family. Saving records that you changed it. Anything already logged keeps its own numbers.</p>
      </div>
      {error && <p className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      <Button disabled={!valid} onClick={() => void save()} className="mt-4">
        Save changes
      </Button>
      {confirming ? (
        <div className="mt-4 rounded-card bg-danger-soft p-4 text-pink-ink">
          <p className="mb-3 text-sm text-danger">Delete "{recipe.name}"? Meals you already logged with it will stay.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="danger" onClick={onDelete}>
              Yes, delete
            </Button>
            <Button variant="soft" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="dangerOutline" onClick={() => setConfirming(true)} className="mt-3">
          Delete this recipe
        </Button>
      )}
    </Sheet>
  )
}

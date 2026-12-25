import LoadingWords from './LoadingWords.tsx'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import ReviewItemSheet from './ReviewItemSheet.tsx'
import { Button, inputClass, labelClass } from './ui.tsx'
import { MAX_RECIPE_TEXT, buildDraft, importRecipe, importRecipeText, perServing, recipeNameTaken, saveRecipe, type DraftIngredient, type RecipeDraft } from '../services/recipes.ts'
import { WorkerError } from '../services/ai.ts'
import { problemText } from '../services/problems.ts'
import { lineAsItem, type ReviewItem } from '../services/review.ts'
import type { Food } from '../services/db.ts'

interface Props {
  /** `logOne` is true when the user chose "Save & log 1 serving". */
  onSaved: (food: Food, logOne: boolean) => void
  onClose: () => void
}

type Stage = { kind: 'url'; error?: string } | { kind: 'loading' } | { kind: 'preview'; draft: RecipeDraft }
type Mode = 'link' | 'text'

const MODES: { id: Mode; label: string }[] = [
  { id: 'link', label: 'Website link' },
  { id: 'text', label: 'Paste text' },
]

export default function RecipeSheet({ onSaved, onClose }: Props) {
  const [mode, setMode] = useState<Mode>('link')
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [stage, setStage] = useState<Stage>({ kind: 'url' })

  const load = async () => {
    setStage({ kind: 'loading' })
    try {
      const recipe = mode === 'link' ? await importRecipe(url.trim()) : await importRecipeText(text.trim())
      setStage({ kind: 'preview', draft: await buildDraft(recipe) })
    } catch (e) {
      setStage({ kind: 'url', error: e instanceof WorkerError ? problemText(e) : e instanceof Error ? e.message : "Couldn't read that recipe. Nothing was saved." })
    }
  }

  if (stage.kind === 'preview') return <Preview draft={stage.draft} onSaved={onSaved} onClose={onClose} />

  const loading = stage.kind === 'loading'
  const ready = (mode === 'link' ? url : text).trim() !== '' && !loading
  return (
    <Sheet title="Import recipe" onClose={onClose}>
      <div className="mb-3 grid grid-cols-2 gap-2">
        {MODES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            onClick={() => {
              setMode(id)
              setStage({ kind: 'url' })
            }}
            className={`rounded-full py-2 text-sm font-bold ${mode === id ? 'bg-brand text-card' : 'bg-soft text-brand'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) void load()
        }}
      >
        {mode === 'link' ? (
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            type="url"
            inputMode="url"
            placeholder="Paste a recipe link (https://…)"
            aria-label="Recipe link"
            autoFocus
            className={`${inputClass} mb-3`}
          />
        ) : (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            maxLength={MAX_RECIPE_TEXT}
            placeholder="Paste the recipe here: its title, servings and ingredients"
            aria-label="Recipe text"
            autoFocus
            className={`${inputClass} mb-3 block resize-none`}
          />
        )}
        {stage.kind === 'url' && stage.error && (
          <p className="mb-3 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{stage.error}</p>
        )}
        {loading && <LoadingWords label="Reading the recipe" className="mb-3" />}
        <Button type="submit" disabled={!ready}>
          Import
        </Button>
      </form>
    </Sheet>
  )
}

function Preview({ draft: initial, onSaved, onClose }: { draft: RecipeDraft; onSaved: Props['onSaved']; onClose: () => void }) {
  const [servings, setServings] = useState(String(initial.servings))
  const [name, setName] = useState(initial.name)
  const [ingredients, setIngredients] = useState(initial.ingredients)
  const [editing, setEditing] = useState<{ index: number; item: ReviewItem } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const draft = { ...initial, ingredients, name: name.trim(), servings: Math.max(1, Number(servings) || 1) }
  const per = perServing(draft)
  const taken = useLiveQuery(() => recipeNameTaken(draft.name), [draft.name])
  const canSave = draft.name !== '' && ingredients.length > 0 && !saving

  const saveIngredient = (index: number, { name, grams, macros, food }: ReviewItem) => {
    const before = ingredients[index]
    const changed: DraftIngredient = { text: name === before.name && grams === before.grams ? before.text : name, name, grams, ...macros, foodId: food?.id, matched: !!food }
    setIngredients(ingredients.map((i, n) => (n === index ? changed : i)))
    setEditing(null)
  }

  const save = async (logOne: boolean) => {
    if (!canSave) return
    setSaving(true)
    setError('')
    try {
      onSaved(await saveRecipe(draft), logOne)
    } catch {
      setError("Couldn't save this recipe. Nothing was saved, so please try again.")
      setSaving(false)
    }
  }

  return (
    <Sheet title="Check this recipe" onClose={onClose}>
      <label className={`${labelClass} mb-3`}>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={150} className={`${inputClass} mt-1`} />
      </label>
      {taken && <p className="mb-3 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">You already have a recipe with this name. Saving will replace it. Change the name to keep both.</p>}
      <div className="mb-4 grid grid-cols-4 gap-2 text-center">
        {(
          [
            ['kcal', per.calories],
            ['protein', per.protein],
            ['carbs', per.carbs],
            ['fat', per.fat],
          ] as const
        ).map(([label, v]) => (
          <div key={label} className="rounded-control border border-line bg-page py-3">
            <div className="text-stat font-extrabold tabular-nums">{v}</div>
            <div className="text-xs text-muted">{label}</div>
          </div>
        ))}
      </div>
      <label className="mb-4 flex items-center justify-between gap-3 text-sm text-muted">
        Servings (per-serving values above)
        <input
          type="number"
          inputMode="decimal"
          min="1"
          value={servings}
          onChange={(e) => setServings(e.target.value)}
          className={`${inputClass} w-20! shrink-0`}
        />
      </label>
      <ul className="mb-4 max-h-48 divide-y divide-line overflow-y-auto text-sm">
        {draft.ingredients.map((i, idx) => (
          <li key={idx}>
            <button
              type="button"
              onClick={() => setEditing({ index: idx, item: lineAsItem(i, !i.matched) })}
              aria-label={`Edit ${i.name}`}
              className="flex w-full justify-between gap-2 py-2 text-left text-ink"
            >
              <span className="truncate">{i.text}</span>
              <span className="shrink-0 text-muted">
                {i.grams} g {i.matched ? '✓' : '~'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mb-4 text-xs text-muted">✓ matched to the food database · ~ AI estimate · Tap one to change it</p>
      {error && <p className="mb-3 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      <Button disabled={!canSave} onClick={() => void save(true)}>
        Save &amp; log 1 serving
      </Button>
      <Button variant="soft" disabled={!canSave} onClick={() => void save(false)} className="mt-2">
        Save recipe
      </Button>
      {editing && (
        <ReviewItemSheet
          item={editing.item}
          isNew={false}
          noun="ingredient"
          onSave={(item) => saveIngredient(editing.index, item)}
          onRemove={() => {
            setIngredients(ingredients.filter((_, n) => n !== editing.index))
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </Sheet>
  )
}

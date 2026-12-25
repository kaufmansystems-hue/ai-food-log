import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import { LinkButton, inputClass } from './ui.tsx'
import { StarIcon } from './icons.tsx'
import { hideSuggestion, manageHabits, showSuggestion, type HabitFood } from '../services/habits.ts'
import { setUsualAmount, toggleFavorite } from '../services/myFoods.ts'

/** Saves as I type, because a phone may close the panel without ever leaving the box. A blank or zero is never saved. */
function Portion({ item }: { item: HabitFood }) {
  const [value, setValue] = useState(String(item.grams))
  const change = (typed: string) => {
    setValue(typed)
    const grams = Number(typed)
    if (grams > 0 && item.food.id) void setUsualAmount(item.food.id, grams)
  }
  return (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      value={value}
      onChange={(e) => change(e.target.value)}
      onBlur={() => !(Number(value) > 0) && setValue(String(item.grams))}
      aria-label={`Usual amount of ${item.food.name} in grams`}
      className={`${inputClass} w-20! shrink-0 px-2!`}
    />
  )
}

/** Pin, change a saved portion, remove a suggestion, or bring one back. */
export default function UsualsManage({ onClose }: { onClose: () => void }) {
  const habits = useLiveQuery(manageHabits)
  const foods = habits?.foods.filter((f) => !f.hidden) ?? []
  const shortcuts = habits?.shortcuts.filter((s) => !s.hidden) ?? []
  const removed = [
    ...(habits?.shortcuts.filter((s) => s.hidden).map((s) => ({ key: s.key, name: s.name })) ?? []),
    ...(habits?.foods.filter((f) => f.hidden).map((f) => ({ key: f.key, name: f.food.name })) ?? []),
  ]

  return (
    <Sheet title="Manage your usuals" onClose={onClose}>
      {!foods.length && !shortcuts.length && !removed.length && <p className="py-6 text-center text-sm text-muted">Foods you log will show up here.</p>}
      <ul className="divide-y divide-line">
        {shortcuts.map((s) => (
          <li key={s.key} className="flex items-center gap-2 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{s.name}</span>
              <span className="block text-xs text-muted">{s.detail}</span>
            </span>
            <LinkButton aria-label={`Remove ${s.name}`} onClick={() => void hideSuggestion(s.key)} className="shrink-0 py-2">
              Remove
            </LinkButton>
          </li>
        ))}
        {foods.map((item) => (
          <li key={item.key} className="flex items-center gap-2 py-2">
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{item.food.name}</span>
            <Portion item={item} />
            <span className="text-xs text-muted">g</span>
            <button
              onClick={() => void toggleFavorite(item.food)}
              aria-label={item.food.favorite ? `Unpin ${item.food.name}` : `Pin ${item.food.name}`}
              aria-pressed={!!item.food.favorite}
              className={`shrink-0 p-1.5 ${item.food.favorite ? 'text-brand' : 'text-muted'}`}
            >
              <StarIcon filled={item.food.favorite} className="size-4" />
            </button>
            <LinkButton aria-label={`Remove ${item.food.name}`} onClick={() => void hideSuggestion(item.key)} className="shrink-0 py-2">
              Remove
            </LinkButton>
          </li>
        ))}
      </ul>
      {removed.length > 0 && (
        <>
          <h3 className="mt-4 text-eyebrow font-bold uppercase tracking-wider text-muted">Removed</h3>
          <ul className="divide-y divide-line">
            {removed.map((r) => (
              <li key={r.key} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate text-sm text-muted">{r.name}</span>
                <LinkButton aria-label={`Bring back ${r.name}`} onClick={() => void showSuggestion(r.key)} className="shrink-0 py-2">
                  Bring back
                </LinkButton>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-3 text-xs text-muted">Removing only hides a suggestion. The food and everything you logged stay.</p>
    </Sheet>
  )
}

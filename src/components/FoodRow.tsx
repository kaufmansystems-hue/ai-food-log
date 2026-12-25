import { sizeLine } from '../services/sizes.ts'
import FoodTags from './FoodTags.tsx'
import FoodDot from './FoodDot.tsx'
import { originOf } from './Autocomplete.tsx'
import { MacroCells } from './MacroColumns.tsx'
import { LinkButton } from './ui.tsx'
import type { Food } from '../services/db.ts'

/** One food in a list: tap the name to log it, or Edit to change or delete it. */
export default function FoodRow({ food, onLog, onEdit, open }: { food: Food; onLog: () => void; onEdit: () => void; open?: boolean }) {
  const { calories, protein, carbs, fat } = food.per100g
  return (
    <li className={`flex items-center gap-2 ${open ? '-mx-card bg-accent-soft px-card' : ''}`} aria-current={open ? 'true' : undefined}>
      <button onClick={onLog} className="min-w-0 flex-1 py-3 text-left desk:flex desk:items-center desk:gap-4">
        <span className="block min-w-0 desk:flex-1">
          <span className="block truncate font-bold">
            <FoodDot name={food.name} />
            {food.suspect && <span title="Calories don't match macros">⚠️ </span>}
            {food.name}
            {food.brand && <span className="font-normal text-muted"> · {food.brand}</span>}
          </span>
          <FoodTags food={food} block />
          {sizeLine(food) && <span className="block truncate text-xs font-medium text-ink tabular-nums">{sizeLine(food)}</span>}
          <span className="block truncate text-xs text-muted desk:hidden">
            {calories} kcal · P {protein} · C {carbs} · F {fat} per 100 g · {originOf(food)}
          </span>
          <span className="hidden text-xs text-muted desk:block">{originOf(food)}</span>
        </span>
        <MacroCells macros={food.per100g} />
      </button>
      <LinkButton aria-label={`Edit ${food.name}`} onClick={onEdit} className="shrink-0 py-3 pl-2 desk:w-12 desk:text-right">
        Edit
      </LinkButton>
    </li>
  )
}

import FoodDot from './FoodDot.tsx'
import { sizeLine } from '../services/sizes.ts'
import FoodTags from './FoodTags.tsx'
import SearchSections from './SearchSections.tsx'
import type { Food } from '../services/db.ts'
import type { FoodSearch } from './useFoodSearch.ts'
import { isMine, isOwn } from '../services/myFoods.ts'

interface Props {
  search: FoodSearch
  onPick: (food: Food) => void
}

export const sourceLabel: Record<Food['source'], string> = {
  user: 'mine',
  off: 'OFF',
  usda: 'USDA',
  ai: 'AI',
  label: 'label',
  recipe: 'recipe',
}

/** Where a food in a list comes from. */
export const originOf = (f: Food): string => (isMine(f) && !isOwn(f) ? 'family' : f.imported ? 'imported' : sourceLabel[f.source])

export default function Autocomplete({ search, onPick }: Props) {
  if (!search.foods.length && !search.looking) return null
  const pick = search.safe(onPick)
  return (
    <ul aria-label="Matching foods" className="mt-2 max-h-64 divide-y divide-line overflow-y-auto overscroll-contain rounded-control border border-line">
      <SearchSections
        search={search}
        limit={6}
        row={(f) => (
          <button type="button" onClick={() => pick(f)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm">
            <span className="min-w-0 truncate">
              <FoodDot name={f.name} />
              {f.favorite && <span className="text-brand">★ </span>}
              {f.suspect && <span title="Calories don't match macros">⚠️ </span>}
              {f.name}
              {f.brand && <span className="text-muted"> · {f.brand}</span>}
              <FoodTags food={f} />
            </span>
            <span className="ml-2 shrink-0 text-xs text-muted">
              {f.source === 'recipe'
                ? `1 serving · ${Math.round((f.per100g.calories * f.defaultServingGrams) / 100)} kcal · tap to log`
                : `${sizeLine(f) ?? `${f.per100g.calories} kcal/100g`} · ${originOf(f)}`}
            </span>
          </button>
        )}
      />
    </ul>
  )
}

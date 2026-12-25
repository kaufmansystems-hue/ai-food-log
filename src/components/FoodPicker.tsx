import FoodTags from './FoodTags.tsx'
import ScanButtons, { roomFor, useScanner } from './ScanButtons.tsx'
import NoFoodsFound from './NoFoodsFound.tsx'
import FoodEditor from './FoodEditor.tsx'
import SearchSections from './SearchSections.tsx'
import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import { inputClass } from './ui.tsx'
import { useNameSearch } from './useFoodSearch.ts'
import type { Food } from '../services/db.ts'
import { cacheFood, estimateFood, saveFood } from '../services/foods.ts'
import { myFoods, usualGrams } from '../services/myFoods.ts'
import { scale } from '../services/nutrition.ts'

interface Props {
  title: string
  onPick: (food: Food) => void
  onClose: () => void
}

/** Choose a food: my own to start with, and the same search as every Name box once I type. */
export default function FoodPicker({ title, onPick, onClose }: Props) {
  const [query, setQuery] = useState('')
  const box = useRef<HTMLInputElement>(null)
  const foods = useLiveQuery(() => myFoods(5000)) ?? []
  const search = useNameSearch(query)
  const { foods: found, looking, done } = search
  const searching = query.trim().length >= 2 && !!search.shown
  const list = searching ? found : foods
  const pick = async (food: Food) => onPick(food.id ? food : await cacheFood(food))
  const tap = search.safe((food: Food) => void pick(food))
  const scanner = useScanner((food) => void pick(food))
  const [creating, setCreating] = useState(false)
  const nothing = query.trim().length >= 2 && done && !found.length

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="relative">
        <input ref={box} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a food" aria-label="Find a food" autoComplete="off" className={`${inputClass} ${roomFor(!!query)}`} />
        <ScanButtons
          onFood={(food) => void pick(food)}
          showClear={!!query}
          clearLabel="Clear the food search"
          onClear={() => {
            setQuery('')
            box.current?.focus()
          }}
        />
      </div>
      {nothing && (
        <NoFoodsFound
          text={query}
          onBarcode={scanner.openBarcode}
          onLabel={scanner.openLabel}
          onCreate={() => setCreating(true)}
          onDescribe={async () => void (await pick(await estimateFood(query)))}
        />
      )}
      {!list.length && !nothing && !looking && !(query.trim().length >= 2 && !done) && <p className="py-6 text-center text-sm text-muted">{foods.length || query ? 'No matches.' : 'No saved foods yet.'}</p>}
      {scanner.layer}
      {creating && (
        <FoodEditor
          title="New food"
          initial={{ name: query.trim() }}
          source="user"
          extras
          onSave={(food) => {
            setCreating(false)
            void saveFood(food).then(pick)
          }}
          onClose={() => setCreating(false)}
        />
      )}
      <ul aria-label="Matching foods" className="mt-2 max-h-72 divide-y divide-line overflow-y-auto overscroll-contain">
        {searching ? <SearchSections search={search} pad="px-0" row={(f) => row(f, tap)} /> : list.map((f) => <li key={f.id ?? `${f.name}|${f.brand}|${f.barcode}`}>{row(f, (x) => void pick(x))}</li>)}
      </ul>
    </Sheet>
  )
}

function row(f: Food, onTap: (f: Food) => void) {
  return (
            <button onClick={() => onTap(f)} className="flex w-full items-center justify-between gap-3 py-3 text-left">
              <span className="min-w-0 truncate font-bold">
                {f.name}
                <FoodTags food={f} />
              </span>
              <span className="shrink-0 text-xs text-muted tabular-nums">
                {scale(f.per100g, usualGrams(f)).calories} kcal · {usualGrams(f)} g
              </span>
            </button>
  )
}

import ScanButtons, { roomFor, useScanner } from './ScanButtons.tsx'
import NoFoodsFound from './NoFoodsFound.tsx'
import { cacheFood, estimateFood, foodKey } from '../services/foods.ts'
import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import FoodActionSheet, { type FoodAction } from './FoodActionSheet.tsx'
import FoodRow from './FoodRow.tsx'
import SearchSections from './SearchSections.tsx'
import { MacroHeading } from './MacroColumns.tsx'
import { Toast, useToast } from './Toast.tsx'
import { Button, Card, ScreenHeader, inputClass } from './ui.tsx'
import { useFoodSearch } from './useFoodSearch.ts'
import type { Food } from '../services/db.ts'
import { foodsById } from '../services/myFoods.ts'

/** Search my saved foods, then Open Food Facts and USDA. */
export default function SearchScreen({ onDescribe, initial }: { onDescribe?: (text: string) => void; initial?: string }) {
  const [query, setQuery] = useState(initial ?? '')
  const box = useRef<HTMLInputElement>(null)
  const [action, setAction] = useState<FoodAction>(null)
  const found = useFoodSearch(query)
  const { foods: results, done } = found
  const { toast, say, hide } = useToast()
  const searching = query.trim().length >= 2

  // Saved results are read again, so an edit shows at once and a deleted food drops out.
  // Food-database results aren't saved until one is picked, so they stay as they came.
  const ids = results.flatMap((f) => (f.id ? [f.id] : []))
  const current = useLiveQuery(() => foodsById(ids), [ids.join()])
  const fresh = new Map((current ?? []).flatMap((f) => (f?.id ? [[f.id, f] as const] : [])))
  const live = (list: Food[]) => list.flatMap((f) => (!f.id ? [f] : current ? (fresh.has(f.id) ? [fresh.get(f.id)!] : []) : [f]))
  const list = live(results)
  const shown = { ...found, yours: live(found.yours), more: live(found.more) }
  /** Saved only now, because it was picked. */
  const open = found.safe(async (kind: 'log' | 'edit', f: Food) => setAction({ kind, food: f.id ? f : await cacheFood(f) }))
  const scanner = useScanner((food) => setAction({ kind: 'log', food }))

  return (
    <div>
      <ScreenHeader eyebrow="Fuel Log" title="Search." subtitle="Your foods first, then Open Food Facts and USDA." />
      <div className="px-page pt-4">
        <div className="relative">
          <input
            ref={box}
            value={query}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search for a food"
            aria-label="Search for a food"
            enterKeyHint="search"
            autoComplete="off"
            className={`${inputClass} ${roomFor(!!query)}`}
          />
          <ScanButtons
            onFood={(food) => setAction({ kind: 'log', food })}
            showClear={!!query}
            clearLabel="Clear the search"
            onClear={() => {
              setQuery('')
              box.current?.focus()
            }}
          />
        </div>
        {searching && (list.length > 0 || found.looking) && (
          <Card className="mt-3 px-card">
            <MacroHeading basis="Per 100 g" className="pr-14" />
            <ul className="divide-y divide-line" aria-label="Matching foods">
              <SearchSections search={shown} pad="px-0" rowIsItem row={(f) => <FoodRow key={foodKey(f)} food={f} onLog={() => void open('log', f)} onEdit={() => void open('edit', f)} />} />
            </ul>
          </Card>
        )}
        {searching && done && !list.length && (
          <NoFoodsFound
            text={query}
            onBarcode={scanner.openBarcode}
            onLabel={scanner.openLabel}
            onCreate={() => setAction({ kind: 'edit', name: query.trim() })}
            onDescribe={async () => {
              if (onDescribe) onDescribe(query.trim())
              else setAction({ kind: 'log', food: await estimateFood(query.trim()) })
            }}
          />
        )}
        {scanner.layer}
        {!searching && <p className="py-6 text-center text-sm text-muted">Type at least two letters to search.</p>}
        {!(searching && done && !list.length) && (
          <Button variant="soft" onClick={() => setAction({ kind: 'edit', name: query.trim() })} className="mt-3 desk:w-auto">
            Add a food yourself
          </Button>
        )}
      </div>
      <FoodActionSheet action={action} onClose={() => setAction(null)} onMessage={say} />
      <Toast toast={toast} onUndo={hide} />
    </div>
  )
}

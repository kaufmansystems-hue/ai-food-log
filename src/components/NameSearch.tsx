import { sizeLine } from '../services/sizes.ts'
import FoodTags from './FoodTags.tsx'
import ScanButtons, { ClearOnly, roomFor, useScanner } from './ScanButtons.tsx'
import NoFoodsFound from './NoFoodsFound.tsx'
import SearchSections from './SearchSections.tsx'
import { useRef, useState } from 'react'
import { sourceLabel } from './Autocomplete.tsx'
import { inputClass, labelClass } from './ui.tsx'
import { useNameSearch } from './useFoodSearch.ts'
import type { Food } from '../services/db.ts'
import { cacheFood, estimateFood } from '../services/foods.ts'
import { isMine, isOwn } from '../services/myFoods.ts'

interface Props {
  label?: string
  value: string
  onChange: (text: string) => void
  /** Called with a stored food, so it always has an id. */
  onPick: (food: Food) => void
  maxLength?: number
  autoFocus?: boolean
  /** Show the small barcode and label buttons; off inside the label scan itself. */
  scan?: boolean
}

/**
 * A food's Name box. Typing shows matching foods; choosing one is up to me, so ignoring the list
 * leaves my text and numbers alone. The list floats over the page, so nothing moves under my finger.
 */
export default function NameSearch({ label = 'Name', value, onChange, onPick, maxLength = 150, autoFocus, scan = true }: Props) {
  const [open, setOpen] = useState(false)
  const search = useNameSearch(open ? value : '')
  const { foods, looking, done } = search

  const pick = async (food: Food) => {
    setOpen(false)
    onPick(food.id ? food : await cacheFood(food))
  }
  const tap = search.safe((food: Food) => void pick(food))
  const scanner = useScanner((food) => void pick(food))
  const box = useRef<HTMLInputElement>(null)
  /** Empty the box and close the list, keeping the cursor there to type again. */
  const clear = () => {
    onChange('')
    setOpen(false)
    box.current?.focus()
  }
  const nothing = open && done && !foods.length && value.trim().length >= 2

  return (
    <div className="relative">
      <label className={labelClass}>
        {label}
        <span className="relative mt-1 block">
          <input
            ref={box}
            value={value}
            onChange={(e) => {
              onChange(e.target.value)
              setOpen(true)
            }}
            onBlur={() => setOpen(false)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              // Escape shuts the list first, and the window only on the next press.
              if (open && foods.length > 0) e.stopPropagation()
              setOpen(false)
            }}
            maxLength={maxLength}
            autoFocus={autoFocus}
            autoComplete="off"
            className={`${inputClass} ${roomFor(!!value, scan)}`}
          />
          {scan ? (
            <ScanButtons onFood={(food) => void pick(food)} showClear={!!value} clearLabel={`Clear ${label}`} onClear={clear} />
          ) : (
            <ClearOnly show={!!value} label={`Clear ${label}`} onClear={clear} />
          )}
        </span>
      </label>
      {nothing && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 rounded-control border border-line bg-card shadow-lg">
          <NoFoodsFound
            compact
            text={value}
            onBarcode={scanner.openBarcode}
            onLabel={scanner.openLabel}
            // Keep the name I typed, and fill in the numbers myself.
            onCreate={() => setOpen(false)}
            onDescribe={async () => void (await pick(await estimateFood(value)))}
          />
        </div>
      )}
      {scanner.layer}
      {open && (foods.length > 0 || looking) && (
        // Holding the mouse down here must not take focus from the box, or the list would close before the tap lands.
        <ul
          aria-label="Matching foods"
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 divide-y divide-line overflow-y-auto overscroll-contain rounded-control border border-line bg-card shadow-lg"
        >
          <SearchSections
            search={search}
            row={(f) => (
              <button type="button" onClick={() => tap(f)} className="block w-full px-3 py-2.5 text-left">
                <span className="block text-sm font-bold text-ink">
                  {f.name}
                  {f.brand && <span className="font-normal text-muted"> · {f.brand}</span>}
                  <FoodTags food={f} />
                </span>
                <span className="block text-xs text-muted tabular-nums">
                  {sizeLine(f) ?? `${Math.round(f.per100g.calories)} kcal per 100 g`} · {isOwn(f) ? 'My food' : isMine(f) ? 'Family food' : sourceLabel[f.source]}
                </span>
              </button>
            )}
          />
          <li className="sticky bottom-0 bg-card">
            <button type="button" onClick={() => setOpen(false)} className="block w-full px-3 py-2.5 text-left text-sm font-bold text-accent">
              Keep what I typed
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}

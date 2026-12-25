import { Fragment, type ReactNode } from 'react'
import LoadingWords from './LoadingWords.tsx'
import type { Food } from '../services/db.ts'
import { foodKey } from '../services/foods.ts'
import type { FoodSearch } from './useFoodSearch.ts'

/**
 * Search results as two parts inside a list: "Your foods" on top, "More foods" below.
 * Online results only ever fill in "More foods", in a row of fixed height, so nothing above them moves.
 */
export default function SearchSections({ search, row, limit = 50, pad = 'px-3', rowIsItem = false }: { search: FoodSearch; row: (food: Food) => ReactNode; limit?: number; pad?: string; /** the row is its own list item */ rowIsItem?: boolean }) {
  const { yours, more, looking, done, shown } = search
  const label = `${pad} pt-3 pb-1 text-eyebrow font-bold tracking-wider text-muted uppercase`
  return (
    <>
      {yours.length > 0 && (
        <li className={label} aria-hidden="true">
          Your foods
        </li>
      )}
      {yours.slice(0, limit).map((f) => (rowIsItem ? <Fragment key={foodKey(f)}>{row(f)}</Fragment> : <li key={foodKey(f)}>{row(f)}</li>))}
      {(looking || more.length > 0 || (done && yours.length > 0)) && (
        <li className={label} aria-hidden="true">
          More foods
        </li>
      )}
      {more.slice(0, limit).map((f) => (rowIsItem ? <Fragment key={foodKey(f)}>{row(f)}</Fragment> : <li key={foodKey(f)}>{row(f)}</li>))}
      {looking && (
        // A new search is a new wait, with its own loading words.
        <li key={`looking:${shown}`} className={`flex h-11 items-center ${pad}`} aria-label="Searching online">
          <LoadingWords label="Searching online" variant="inline" className="" />
        </li>
      )}
      {done && !more.length && yours.length > 0 && <li className={`flex h-11 items-center text-sm text-muted ${pad}`}>Nothing more found online.</li>}
    </>
  )
}

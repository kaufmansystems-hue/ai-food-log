import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Food } from '../services/db.ts'
import { foodKey, search, searchFoods, searchSaved } from '../services/foods.ts'
import { parseServingQuery } from '../services/recipes.ts'

/**
 * Foods found so far, in two parts that never shuffle:
 * "Your foods" show as soon as typing pauses, and "More foods" from online only ever go below them.
 */
export interface FoodSearch {
  /** saved foods, shown first */
  yours: Food[]
  /** online results, added below and never mixed in */
  more: Food[]
  /** both parts, in the order shown */
  foods: Food[]
  /** still searching online */
  looking: boolean
  /** the online search for what's typed now has finished, so an empty list really means nothing was found */
  done: boolean
  /** the words the results are for */
  shown: string
  /** Wraps a tap, so one landing just after the list changed is ignored and a jump can't pick the wrong food. */
  safe: <A extends unknown[]>(run: (...args: A) => void) => (...args: A) => void
}

/** Typing pauses this long before new results show, so the list doesn't flicker with every letter. */
export const PAUSE_MS = 300
/** A tap this soon after the list changed is ignored. */
export const SETTLE_MS = 250

interface Found {
  shown: string
  yours: Food[]
  more: Food[]
  looking: boolean
  done: boolean
}
const EMPTY: Found = { shown: '', yours: [], more: [], looking: false, done: false }

/** My foods once typing pauses, then online results added below them. */
function useTwoStepSearch(query: string, toTerm: (q: string) => string, saved: (term: string) => Promise<Food[]>, online: (term: string) => Promise<Food[]>): FoodSearch {
  const [found, setFound] = useState<Found>(EMPTY)
  const changedAt = useRef(0)

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      setFound(EMPTY)
      return
    }
    const term = toTerm(q)
    let cancelled = false
    // What's on screen stays put while I'm still typing.
    const timer = setTimeout(() => {
      void (async () => {
        const mine = await saved(term).catch(() => [] as Food[])
        if (cancelled) return
        setFound({ shown: q, yours: mine, more: [], looking: true, done: false })
        let all: Food[] = []
        try {
          all = await online(term)
        } catch {
          // Nothing more to add; my own foods stay.
        }
        if (cancelled) return
        setFound((f) => {
          const seen = new Set(f.yours.map(foodKey))
          const extra = all.filter((x) => !seen.has(foodKey(x)) && !!seen.add(foodKey(x)))
          // Only ever added below what's there.
          return { ...f, more: [...f.more, ...extra], looking: false, done: true }
        })
      })()
    }, PAUSE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // The search functions are fixed for each caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  // Remember when the list last changed on screen.
  useLayoutEffect(() => {
    changedAt.current = performance.now()
  }, [found.yours, found.more, found.looking])

  const safe = useCallback(
    <A extends unknown[]>(run: (...args: A) => void) =>
      (...args: A) => {
        if (performance.now() - changedAt.current < SETTLE_MS) return
        run(...args)
      },
    [],
  )

  return { ...found, foods: [...found.yours, ...found.more], safe }
}

/** Saved foods first, then Open Food Facts and USDA below them. */
export const useFoodSearch = (query: string): FoodSearch => useTwoStepSearch(query, (q) => parseServingQuery(q)?.term ?? q, searchSaved, search)

/** For a Name box: my foods, then the food database below them. Stores nothing. */
export const useNameSearch = (query: string): FoodSearch =>
  useTwoStepSearch(query, (q) => q, (q) => searchFoods(q, false), (q) => searchFoods(q))

import { db, foodIdFor, FOOD_HABITS, type Food, type Entry, type Meal, type Micros, type ServingSize } from './db.ts'
import { extrasFor, isSuspect, round1, scale } from './nutrition.ts'
import { GOOD_FIT, MATCH_THRESHOLD, allWordsIn, brandNamed, correctTypos, closeToGuess, everydayQuery, formPenalty, genericScore, nameLength, nameScore, notTheFood, remoteRank, safeShorterNames } from './match.ts'
import { workerFetch } from './ai.ts'
import { createCache } from './lookupCache.ts'
import { offBarcodeOnce, offSearch } from './openfoodfacts.ts'
import { BarcodeUnreachable, barcodeForms, patiently, sameBarcode, withMissing } from './barcodes.ts'
import { allFoods, compareMine, isMine, isOwn, markUsed, mineToo, saveHabit, shareFood } from './myFoods.ts'

const REMOTE_MATCH_THRESHOLD = 0.9

interface UsdaResult {
  fdcId?: number
  name: string
  brand?: string
  gtin?: string
  servingGrams?: number
  per100g: Food['per100g']
}

/** USDA FoodData Central via the Worker (the key never reaches the browser). */
async function usdaSearch(query: string): Promise<Food[]> {
  try {
    const { foods } = await workerFetch<{ foods: UsdaResult[] }>(`/usda/search?q=${encodeURIComponent(query)}`)
    return foods.map((f) => ({
      name: f.name,
      brand: f.brand,
      barcode: f.gtin || undefined,
      per100g: f.per100g,
      defaultServingGrams: f.servingGrams ?? 100,
      ...(f.fdcId && { fdcId: f.fdcId }),
      ...(f.servingGrams && f.brand && { servings: [{ label: '1 serving', grams: f.servingGrams }] }),
      source: 'usda' as const,
      suspect: isSuspect(f.per100g),
    }))
  } catch {
    return []
  }
}


let cacheQueue: Promise<unknown> = Promise.resolve()

/** USDA's common sizes for a food, saved with it so they work offline. Asked once, quietly, and never holds anything up. */
export async function addUsdaSizes(food: Food): Promise<void> {
  if (food.source !== 'usda' || !food.fdcId || !food.id || (food.servings?.length && food.per100g.micros)) return
  try {
    const { portions, micros } = await workerFetch<{ portions?: ServingSize[]; micros?: Micros }>(`/usda/portions?id=${food.fdcId}`)
    const newSizes = !food.servings?.length && !!portions?.length
    const newMicros = !food.per100g.micros && !!micros
    if (newSizes || newMicros) await db.foods.update(food.id, { ...(newSizes && { servings: portions }), ...(newMicros && { per100g: { ...food.per100g, micros } }) })
  } catch {
    // No sizes this time; the built-in everyday sizes still work.
  }
}

/** Store a remote food in the local foods table (once); returns the stored row. */
export function cacheFood(food: Food): Promise<Food> {
  const run = async (): Promise<Food> => {
    const existing = food.barcode
      ? await db.foods.where('barcode').equals(food.barcode).first()
      : await db.foods
          .where('name')
          .equals(food.name)
          .filter((f) => f.source === food.source && f.brand === food.brand)
          .first()
    const stored = existing ? await mineToo(existing) : await saveFood(food)
    void addUsdaSizes(stored)
    return stored
  }
  const p = cacheQueue.then(run)
  cacheQueue = p.catch(() => undefined)
  return p
}

const sameFood = (f: Food): string => `${f.name}|${f.brand ?? ''}|${f.barcode ?? ''}`.toLowerCase()

function unique(foods: Food[]): Food[] {
  const seen = new Set<string>()
  return foods.filter((f) => !seen.has(sameFood(f)) && seen.add(sameFood(f)))
}

/** The food database barely changes, so a week-old answer is as good as a new one. */
const lookups = createCache<Food[]>('food-lookups', 7, 150)

/** Open Food Facts then USDA, not yet stored as foods. An empty answer may just mean no connection, so it isn't remembered. */
export async function remoteSearch(query: string): Promise<Food[]> {
  const known = lookups.get(query)
  if (known) return known
  const everyday = everydayQuery(query)
  const [off, usda, more] = await Promise.all([offSearch(query), usdaSearch(query), everyday ? usdaSearch(everyday) : []])
  const found = unique([...off, ...usda, ...more])
  if (found.length) lookups.set(query, found.slice(0, 30))
  return found
}

const matchScore = (query: string, f: Food): number => Math.max(nameScore(query, f.name), f.source === 'usda' && !f.brand ? genericScore(query, f.name) : 0)

/**
 * Only food-database results that really are what I typed, by the same check matchFood uses. The extra
 * "raw" or "cooked" search must still match my own words, so "rrrrr" can't bring back every raw food.
 */
export const matching = (query: string, foods: Food[], corrected?: string): Food[] =>
  foods.filter((f) => [query, ...(corrected ? [corrected] : [])].some((q) => matchScore(q, f) >= REMOTE_MATCH_THRESHOLD || allWordsIn(q, f.name, f.brand)))

/** Ask the food databases for what I typed and, if a word looks misspelled, for the likely right spelling too. */
async function remoteWithTypos(q: string): Promise<{ found: Food[]; corrected?: string }> {
  const corrected = correctTypos(q, (await allFoods()).map((f) => f.name))
  const [found, more] = await Promise.all([remoteSearch(q), corrected ? remoteSearch(corrected) : []])
  return { found: unique([...found, ...more]), corrected }
}

/** The everyday version first. */
const compareEveryday =
  (query: string) =>
  (a: Food, b: Food): number =>
    formPenalty(query, a.name) - formPenalty(query, b.name) || remoteRank(query, a) - remoteRank(query, b) || nameLength(a.name) - nameLength(b.name)

/** Foods that really are what was asked for come first, then anything else the search turned up. */
const bestFirst = (query: string, foods: Food[]): Food[] => {
  const compare = compareEveryday(query)
  const close = (f: Food): number => (matchScore(query, f) >= REMOTE_MATCH_THRESHOLD ? 0 : 1)
  return [...foods].sort((a, b) => close(a) - close(b) || compare(a, b))
}

/**
 * My saved foods first, then Open Food Facts and USDA results that match what I typed.
 * Nothing is saved just for being shown: a result is saved only once it's picked, logged or added somewhere.
 */
export async function search(query: string): Promise<Food[]> {
  const q = query.trim()
  if (q.length < 2) return []
  const saved = await searchSaved(q)
  const known = new Set(saved.map(sameFood))
  const { found, corrected } = await remoteWithTypos(q)
  const remote = bestFirst(corrected ?? q, matching(q, found, corrected)).filter((f) => !known.has(sameFood(f)))
  return [...saved, ...remote].slice(0, 25)
}

/** A stable key for a food in a list, whether or not it has been saved yet. */
export const foodKey = (f: Food): string => f.id ?? `new:${sameFood(f)}|${f.source}`

/** Saved barcode, then Open Food Facts, then USDA branded. */
export async function lookupBarcode(code: string): Promise<Food | undefined> {
  // Found once by anyone in the family, so never looked up again.
  const saved = (await db.foods.where('barcode').anyOf(barcodeForms(code)).first()) ?? (await db.foods.filter((f) => sameBarcode(f.barcode, code)).first())
  if (saved) {
    const food = await mineToo(saved)
    await shareFood(food.id!)
    return food
  }
  const hit = await findBarcode(code)
  if (!hit) return undefined
  // A scanned food joins the family library straight away.
  const food = await cacheFood({ ...hit, barcode: code })
  await shareFood(food.id!)
  return food
}

/** USDA's branded foods, searched by the barcode in its 12-digit form, compared ignoring leading zeros. */
async function usdaBarcode(code: string, signal: AbortSignal): Promise<Food | null> {
  const upc = barcodeForms(code).find((f) => f.length === 12) ?? code
  const lookup = workerFetch<{ foods: (UsdaResult & { missing?: (keyof Food['per100g'])[] })[] }>(`/usda/search?q=${encodeURIComponent(upc)}&barcode=1`)
  const stop = new Promise<never>((_, fail) => signal.addEventListener('abort', () => fail(new Error('timeout'))))
  const { foods } = await Promise.race([lookup, stop])
  const f = foods.find((x) => sameBarcode(x.gtin, code))
  if (!f) return null
  return withMissing({ name: f.name, brand: f.brand, barcode: f.gtin, per100g: f.per100g, defaultServingGrams: f.servingGrams ?? 100, source: 'usda', ...(f.fdcId && { fdcId: f.fdcId }), ...(f.servingGrams && { servings: [{ label: '1 serving', grams: f.servingGrams }] }) }, f.missing ?? [])
}

/**
 * Ask Open Food Facts (every form of the code) and USDA at the same time. The first full match wins; a product
 * with numbers missing is used if nothing better turns up. Throws BarcodeUnreachable when no database could answer.
 */
async function findBarcode(code: string): Promise<Food | undefined> {
  const checks = [...barcodeForms(code).map((f) => (s: AbortSignal) => offBarcodeOnce(f, s)), (s: AbortSignal) => usdaBarcode(code, s)]
  let answered = 0
  let partly: Food | undefined
  return new Promise((done, fail) => {
    let left = checks.length
    const settle = () => {
      if (--left > 0) return
      if (partly) done(partly)
      else if (answered) done(undefined)
      else fail(new BarcodeUnreachable())
    }
    for (const check of checks)
      patiently(check)
        .then((food) => {
          answered++
          if (food && !food.checkLabel?.length) done(food)
          else if (food) partly ??= food
        })
        .catch(() => undefined)
        .finally(settle)
  })
}

/**
 * Best known food for a name: a saved food that fits, then a confident remote hit; undefined if none.
 * `guess` is the AI's own estimate. A food whose calories are far from it is never used, so the estimate stays.
 */
export async function matchFood(name: string, guess?: { grams: number; calories: number }, skip?: (f: Food) => boolean): Promise<Food | undefined> {
  // Branded products only cached from a search (never logged) are not "mine"; skip them unless the brand was named.
  const isLeftover = (f: Food): boolean =>
    !!f.brand && !f.lastUsedAt && (f.source === 'off' || f.source === 'usda') && !brandNamed(name, f.brand)
  // A food the person said was wrong (skip) is never picked again.
  const believable = (f: Food): boolean => closeToGuess(f.per100g.calories, guess) && !skip?.(f)
  const saved = (await allFoods())
    .filter((f) => !isLeftover(f) && !skip?.(f) && !notTheFood(name, f.name))
    .map((f) => ({ f, s: matchScore(name, f), p: formPenalty(name, f.name) }))
    .filter((x) => x.s >= MATCH_THRESHOLD)
    .sort((a, b) => b.s - a.s || a.p - b.p || (b.f.lastUsedAt ?? 0) - (a.f.lastUsedAt ?? 0))
  const mine = saved.find((x) => x.p <= GOOD_FIT && believable(x.f))
  if (mine) return mine.f

  // Saved foods in the wrong form (dried apples for "apple") only get a turn after the everyday versions.
  const remote = (await remoteSearch(name)).filter((f) => matchScore(name, f) >= REMOTE_MATCH_THRESHOLD && !notTheFood(name, f.name))
  const others = saved.filter((x) => x.p > GOOD_FIT).map((x) => x.f)
  const best = [...remote, ...others].sort(compareEveryday(name)).find(believable)
  if (!best) return undefined
  return best.id ? best : cacheFood(best)
}

/**
 * The version of a food I log most often, such as "my" ketchup for "ketchup". Only my own habits count (they are
 * private to my profile). Every word I said must be in its name, and it can't be a different form of the food
 * (apple juice is not my usual apple).
 */
export async function usualFood(name: string, skip?: (f: Food) => boolean): Promise<Food | undefined> {
  const fits = (f: Food): boolean =>
    (matchScore(name, f) >= MATCH_THRESHOLD || allWordsIn(name, f.name, f.brand)) && formPenalty(name, f.name) < 10 && !notTheFood(name, f.name)
  return (await allFoods())
    .filter((f) => (f.useCount ?? 0) > 0 && !f.draft && fits(f) && !skip?.(f))
    .sort((a, b) => (b.useCount ?? 0) - (a.useCount ?? 0) || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))[0]
}

/** matchFood, then the shorter names when nothing fits. Says which name found it. */
export async function matchFoodSimpler(name: string, skip?: (f: Food) => boolean): Promise<{ food: Food; via?: string } | undefined> {
  const food = await matchFood(name, undefined, skip)
  if (food) return { food }
  for (const shorter of safeShorterNames(name)) {
    const found = await matchFood(shorter, undefined, skip)
    if (found) return { food: found, via: shorter }
  }
  return undefined
}

/** Keep a food in the family library, and any personal details on it as my own. */
export async function saveFood(food: Food): Promise<Food> {
  const id = food.id ?? foodIdFor(food)
  const libraryFood = { ...food, id }
  const personal = FOOD_HABITS.some((key) => food[key] !== undefined)
  for (const key of FOOD_HABITS) delete libraryFood[key]
  await db.foods.put(libraryFood)
  if (personal) await saveHabit({ ...food, id })
  return { ...food, id }
}

/** Remove a saved food. Entries already logged keep their own copy of the name and numbers. */
export async function deleteFood(food: Food): Promise<void> {
  if (!food.id) return
  await db.foods.delete(food.id)
  await db.habits.delete(food.id)
  if (food.source === 'recipe') await db.recipes.filter((r) => r.foodId === food.id).delete()
}

/** For a Name box: my own foods, then the family's, then the food database with the everyday version first. Nothing is stored until one is picked. */
export async function searchFoods(query: string, online = true): Promise<Food[]> {
  const q = query.trim()
  if (q.length < 2) return []
  const saved = await searchSaved(q, 50)
  const mine = saved.filter(isOwn).slice(0, 6)
  const family = saved.filter((f) => isMine(f) && !isOwn(f)).slice(0, 6)
  const known = new Set([...mine, ...family].map(sameFood))
  const typos = online ? await remoteWithTypos(q) : { found: [] as Food[], corrected: undefined }
  const remote = matching(q, typos.found, typos.corrected)
  const database = unique([...saved.filter((f) => !isMine(f)), ...remote]).filter((f) => !known.has(sameFood(f)))
  return [...mine, ...family, ...bestFirst(typos.corrected ?? q, database)].slice(0, 20)
}

/** Saved foods whose name or brand contains every word of the query: my own first, then the family's. */
export async function searchSaved(query: string, limit = 20): Promise<Food[]> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const all = await allFoods()
  const compare = compareMine()
  return all
    .filter((f) => {
      const hay = `${f.name} ${f.brand ?? ''}`.toLowerCase()
      return words.every((w) => hay.includes(w)) || allWordsIn(query, f.name, f.brand)
    })
    .sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)) || Number(isMine(b)) - Number(isMine(a)) || compare(a, b))
    .slice(0, limit)
}

/** How a food is named on a log entry. */
export const foodLabel = (food: Food): string => (food.brand ? `${food.name} (${food.brand})` : food.name)

export function entryFromFood(
  food: Food,
  grams: number,
  date: string,
  meal: Meal,
  extra: Partial<Entry> = {},
): Entry {
  return {
    date,
    meal,
    foodId: food.id,
    name: foodLabel(food),
    grams,
    ...scale(food.per100g, grams),
    ...extrasFor(food.per100g, grams),
    createdAt: Date.now(),
    ...extra,
  }
}

/** `remember`: keep this amount as the food's usual portion (not for "2 servings" style logging). Returns the new entry's id. */
export async function logFood(
  food: Food,
  grams: number,
  date: string,
  meal: Meal,
  extra: Partial<Entry> = {},
  remember = true,
): Promise<string> {
  const saved = food.id ? food : await saveFood(food)
  if (saved.id) await markUsed(saved.id, remember ? grams : undefined)
  return db.entries.add(entryFromFood(saved, grams, date, meal, extra)) as Promise<string>
}

/**
 * Ask the AI to estimate one food from words, such as "my aunt's lentil soup", and save it as an AI estimate,
 * because I asked for it. Throws a plain message if the AI can't be reached or finds nothing.
 */
export async function estimateFood(text: string): Promise<Food> {
  let items: { name: string; grams: number; calories: number; protein: number; carbs: number; fat: number }[]
  try {
    items = (await workerFetch<{ items: typeof items }>('/ai/parse-food', { text })).items ?? []
  } catch {
    throw new Error("Couldn't reach the AI just now. Try again, or create the food yourself.")
  }
  const item = items[0]
  if (!item || !(item.grams > 0)) throw new Error("The AI couldn't make out a food from that. Try describing it differently.")
  const per100g = { calories: round1((item.calories * 100) / item.grams), protein: round1((item.protein * 100) / item.grams), carbs: round1((item.carbs * 100) / item.grams), fat: round1((item.fat * 100) / item.grams) }
  return saveFood({ name: text.trim().slice(0, 120) || item.name, per100g, defaultServingGrams: item.grams, source: 'ai', suspect: isSuspect(per100g) })
}

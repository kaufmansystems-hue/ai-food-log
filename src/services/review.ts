import { db, type AssumedUsual, type Entry, type Food, type Macros, type Meal, type ServingSize, type UsualBrand } from './db.ts'
import { exactGrams, type TypedAmount } from './amounts.ts'
import { estimateMeal, parseFoodStream, type ParsedItem } from './ai.ts'
import { downscaleImage } from './image.ts'
import { entryFromFood, matchFood, saveFood } from './foods.ts'
import { markUsed } from './myFoods.ts'
import { createCache } from './lookupCache.ts'
import { per100gOf, scale } from './nutrition.ts'
import { amountWords, assumedOf, usualBrandFood } from './usualBrands.ts'

/** The longest meal description the AI worker accepts. */
export const MAX_LOG_TEXT = 600

/** One line on the "Does this look right?" screen. Nothing is saved until the user logs it. */
export interface ReviewItem {
  key: string
  /** the AI's own name for it; used to look for a known food */
  aiName: string
  name: string
  grams: number
  macros: Macros
  /** numbers are an AI guess (no known food behind them) or came from a photo */
  estimate: boolean
  /** known food this item was matched to */
  food?: Food
  /** the user changed it, so background matching must leave it alone */
  edited?: boolean
  fromPhoto?: boolean
  /** the amount exactly as I typed it, such as 200 kcal; kept when the food changes */
  typed?: TypedAmount
  /** the named size it was worked out from, such as "1 small banana" */
  size?: ServingSize
  /** a general food ("bread") taken as my usual brand, shown so it's never a silent guess */
  assumed?: AssumedUsual
}

/** Put my typed amount on an item, working out the grams from its food (or the AI's own numbers). */
export function applyTyped(item: ReviewItem, food?: Food): ReviewItem {
  if (!item.typed) return item
  const per100g = food?.per100g ?? per100gOf(item.macros, item.grams)
  const exact = exactGrams(item.typed, per100g, { name: food?.name ?? item.aiName, servings: food?.servings })
  if (!exact) return item
  return { ...item, grams: exact.grams, size: exact.size, macros: scale(per100g, exact.grams) }
}

interface ReviewWhen {
  date: string
  time: string
  meal: Meal
}

let counter = 0
const nextKey = (): string => `r${Date.now().toString(36)}${counter++}`

const fromParsed = (p: ParsedItem, fromPhoto: boolean): ReviewItem =>
  applyTyped({
    key: nextKey(),
    aiName: p.name,
    name: p.name,
    grams: p.grams,
    macros: { calories: p.calories, protein: p.protein, carbs: p.carbs, fat: p.fat },
    estimate: true,
    fromPhoto,
    ...(p.amount && p.unit && { typed: { amount: p.amount, unit: p.unit } }),
  })

/** An empty line for "Add another food": my own numbers, not an AI guess. */
export const blankReviewItem = (): ReviewItem => ({
  key: nextKey(),
  aiName: '',
  name: '',
  grams: 100,
  macros: { calories: 0, protein: 0, carbs: 0, fat: 0 },
  estimate: false,
  edited: true,
})

/** Open any food line in the same editor: a recipe ingredient or a food in a meal. */
export function lineAsItem(line: Macros & { name: string; grams: number; foodId?: string }, estimate = false): ReviewItem {
  const { name, grams, foodId, calories, protein, carbs, fat } = line
  const macros = { calories, protein, carbs, fat }
  return {
    key: nextKey(),
    aiName: name,
    name,
    grams,
    macros,
    estimate,
    food: foodId ? { id: foodId, name, per100g: per100gOf(macros, grams), defaultServingGrams: grams, source: 'user' } : undefined,
  }
}

/** The same words give the same foods, so a meal I log often needs no AI at all. */
const typedMeals = createCache<ParsedItem[]>('typed-meals', 30, 100)

/** Ask the AI about typed food. Each item comes back as soon as it is ready, as an estimate. Throws when the AI cannot be reached. */
export async function streamReviewItems(text: string, onItem: (item: ReviewItem) => void): Promise<void> {
  const known = typedMeals.get(text)
  if (known) {
    known.forEach((p) => onItem(fromParsed(p, false)))
    return
  }
  const parsed: ParsedItem[] = []
  await parseFoodStream(text, (p) => {
    parsed.push(p)
    onItem(fromParsed(p, false))
  })
  if (parsed.length) typedMeals.set(text, parsed)
}

/** Ask the AI what is in a meal photo. Every item is an estimate, and nothing is saved until it's checked. */
export async function photoReviewItems(photo: Blob): Promise<ReviewItem[]> {
  return (await estimateMeal(await downscaleImage(photo))).map((p) => fromParsed(p, true))
}

/** An item as a known food, at its current amount (my typed amount stays as typed). */
export function withFood(item: ReviewItem, food: Food): ReviewItem {
  const { name } = entryFromFood(food, item.grams, '', 'snack')
  const { assumed: _assumed, ...rest } = item
  return applyTyped({ ...rest, food, name, macros: scale(food.per100g, item.grams), estimate: food.source === 'ai' || !!item.fromPhoto }, food)
}

/** An item as my usual brand: its typical amount unless I said one. */
function asUsualBrand(item: ReviewItem, food: Food, brand: UsualBrand): ReviewItem {
  const grams = item.typed ? item.grams : brand.grams
  const next = withFood({ ...item, grams, macros: scale(per100gOf(item.macros, item.grams), grams) }, food)
  return { ...next, assumed: assumedOf(brand, item.typed ? amountWords(food, next.grams) : brand.amount) }
}

/**
 * Background refinement: swap an AI guess for a known food (mine first, then Open Food Facts / USDA). With the words
 * I typed, a general food I didn't say the type or brand of ("bread") is my usual brand, marked as assumed.
 */
export async function refineItem(item: ReviewItem, said?: string): Promise<ReviewItem> {
  if (said !== undefined && !item.fromPhoto) {
    const mine = await usualBrandFood(item.aiName, said).catch(() => undefined)
    if (mine) return asUsualBrand(item, mine.food, mine.brand)
  }
  const food = await matchFood(item.aiName, { grams: item.grams, calories: item.macros.calories }).catch(() => undefined)
  if (!food) return item
  const { name } = entryFromFood(food, item.grams, '', 'snack')
  // My typed amount stays exactly as typed; the grams follow the food's own numbers.
  return applyTyped({ ...item, food, name, macros: scale(food.per100g, item.grams), estimate: food.source === 'ai' || !!item.fromPhoto }, food)
}

/** Same food, new amount: macros follow the grams. */
export function withGrams(item: ReviewItem, grams: number): ReviewItem {
  return { ...item, grams, macros: scale(per100gOf(item.macros, item.grams), grams) }
}

async function entryForReview(item: ReviewItem, { date, time, meal }: ReviewWhen, createdAt: number): Promise<Entry> {
  const { food } = item
  if (food?.id) {
    const e = entryFromFood(food, item.grams, date, meal, { createdAt, time, estimate: item.estimate })
    const same = e.name === item.name && e.calories === item.macros.calories && e.protein === item.macros.protein && e.carbs === item.macros.carbs && e.fat === item.macros.fat
    await markUsed(food.id, item.edited ? item.grams : undefined)
    if (same) return e
  }
  const foodId =
    food?.id ??
    (
      await saveFood({
        name: item.name,
        per100g: per100gOf(item.macros, item.grams),
        defaultServingGrams: item.grams,
        source: item.edited ? 'user' : 'ai',
        lastUsedAt: Date.now(),
        useCount: 1,
      })
    ).id
  return { date, time, meal, foodId, name: item.name, grams: item.grams, ...item.macros, createdAt, estimate: item.estimate }
}

/** Log every reviewed item; returns the new entry ids (so the log can be undone). */
export async function logReviewItems(items: ReviewItem[], when: ReviewWhen): Promise<string[]> {
  const now = Date.now()
  const entries: Entry[] = []
  for (const [i, item] of items.entries()) entries.push(await entryForReview(item, when, now + i))
  return (await db.entries.bulkAdd(entries, { allKeys: true })) as string[]
}

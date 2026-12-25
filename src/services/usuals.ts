import { db, type AssumedUsual, type Food, type Meal } from './db.ts'
import { logFood } from './foods.ts'
import { allFoods, compareMine, foodById, saveHabit, usualGrams } from './myFoods.ts'
import { scale } from './nutrition.ts'
import { amountWords, assumedOf, assumedWords, usualBrandFood } from './usualBrands.ts'

export interface Usual {
  food: Food
  grams: number
  calories: number
}

/** Foods I have actually logged or pinned, most often / most recently first (pinned favorites lead). */
export async function usuals(limit = 12): Promise<Usual[]> {
  const compare = compareMine()
  return (await allFoods())
    .filter((f) => !!f.lastUsedAt || !!f.favorite)
    .sort(compare)
    .slice(0, limit)
    .map((food) => {
      const grams = usualGrams(food)
      return { food, grams, calories: scale(food.per100g, grams).calories }
    })
}

/** What a one-tap log did: undo reverses it; when a vague food was swapped for my usual brand, what was assumed. */
export type UsualUndo = (() => Promise<void>) & { food: Food; assumed?: AssumedUsual }

/**
 * One-tap log of a food at my usual amount. When the food is a general one ("Bread") and I have a usual brand for it,
 * my usual brand is logged instead, at its typical amount, and the result says so. Returns a function that fully
 * reverses it.
 */
export async function logUsual(food: Food, date: string, meal: Meal): Promise<UsualUndo> {
  const mine = await usualBrandFood(food.name, food.name).catch(() => undefined)
  const swap = mine && mine.food.id !== food.id ? mine : undefined
  const logged = swap?.food ?? food
  const before = logged.id ? await foodById(logged.id) : undefined
  const entryId = await logFood(logged, swap ? swap.brand.grams : usualGrams(food), date, meal)
  const undo = async () => {
    await db.entries.delete(entryId)
    if (before?.id) await saveHabit(before)
  }
  return Object.assign(undo, { food: logged, ...(swap && { assumed: assumedOf(swap.brand, amountWords(swap.food, swap.brand.grams)) }) })
}

/** "Logged Bread" or "Logged Whole wheat bread. Assumed your usual: …". */
export const loggedWords = (r: UsualUndo): string => (r.assumed ? `Logged ${r.food.name}. ${assumedWords(r.assumed)}` : `Logged ${r.food.name}`)

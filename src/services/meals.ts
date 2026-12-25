import { db, type Entry, type Meal, type SavedMeal, type SavedMealItem } from './db.ts'
import { mealForNow } from './mealTimes.ts'
import { extrasFor } from './nutrition.ts'
import { foodsById, markUsed, saveHabit } from './myFoods.ts'

/** Store the given entries (without ids or dates) under a name. */
export async function saveMeal(name: string, meal: Meal, entries: Entry[]): Promise<void> {
  const items = entries
    .filter((e) => !e.pending)
    .map(({ foodId, name, grams, calories, protein, carbs, fat }) => ({ foodId, name, grams, calories, protein, carbs, fat }))
  if (!items.length) return
  await db.meals.add({ name: name.trim() || 'My meal', meal, items, createdAt: Date.now() })
}

/** Add every item of a saved meal to the given day, under the meal for the current time. Returns a function that fully reverses it. */
export const logSavedMeal = (saved: SavedMeal, date: string): Promise<() => Promise<void>> => logMealItems(saved.items, date)

/**
 * Log these foods, such as a saved meal changed for this time only. The saved meal itself is never touched.
 * Returns a function that fully reverses it.
 */
export async function logMealItems(items: SavedMealItem[], date: string): Promise<() => Promise<void>> {
  const now = Date.now()
  const meal = mealForNow()
  const ids = items.flatMap((i) => (i.foodId ? [i.foodId] : []))
  const before = await foodsById(ids)
  const entryIds = await db.entries.bulkAdd(
    items.map((i, k) => {
      const food = before.find((f) => f?.id === i.foodId)
      return { ...i, ...(food && extrasFor(food.per100g, i.grams)), date, meal, createdAt: now + k }
    }),
    { allKeys: true },
  )
  for (const id of ids) await markUsed(id)
  return async () => {
    await db.entries.bulkDelete(entryIds as string[])
    for (const food of before) if (food?.id) await saveHabit(food)
  }
}

export async function createSavedMeal(name: string, meal: Meal, items: SavedMealItem[]): Promise<void> {
  await db.meals.add({ name: name.trim(), meal, items, createdAt: Date.now() })
}

/** Change a saved meal. Foods already logged from it are separate copies and stay as they are. */
export async function updateSavedMeal(id: string, name: string, meal: Meal, items: SavedMealItem[]): Promise<void> {
  await db.meals.update(id, { name: name.trim(), meal, items })
}

export async function deleteSavedMeal(id: string): Promise<void> {
  await db.meals.delete(id)
}

import { db, type Food, type Meal } from './db.ts'
import { logFood } from './foods.ts'
import { isSuspect, round1 } from './nutrition.ts'

export interface QuickAddValues {
  name: string
  calories: number
  protein: number
  carbs?: number
  fat?: number
}

/**
 * Log typed-in numbers right away and keep them in My Foods.
 * The numbers are for one portion, stored as a 100 g food, so logging it again adds the same numbers.
 */
export async function quickAdd(v: QuickAddValues, date: string, meal: Meal): Promise<Food> {
  const name = v.name.trim() || `Quick add ${Math.round(v.calories)} kcal`
  const per100g = {
    calories: round1(v.calories),
    protein: round1(v.protein),
    carbs: round1(v.carbs ?? 0),
    fat: round1(v.fat ?? 0),
  }
  const existing = await db.foods
    .where('name')
    .equals(name)
    .filter((f) => f.source === 'user' && !f.brand && f.defaultServingGrams === 100 && JSON.stringify(f.per100g) === JSON.stringify(per100g))
    .first()
  const food: Food = existing ?? {
    name,
    per100g,
    defaultServingGrams: 100,
    source: 'user',
    suspect: v.carbs != null && v.fat != null && isSuspect(per100g),
  }
  await logFood(food, 100, date, meal, {}, false)
  return food
}

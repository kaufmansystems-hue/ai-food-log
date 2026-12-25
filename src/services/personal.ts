/*
 * What someone most likely means when they name a food in the chat: the family's recipes and foods (finished or not),
 * the foods they log, their saved meals, and what they usually have at this time of day, before any food database.
 * The diary and history are read on this device only. Since Dec 4 2026 (asked for, after "two coffees" came out as
 * 2 cups), the AI is also sent the NAMES and SERVING SIZES of the family's foods and recipes, and which pairs I often
 * log together, so it uses my own foods and servings. Never the diary, weights or anything else.
 */
import { db, type Food, type SavedMeal } from './db.ts'
import { allWordsIn, formPenalty, mainWord, nameScore, nameWords, notTheFood, MATCH_THRESHOLD } from './match.ts'
import { allFoods } from './myFoods.ts'
import { mealForNow } from './mealTimes.ts'

/** Words that point at someone's own food rather than being part of its name: "my chili", "the usual oatmeal". */
const POINTERS = /\b(my|our|the|usual|regular|same|homemade|home made)\b/gi

/** A food name without "my", "the" and the like. */
export const withoutPointers = (s: string): string => s.replace(POINTERS, ' ').replace(/\s+/g, ' ').trim()

/** How many days of diary to read for what I have at this time of day. */
const HABIT_DAYS = 60

/** How many times each food was logged at this meal (breakfast, lunch...) lately. */
async function countsAtThisMeal(): Promise<Map<string, number>> {
  const since = new Date(Date.now() - HABIT_DAYS * 86_400_000).toISOString().slice(0, 10)
  const slot = mealForNow()
  const counts = new Map<string, number>()
  await db.entries
    .where('date')
    .aboveOrEqual(since)
    .each((e) => {
      if (e.meal === slot && e.foodId) counts.set(e.foodId, (counts.get(e.foodId) ?? 0) + 1)
    })
  return counts
}

/**
 * How well one of my foods fits a name: 2 when its full name was said, 1 when it fits, 0 not at all.
 * "chili" fits "Turkey chili" (every word said is in it, and it is a chili), but "rice" doesn't fit "Rice pudding".
 * Among foods that fit, the one I most likely mean is picked after this (time of day, how often), not the closest
 * spelling: plain "ketchup" is the ketchup I always have.
 */
function fit(said: string, message: string, food: Food): number {
  if (formPenalty(said, food.name) >= 10) return 0
  const main = mainWord(food.name)
  const saysMain = !!main && nameWords(said).includes(main)
  const full = withoutPointers(food.name)
  if (saysMain && (nameScore(said, full) === 1 || (message && allWordsIn(full, message)))) return 2
  if (nameScore(said, food.name) >= MATCH_THRESHOLD) return 1
  if (saysMain && allWordsIn(said, food.name)) return 1
  return 0
}

/** Whether one of the family's foods fits a name said in the chat, as personalFood decides it. */
export const fitsName = (name: string, message: string, food: Food): boolean => fit(withoutPointers(name), withoutPointers(message), food) > 0

export interface Personal {
  food: Food
  /** one I have logged before, so my usual amount can be used */
  usual: boolean
}

/**
 * A food the family keeps: a recipe, a food someone made or saved, or one someone has logged. Search results that
 * were only stored on the way (a USDA or Open Food Facts food nobody has used) don't count.
 */
export const familyKeeps = (f: Food): boolean =>
  f.source === 'recipe' || !!f.shared || (f.useCount ?? 0) > 0 || !!f.lastUsedAt || (f.source !== 'usda' && f.source !== 'off')

/**
 * The family's food for a name: a recipe of ours, a food in My Foods, or one I have logged. The best fit wins; then a
 * finished one over an unfinished recipe; then what I have most at this meal, then what I log most, then a recipe,
 * then the most recent. Unfinished recipes (often from Cronometer, with an ingredient not linked) still count, so the
 * chat knows them; their row says so.
 */
export async function personalFood(name: string, message = '', skip?: (f: Food) => boolean): Promise<Personal | undefined> {
  const said = withoutPointers(name)
  if (!/[a-z]{3}/i.test(said)) return undefined
  const words = withoutPointers(message)
  const ours = (await allFoods()).filter((f) => familyKeeps(f) && !skip?.(f) && !notTheFood(said, f.name))
  const fitting = ours.map((food) => ({ food, fit: fit(said, words, food) })).filter((x) => x.fit > 0)
  if (!fitting.length) return undefined
  const atMeal = await countsAtThisMeal()
  const best = fitting.sort(
    (a, b) =>
      b.fit - a.fit ||
      Number(!!a.food.draft) - Number(!!b.food.draft) ||
      (atMeal.get(b.food.id!) ?? 0) - (atMeal.get(a.food.id!) ?? 0) ||
      (b.food.useCount ?? 0) - (a.food.useCount ?? 0) ||
      Number(b.food.source === 'recipe') - Number(a.food.source === 'recipe') ||
      (b.food.lastUsedAt ?? 0) - (a.food.lastUsedAt ?? 0),
  )[0]
  return { food: best.food, usual: (best.food.useCount ?? 0) > 0 }
}

/**
 * One of my saved meals, when that is what was named: "my protein breakfast" for a saved meal called
 * "Protein breakfast". Only a name of two or more words counts, so plain "breakfast" never brings in a whole meal.
 */
export async function savedMealFor(name: string, message = ''): Promise<SavedMeal | undefined> {
  const said = withoutPointers(name)
  const words = withoutPointers(message)
  return (await db.meals.toArray()).find((m) => {
    const mealName = withoutPointers(m.name)
    if (nameWords(mealName).length < 2) return false
    return nameScore(said, mealName) >= 0.9 || (allWordsIn(mealName, said) && allWordsIn(mealName, words))
  })
}

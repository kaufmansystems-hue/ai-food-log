import Dexie from 'dexie'
import { db, getSettings, openProfileId, FOOD_HABITS, type Food, type FoodHabit } from './db.ts'

const DAY_MS = 86_400_000
/** Choose a different amount this many times and it becomes the new usual. */
const LEARN_AFTER = 3

/** Saved or logged by me; excludes foods that were only cached from an Open Food Facts / USDA search. */
export const isMine = (f: Food): boolean => !!f.lastUsedAt || (f.source !== 'off' && f.source !== 'usda')

/** Mine rather than just the family's: I have used it, pinned it, or added it myself. */
export const isOwn = (f: Food): boolean => !!f.lastUsedAt || !!f.favorite || (isMine(f) && (!f.updatedBy || f.updatedBy === openProfileId()))

/** The amount I normally log: my last custom amount, otherwise the default serving. */
export const usualGrams = (f: Food): number => f.usualGrams ?? f.defaultServingGrams

/** Higher = used more often and more recently (the use count fades over a couple of weeks). */
export function frecency(f: Food, now = Date.now()): number {
  if (!f.lastUsedAt) return 0
  const days = Math.max(0, (now - f.lastUsedAt) / DAY_MS)
  return (f.useCount ?? 1) / (1 + days / 14)
}

/** Favorites first, then most used / most recent, then by name. */
export const compareMine =
  (now = Date.now()) =>
  (a: Food, b: Food): number =>
    Number(!!b.favorite) - Number(!!a.favorite) ||
    frecency(b, now) - frecency(a, now) ||
    (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) ||
    a.name.localeCompare(b.name)

const withHabit = (food: Food, habit?: FoodHabit): Food => {
  const mine = { ...food }
  for (const key of FOOD_HABITS) if (habit?.[key] !== undefined) Object.assign(mine, { [key]: habit[key] })
  return mine
}

/** The family's foods, each with my own use of it. */
export async function allFoods(): Promise<Food[]> {
  const [foods, habits] = await Promise.all([db.foods.toArray(), db.habits.toArray()])
  const mine = new Map(habits.map((h) => [h.foodId, h]))
  return foods.map((f) => withHabit(f, mine.get(f.id!)))
}

/** A saved food with my own use of it. */
export async function foodById(id: string): Promise<Food | undefined> {
  const [food, habit] = await Promise.all([db.foods.get(id), db.habits.get(id)])
  return food && withHabit(food, habit)
}

export const foodsById = (ids: string[]): Promise<(Food | undefined)[]> => Promise.all(ids.map(foodById))

/** Add my own use to a food that was just read. */
export const mineToo = async (food: Food): Promise<Food> => withHabit(food, await db.habits.get(food.id!))

/** Keep my own use of a food exactly as it is in `food`. */
export async function saveHabit(food: Food): Promise<void> {
  const habit: FoodHabit = { foodId: food.id! }
  for (const key of FOOD_HABITS) if (food[key] !== undefined) Object.assign(habit, { [key]: food[key] })
  await db.habits.put(habit)
}

/** A food someone has used belongs to the family, wherever it came from. */
export async function shareFood(id: string): Promise<void> {
  const food = await db.foods.get(id)
  if (food && !food.shared && (food.source === 'off' || food.source === 'usda')) await db.foods.update(id, { shared: true })
}

async function changeHabit(id: string, change: (f: Food) => void): Promise<void> {
  const food = await foodById(id)
  if (!food) return
  change(food)
  await saveHabit(food)
}

export async function myFoods(limit = 20): Promise<Food[]> {
  return (await allFoods()).filter(isMine).sort(compareMine()).slice(0, limit)
}

/** Close enough to count as the same amount (a kitchen scale never reads exactly the same twice). */
const sameAmount = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(2, b * 0.05)

function setUsual(f: Food, grams: number): void {
  delete f.pendingGrams
  delete f.pendingCount
  if (grams === f.defaultServingGrams) delete f.usualGrams
  else f.usualGrams = grams
}

/** One amount I chose. Matching the usual is not a vote, so one-tap logs never undo what is being learned. */
function noteAmount(f: Food, grams: number): void {
  if (sameAmount(grams, usualGrams(f))) return
  f.pendingCount = f.pendingGrams != null && sameAmount(grams, f.pendingGrams) ? (f.pendingCount ?? 0) + 1 : 1
  f.pendingGrams = grams
  if (f.pendingCount >= LEARN_AFTER) setUsual(f, grams)
}

const learningOn = async (): Promise<boolean> => (await getSettings()).learning !== false

export async function markUsed(id: string, grams?: number): Promise<void> {
  const learning = await learningOn()
  await shareFood(id)
  await changeHabit(id, (f) => {
    const first = !f.lastUsedAt && f.usualGrams == null
    f.useCount = (f.useCount ?? (f.lastUsedAt ? 1 : 0)) + 1
    f.lastUsedAt = Date.now()
    if (grams == null || !learning) return
    if (first) setUsual(f, grams)
    else noteAmount(f, grams)
  })
}

/** I changed the amount of something already logged. */
export async function noteCorrection(id: string, grams: number): Promise<void> {
  if (await learningOn()) await changeHabit(id, (f) => noteAmount(f, grams))
}

/** I typed my usual amount myself, so it applies straight away. */
export async function setUsualAmount(id: string, grams: number): Promise<void> {
  await changeHabit(id, (f) => setUsual(f, grams))
}

export async function toggleFavorite(food: Food): Promise<void> {
  if (!food.id) return
  await shareFood(food.id)
  await changeHabit(food.id, (f) => (f.favorite = !f.favorite))
}

/** Remember the size I logged a food in, such as "2 scoops", or grams when unit is empty. */
export async function rememberUnit(id: string, unit: string): Promise<void> {
  await changeHabit(id, (f) => {
    if (unit) f.usualUnit = unit
    else delete f.usualUnit
  })
}

/** Add a size of my own to a family food, such as "1 bowl" = 250 g. */
export async function addSize(id: string, size: { label: string; grams: number }): Promise<void> {
  const food = await db.foods.get(id)
  if (!food) return
  const others = (food.servings ?? []).filter((s) => s.label.toLowerCase() !== size.label.toLowerCase())
  await db.foods.update(id, { servings: [...others, size] })
}

/**
 * Food-database results that earlier searches saved on this device although nobody picked, logged or used them:
 * from Open Food Facts or USDA, never shared, never used by me, and not in any of my entries, my saved meals or the
 * family's recipes. They never synced, so each device has its own. Only counted here: nothing is removed.
 */
export async function unusedSearchResults(): Promise<Food[]> {
  const [foods, habits, entries, meals, recipes] = await Promise.all([db.foods.toArray(), db.habits.toArray(), db.entries.toArray(), db.meals.toArray(), db.recipes.toArray()])
  const used = new Set<string>([
    ...habits.filter((h) => h.lastUsedAt || h.favorite).map((h) => h.foodId),
    ...entries.flatMap((e) => (e.foodId ? [e.foodId] : [])),
    ...meals.flatMap((m) => m.items.flatMap((i) => (i.foodId ? [i.foodId] : []))),
    ...recipes.flatMap((r) => [...(r.foodId ? [r.foodId] : []), ...r.ingredients.flatMap((i) => (i.foodId ? [i.foodId] : []))]),
  ])
  return foods.filter((f) => (f.source === 'off' || f.source === 'usda') && !f.shared && !f.lastUsedAt && !used.has(f.id!))
}

/**
 * Remove the unused search results counted above, once per device, as the owner asked. Every person's data on this
 * device is checked first, so nothing anyone used is touched. These never synced, so no other device is affected.
 * Gives how many were removed.
 */
export async function removeUnusedSearchResults(): Promise<number> {
  const candidates = await unusedSearchResults()
  if (!candidates.length) return 0
  // Other people on this device might have used one, so read their diaries and meals too.
  const used = new Set<string>()
  const names = typeof indexedDB.databases === 'function' ? (await indexedDB.databases()).map((d) => d.name ?? '') : []
  for (const name of names.filter((n) => n.startsWith('food-log-profile-'))) {
    const other = new Dexie(name)
    try {
      await other.open()
      for (const table of ['entries', 'meals', 'habits']) {
        if (!other.tables.some((t) => t.name === table)) continue
        for (const row of (await other.table(table).toArray()) as { foodId?: string; items?: { foodId?: string }[]; lastUsedAt?: number }[]) {
          if (row.foodId && (table !== 'habits' || row.lastUsedAt)) used.add(row.foodId)
          row.items?.forEach((i) => i.foodId && used.add(i.foodId))
        }
      }
    } finally {
      other.close()
    }
  }
  const gone = candidates.filter((f) => !used.has(f.id!)).map((f) => f.id!)
  await db.foods.bulkDelete(gone)
  return gone.length
}

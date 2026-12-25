import { db, getSettings, saveSettings, type Food, type Meal, type SavedMeal } from './db.ts'
import { logSavedMeal } from './meals.ts'
import { foodsById, usualGrams } from './myFoods.ts'
import { mealForNow, scale, sumMacros } from './nutrition.ts'
import { logUsual, usuals, type Usual } from './usuals.ts'
import { shiftDate, todayStr } from './dates.ts'

/** How far back suggestions look. */
const HISTORY_DAYS = 60
/** A food counts as a habit for a meal after this many logs at that meal. */
const MIN_AT_MEAL = 2
/** A pair counts as a combination after being logged together this many times. */
const MIN_TOGETHER = 3
const MAX_COMBOS = 2
const MAX_MEALS = 2

export interface Shortcut {
  key: string
  name: string
  calories: number
  detail: string
  hidden: boolean
  foods?: Food[]
  meal?: SavedMeal
}

export interface HabitFood extends Usual {
  key: string
  hidden: boolean
}

export interface Habits {
  /** the meal it is time for, when suggestions are on */
  slot?: Meal
  /** true when foods were moved up because of this time of day */
  timed: boolean
  foods: HabitFood[]
  shortcuts: Shortcut[]
}

const foodKey = (id: string | undefined): string => `food:${id}`

/** Everything here comes from what is saved on this phone; no AI is involved. */
async function allHabits(limit: number): Promise<Habits> {
  const settings = await getSettings()
  const hidden = new Set(settings.hiddenSuggestions ?? [])
  const plain = (await usuals(limit)).map((u) => ({ ...u, key: foodKey(u.food.id), hidden: hidden.has(foodKey(u.food.id)) }))
  if (settings.learning === false) return { timed: false, foods: plain, shortcuts: [] }

  const slot = mealForNow()
  const since = shiftDate(todayStr(), -HISTORY_DAYS)
  const history = (await db.entries.where('date').aboveOrEqual(since).toArray()).filter((e) => e.foodId && !e.pending)

  const atMeal = new Map<string, number>()
  const sittings = new Map<string, { meal: Meal; ids: Set<string> }>()
  for (const e of history) {
    const id = e.foodId!
    if (e.meal === slot) atMeal.set(id, (atMeal.get(id) ?? 0) + 1)
    const at = `${e.date}|${e.meal}`
    const sitting = sittings.get(at) ?? { meal: e.meal, ids: new Set<string>() }
    sittings.set(at, sitting.ids.add(id) && sitting)
  }
  const score = (u: Usual): number => {
    const n = atMeal.get(u.food.id!) ?? 0
    return n >= MIN_AT_MEAL ? n : 0
  }
  const foods = [...plain].sort((a, b) => Number(!!b.food.favorite) - Number(!!a.food.favorite) || score(b) - score(a))

  const pairs = new Map<string, { a: string; b: string; total: number; atSlot: number }>()
  for (const { meal, ids } of sittings.values()) {
    const list = [...ids].sort().slice(0, 12)
    list.forEach((a, i) =>
      list.slice(i + 1).forEach((b) => {
        const pair = pairs.get(`${a}+${b}`) ?? { a, b, total: 0, atSlot: 0 }
        pair.total++
        if (meal === slot) pair.atSlot++
        pairs.set(`${a}+${b}`, pair)
      }),
    )
  }
  const ranked = [...pairs.entries()].filter(([, p]) => p.total >= MIN_TOGETHER).sort(([, x], [, y]) => y.atSlot - x.atSlot || y.total - x.total)
  const combos: Shortcut[] = []
  let shown = 0
  for (const [ids, p] of ranked) {
    const key = `combo:${ids}`
    const isHidden = hidden.has(key)
    if (!isHidden && (p.atSlot === 0 || shown >= MAX_COMBOS)) continue
    const [a, b] = await foodsById([p.a, p.b])
    if (!a || !b) continue
    if (!isHidden) shown++
    combos.push({
      key,
      name: `${a.name} + ${b.name}`,
      calories: [a, b].reduce((sum, f) => sum + scale(f.per100g, usualGrams(f)).calories, 0),
      detail: 'Often logged together',
      hidden: isHidden,
      foods: [a, b],
    })
  }

  const meals: Shortcut[] = []
  shown = 0
  for (const meal of await db.meals.orderBy('name').toArray()) {
    const key = `meal:${meal.id}`
    const isHidden = hidden.has(key)
    if (!isHidden && (meal.meal !== slot || shown >= MAX_MEALS)) continue
    if (!isHidden) shown++
    meals.push({ key, name: meal.name, calories: sumMacros(meal.items).calories, detail: `Your usual ${slot}`, hidden: isHidden, meal })
  }

  return { slot, timed: foods.some((f) => !f.hidden && score(f) > 0), foods, shortcuts: [...meals, ...combos] }
}

/** What Your usuals shows right now. */
export async function suggestions(limit = 20): Promise<Habits> {
  const all = await allHabits(limit + ((await getSettings()).hiddenSuggestions?.length ?? 0))
  return { ...all, foods: all.foods.filter((f) => !f.hidden).slice(0, limit), shortcuts: all.shortcuts.filter((s) => !s.hidden) }
}

/** The same list with removed suggestions included, for the Manage panel. */
export const manageHabits = (): Promise<Habits> => allHabits(200)

/** One tap for a whole shortcut; the result reverses all of it. */
export async function logShortcut(s: Shortcut, date: string): Promise<() => Promise<void>> {
  if (s.meal) return logSavedMeal(s.meal, date)
  const undos: (() => Promise<void>)[] = []
  for (const food of s.foods ?? []) undos.push(await logUsual(food, date, mealForNow()))
  return async () => {
    for (const undo of undos.reverse()) await undo()
  }
}

async function setHidden(key: string, hide: boolean): Promise<void> {
  const others = ((await getSettings()).hiddenSuggestions ?? []).filter((k) => k !== key)
  await saveSettings({ hiddenSuggestions: hide ? [...others, key] : others })
}

export const hideSuggestion = (key: string): Promise<void> => setHidden(key, true)
export const showSuggestion = (key: string): Promise<void> => setHidden(key, false)

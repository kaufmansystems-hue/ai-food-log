import type { Meal } from './db.ts'

/*
 * The one place that decides which meal a time belongs to.
 * Each meal runs from its start to its end, and any time outside those windows is a snack.
 * Where two meals overlap, the one that starts first wins.
 */
export type MainMeal = Exclude<Meal, 'snack'>
export type MealStarts = Record<MainMeal, string>

export const MAIN_MEALS: MainMeal[] = ['breakfast', 'lunch', 'dinner']
export const DEFAULT_MEAL_STARTS: MealStarts = { breakfast: '05:00', lunch: '11:00', dinner: '17:00' }
export const DEFAULT_MEAL_ENDS: MealStarts = { breakfast: '10:00', lunch: '15:00', dinner: '21:00' }

const DAY_MINUTES = 24 * 60
const minutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

let starts = DEFAULT_MEAL_STARTS
let ends = DEFAULT_MEAL_ENDS

/** Keeps the app on my saved meal times. Called whenever settings are read or saved. */
export function applyMealTimes(savedStarts?: Partial<MealStarts>, savedEnds?: Partial<MealStarts>): void {
  starts = { ...DEFAULT_MEAL_STARTS, ...savedStarts }
  ends = { ...DEFAULT_MEAL_ENDS, ...savedEnds }
}

const nameOf = (meal: MainMeal): string => meal[0].toUpperCase() + meal.slice(1)

/** Anything odd about my meal times, in plain words. Nothing here stops me saving them. */
export function mealTimeProblems(s: MealStarts, e: MealStarts): string[] {
  const problems: string[] = []
  for (const meal of MAIN_MEALS) if (minutes(e[meal]) <= minutes(s[meal])) problems.push(`${nameOf(meal)} ends at ${formatTime(e[meal])}, which isn't after it starts at ${formatTime(s[meal])}. If that's not meant to run past midnight, change it.`)
  const fine = MAIN_MEALS.filter((meal) => minutes(e[meal]) > minutes(s[meal]))
  fine.forEach((a, i) =>
    fine.slice(i + 1).forEach((b) => {
      if (minutes(s[a]) < minutes(e[b]) && minutes(s[b]) < minutes(e[a])) problems.push(`${nameOf(a)} and ${b} overlap. Food in the overlap counts as whichever starts first.`)
    }),
  )
  return problems
}

export function mealForTime(time: string, s: MealStarts = starts, e: MealStarts = ends): Meal {
  const order = [...MAIN_MEALS].sort((a, b) => minutes(s[a]) - minutes(s[b]))
  const at = minutes(time)
  for (const meal of order) {
    const start = minutes(s[meal])
    // An end before its start runs past midnight.
    const end = minutes(e[meal]) <= start ? minutes(e[meal]) + DAY_MINUTES : minutes(e[meal])
    const t = at < start ? at + DAY_MINUTES : at
    if (t < end) return meal
  }
  return 'snack'
}

/** "HH:MM" on a 24-hour clock, as a time box uses. */
export function clockTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export const nowTime = (): string => clockTime(new Date())

export const mealForNow = (now = new Date()): Meal => mealForTime(clockTime(now))

/** When an entry was eaten. Older entries have no saved time, so it comes from when they were created. */
export const timeOfEntry = (entry: { time?: string; createdAt: number }): string => entry.time ?? clockTime(new Date(entry.createdAt))

/** "8:15 AM" */
export function formatTime(time: string): string {
  const [h, m] = time.split(':').map(Number)
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

/** A time for food added straight into a meal: now if it's that meal now, otherwise the middle of the meal. */
export function timeForMeal(meal: Meal, date: string, today: string): string {
  if (date === today && mealForNow() === meal) return nowTime()
  const [from, to] = meal === 'snack' ? [minutes(ends.lunch), minutes(starts.dinner)] : [minutes(starts[meal]), minutes(ends[meal])]
  const mid = to > from ? (from + to) / 2 : from
  const m = Math.round(mid) % DAY_MINUTES
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

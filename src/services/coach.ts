/*
 * The coach: a formula, not a person, and never the AI.
 * Starting targets, the weight trend, the weekly check-in, the week's calorie budget and "How much can I have?".
 * No database here, so every rule can be tested on its own.
 */
import type { CoachActivity, CoachGoal, CoachSettings, CoachSex, CoachStyle, Macros } from './db.ts'

export const LB_PER_KG = 2.20462
/** Calories in a pound of body weight, near enough. */
export const KCAL_PER_LB = 3500
const DAY = 86_400_000

export type Targets = Pick<Macros, 'calories' | 'protein' | 'carbs' | 'fat'>

// ---------- The questions ----------

export const GOALS: { id: CoachGoal; label: string }[] = [
  { id: 'lose', label: 'Lose fat' },
  { id: 'maintain', label: 'Stay the same' },
  { id: 'gain', label: 'Build muscle' },
  { id: 'reverse', label: 'Eat more again' },
]

/** lb a week; Stay the same and Eat more again have no pace. */
export const PACES: Record<CoachGoal, { label: string; pace: number }[]> = {
  lose: [
    { label: 'Gentle', pace: 0.5 },
    { label: 'Steady', pace: 1 },
    { label: 'Faster', pace: 1.5 },
  ],
  gain: [
    { label: 'Gentle', pace: 0.25 },
    { label: 'Steady', pace: 0.5 },
  ],
  maintain: [],
  reverse: [],
}

export const ACTIVITY: { id: CoachActivity; label: string; factor: number }[] = [
  { id: 'desk', label: 'Desk all day', factor: 1.2 },
  { id: 'walking', label: 'Some walking', factor: 1.375 },
  { id: 'feet', label: 'On my feet', factor: 1.55 },
  { id: 'very', label: 'Very active', factor: 1.725 },
]

export const STYLES: { id: CoachStyle; label: string }[] = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'highProtein', label: 'High protein' },
  { id: 'lowCarb', label: 'Low carb' },
  { id: 'keto', label: 'Keto' },
  { id: 'lowFat', label: 'Low fat' },
  { id: 'plant', label: 'Plant-based' },
]

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const goalLabel = (g: CoachGoal): string => GOALS.find((x) => x.id === g)!.label
export const styleLabel = (s: CoachStyle): string => STYLES.find((x) => x.id === s)!.label

// ---------- Starting targets ----------

/** The lowest the coach ever sets. */
export const floorFor = (sex: CoachSex): number => (sex === 'male' ? 1500 : 1200)

/** Mifflin-St Jeor resting burn, times how active. */
export function burnEstimate(c: Pick<CoachSettings, 'sex' | 'heightCm' | 'age' | 'activity'>, kg: number): number {
  const resting = 10 * kg + 6.25 * c.heightCm - 5 * c.age + (c.sex === 'male' ? 5 : -161)
  return Math.round(resting * ACTIVITY.find((a) => a.id === c.activity)!.factor)
}

/** Never lose more than 1% of body weight a week, whatever pace was picked. In lb a week. */
export const fastestLoss = (kg: number): number => 0.01 * kg * LB_PER_KG

const round10 = (n: number): number => Math.round(n / 10) * 10

/** Protein in grams per lb of body weight, never above 250 g. */
export function proteinFor(goal: CoachGoal, style: CoachStyle, kg: number): number {
  const perLb = style === 'highProtein' ? 1.1 : style === 'plant' ? 0.8 : goal === 'lose' || goal === 'gain' ? 0.9 : 0.8
  return Math.min(250, Math.round(perLb * kg * LB_PER_KG))
}

/** Fat and carbs for the calories left after protein, by eating style. */
export function macrosFor(calories: number, protein: number, style: CoachStyle): Targets {
  const rest = calories - protein * 4
  let fat: number
  let carbs: number
  if (style === 'lowCarb' || style === 'keto') {
    carbs = style === 'keto' ? 30 : 100
    fat = (rest - carbs * 4) / 9
  } else {
    fat = (calories * (style === 'lowFat' ? 0.2 : 0.3)) / 9
    carbs = (rest - fat * 9) / 4
  }
  // A very small target can't fit everything: what's missing comes out of the other one.
  if (carbs < 0) {
    fat += (carbs * 4) / 9
    carbs = 0
  }
  if (fat < 0) {
    carbs = Math.max(0, carbs + (fat * 9) / 4)
    fat = 0
  }
  return { calories, protein, carbs: Math.round(carbs), fat: Math.round(fat) }
}

export interface Start {
  targets: Targets
  burn: number
  floor: number
  /** set to the floor because the goal asked for less */
  atFloor: boolean
  /** the pace was slowed to 1% of body weight a week */
  capped: boolean
}

/**
 * Starting targets from the setup answers. `eaten` is the last 2 weeks' average, for Eat more again.
 * Weight is only used here, on the screen; it isn't kept.
 */
export function startingTargets(c: Pick<CoachSettings, 'goal' | 'pace' | 'sex' | 'heightCm' | 'age' | 'activity' | 'style'>, kg: number, eaten?: number | null): Start {
  const burn = burnEstimate(c, kg)
  const floor = floorFor(c.sex)
  const pace = c.goal === 'lose' ? Math.min(c.pace, fastestLoss(kg)) : c.pace
  const capped = c.goal === 'lose' && c.pace > fastestLoss(kg)
  let calories = c.goal === 'lose' ? burn - pace * 500 : c.goal === 'gain' ? burn + c.pace * 500 : c.goal === 'maintain' ? burn : Math.min(burn, eaten ?? burn - 300)
  calories = round10(calories)
  const atFloor = calories < floor
  if (atFloor) calories = floor
  const protein = proteinFor(c.goal, c.style, kg)
  return { targets: macrosFor(calories, protein, c.style), burn, floor, atFloor, capped }
}

// ---------- The weight trend ----------

export interface WeighIn {
  at: number
  kg: number
}

const dateOf = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const atNoon = (date: string): number => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, 12).getTime()
}
export const addDays = (date: string, n: number): string => dateOf(atNoon(date) + n * DAY)
const daysBetween = (a: string, b: string): number => Math.round((atNoon(b) - atNoon(a)) / DAY)

export interface TrendDay {
  date: string
  /** the smoothed weight */
  trend: number
  /** the day's own weigh-in, if any */
  kg?: number
}

/** Each day from the first weigh-in to today: the day's weigh-in, and the trend smoothed 0.1 a day. */
export function trendDays(weights: WeighIn[], today: string): TrendDay[] {
  if (!weights.length) return []
  const byDay = new Map<string, number[]>()
  for (const w of weights) if (w.kg > 0) byDay.set(dateOf(w.at), [...(byDay.get(dateOf(w.at)) ?? []), w.kg])
  const days = [...byDay.keys()].sort()
  if (!days.length || days[0] > today) return []
  const out: TrendDay[] = []
  let trend = 0
  for (let date = days[0]; date <= today; date = addDays(date, 1)) {
    const list = byDay.get(date)
    const kg = list ? list.reduce((a, b) => a + b, 0) / list.length : undefined
    trend = out.length ? (kg === undefined ? trend : trend + 0.1 * (kg - trend)) : kg!
    out.push({ date, trend, ...(kg !== undefined && { kg }) })
  }
  return out
}

/** At least two weeks between the first and last weigh-in, and three of them. */
export function enoughWeights(weights: WeighIn[], today: string): boolean {
  const days = [...new Set(weights.filter((w) => w.kg > 0 && dateOf(w.at) <= today).map((w) => dateOf(w.at)))].sort()
  return days.length >= 3 && daysBetween(days[0], days.at(-1)!) >= 14
}

/** A straight line through the last 3 weeks of the trend: lb a week, negative when losing. */
export function weeklyRate(days: TrendDay[]): number {
  const last = days.slice(-21)
  if (last.length < 2) return 0
  const n = last.length
  const xs = last.map((_, i) => i)
  const ys = last.map((d) => d.trend)
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0)
  return slope * 7 * LB_PER_KG
}

// ---------- The weekly check-in ----------

export type LoggedAnswer = 'all' | 'most' | 'few'

export interface DayEaten {
  date: string
  /** calories logged that day; null when nothing was */
  calories: number | null
  /** a fast was completed that day, which counts as a logged day */
  fasted?: boolean
}

export interface CheckInInput {
  coach: CoachSettings
  targets: Targets
  weights: WeighIn[]
  /** the check-in day */
  today: string
  /** the days before the check-in, oldest first; the last 7 are the week being checked */
  days: DayEaten[]
  answer: LoggedAnswer
}

export interface CheckInResult {
  changed: boolean
  /** calories up (+) or down (-) */
  change: number
  headline: string
  why: string
  /** the shorter reason kept in Past check-ins */
  note: string
  targets: Targets
  /** days of the last 7 with food or a finished fast */
  logged: number
  avgEaten: number | null
  /** lb a week, negative when losing; null without two weeks of weights */
  rate: number | null
  /** what the body really burns, worked out here and never kept; null when it can't be worked out yet */
  burn: number | null
  /** the coach would like to go lower, but it's at the floor */
  atFloor: boolean
  /** Eat more again reached maintenance: the goal becomes Stay the same */
  switchGoal?: CoachGoal
}

/** Days of the last 7 with food logged, or a finished fast. */
export const loggedDays = (days: DayEaten[]): number => days.slice(-7).filter((d) => d.fasted || (d.calories ?? 0) > 0).length

/** The average eaten a day, over the days something was logged. */
export function averageEaten(days: DayEaten[]): number | null {
  const logged = days.filter((d) => d.fasted || (d.calories ?? 0) > 0)
  return logged.length ? Math.round(logged.reduce((s, d) => s + (d.calories ?? 0), 0) / logged.length) : null
}

/** What the body really burns: the average eaten, plus what the trend lost (3,500 calories a lb). */
export function realBurn(avgEaten: number, rate: number): number {
  return Math.round(avgEaten - (rate / 7) * KCAL_PER_LB)
}

/** A change in calories, taken from carbs (from fat for Low carb and Keto). Protein stays the same. */
export function changeTargets(t: Targets, calories: number, style: CoachStyle): Targets {
  const delta = calories - t.calories
  let carbs = t.carbs
  let fat = t.fat
  if (style === 'lowCarb' || style === 'keto') fat += delta / 9
  else carbs += delta / 4
  if (carbs < 0) {
    fat += (carbs * 4) / 9
    carbs = 0
  }
  if (fat < 0) {
    carbs += (fat * 9) / 4
    fat = 0
  }
  return { calories, protein: t.protein, carbs: Math.round(Math.max(0, carbs)), fat: Math.round(Math.max(0, fat)) }
}

const MAX_STEP = 150
const STEP = 50
const REVERSE_STEP = 75

const same = (r: Omit<CheckInResult, 'changed' | 'change' | 'targets'>, t: Targets): CheckInResult => ({ ...r, changed: false, change: 0, targets: t })

/** The weekly check-in: compare the weight trend with what was eaten, and make a small change, or none. */
export function checkIn(input: CheckInInput): CheckInResult {
  const { coach, targets, weights, today, days, answer } = input
  const logged = loggedDays(days)
  const avgEaten = averageEaten(days.slice(-21))
  const floor = floorFor(coach.sex)
  const enough = enoughWeights(weights, today)
  const trend = trendDays(weights, today)
  const rate = enough ? weeklyRate(trend) : null
  const burn = enough && avgEaten !== null ? realBurn(avgEaten, rate!) : null
  const base = { logged, avgEaten, rate, burn, atFloor: false }
  const latestKg = [...weights].sort((a, b) => a.at - b.at).at(-1)?.kg

  // Eat more again: 75 more a week, up to the burn estimate from setup. Then the goal becomes Stay the same.
  // (Not the burn learned from the trend: with weight steady, that is just what's being eaten.)
  if (coach.goal === 'reverse') {
    const reach = latestKg ? burnEstimate(coach, latestKg) : null
    if (reach !== null && targets.calories + 10 >= reach) {
      return same(
        { ...base, headline: "You're at maintenance", why: 'Your calories have climbed back to about what your body burns. The coach now keeps you steady here: your goal is Stay the same.', note: 'Reached maintenance. Goal is now Stay the same.', switchGoal: 'maintain' },
        targets,
      )
    }
    const calories = round10(reach !== null ? Math.min(reach, targets.calories + REVERSE_STEP) : targets.calories + REVERSE_STEP)
    const next = changeTargets(targets, calories, coach.style)
    const change = calories - targets.calories
    return { ...base, changed: true, change, targets: next, headline: `Calories up ${change}`, why: 'Eating more again, a little each week, so your body gets used to it. Protein stays the same.', note: `Eating more again: up ${change} this week.` }
  }

  if (!enough)
    return same(
      { ...base, headline: 'Targets stay the same this week', why: 'The coach needs at least two weeks of weigh-ins to see a trend. Keep weighing in, and it will look again next week.', note: 'Not enough weigh-ins yet, so the coach waited.' },
      targets,
    )
  if (answer === 'most')
    return same(
      { ...base, headline: 'Targets stay the same this week', why: "A few days were missing, so the numbers can't show what really happened. The coach won't change anything on a partial week. Log every day this week and it will look again.", note: 'A few days were missing, so the coach waited for a full week.' },
      targets,
    )
  if (answer === 'few')
    return same(
      { ...base, headline: 'Targets stay the same this week', why: "Without a full week of logging, any change would be a guess. Your targets stay as they are. That's fine: just pick it back up this week.", note: 'Not a full week of logging, so the coach waited.' },
      targets,
    )
  if (logged < 6)
    return same(
      { ...base, headline: 'Targets stay the same this week', why: `The app saw food logged on only ${logged} of 7 days, so the coach waited for a full week. Log every day this week and it will look again.`, note: `Only ${logged} days were logged, so the coach waited for a full week.` },
      targets,
    )

  const kg = latestKg ?? 0
  const pace = coach.goal === 'lose' ? Math.min(coach.pace, fastestLoss(kg)) : coach.pace
  const gap = coach.goal === 'lose' ? -pace * 500 : coach.goal === 'gain' ? pace * 500 : 0
  const want = burn! + gap
  const diff = want - targets.calories
  if (Math.abs(diff) < STEP)
    return same({ ...base, headline: 'Right on pace', why: 'Your trend matches your goal. Nothing to change this week.', note: 'Right on pace. Nothing to fix.' }, targets)

  let step = Math.max(-MAX_STEP, Math.min(MAX_STEP, Math.round(diff / STEP) * STEP))
  let calories = targets.calories + step
  let atFloor = false
  if (calories < floor) {
    calories = Math.min(targets.calories, floor)
    step = calories - targets.calories
    atFloor = true
  }
  if (step === 0)
    return same(
      { ...base, atFloor: true, headline: 'At the lowest the coach will go', why: `Your calories are at ${floor.toLocaleString()}, the lowest the coach will set. To keep going, take a break at Stay the same, or Eat more again for a while.`, note: `At the floor of ${floor.toLocaleString()}, so no cut.` },
      targets,
    )

  const down = step < 0
  const words: Record<CoachGoal, [string, string]> = {
    lose: [
      'You logged every day and ate close to your target, but you are losing a little slower than your goal. A small cut keeps you on pace. Protein stays the same.',
      'You are losing faster than your goal. A little more food protects your energy and muscle. Protein stays the same.',
    ],
    gain: ['You are gaining faster than your goal. A small cut keeps it to lean gains. Protein stays the same.', 'You are gaining slower than your goal. A little more food keeps you on pace. Protein stays the same.'],
    maintain: ['Your weight is creeping up, so a small cut brings you back to steady. Protein stays the same.', 'Your weight is drifting down, so a little more food keeps you steady. Protein stays the same.'],
    reverse: ['', ''],
  }
  const notes: Record<CoachGoal, [string, string]> = {
    lose: ['Losing a little slower than your goal, with a full week logged. Small cut from carbs; protein stays.', 'Losing faster than your goal. A little more food protects your energy and muscle.'],
    gain: ['Gaining faster than your goal. Small cut; protein stays.', 'Gaining slower than your goal. A little more food.'],
    maintain: ['Weight creeping up. Small cut; protein stays.', 'Weight drifting down. A little more food.'],
    reverse: ['', ''],
  }
  const amount = Math.abs(step)
  const from = coach.style === 'lowCarb' || coach.style === 'keto' ? 'fat' : 'carbs'
  return {
    ...base,
    atFloor,
    changed: true,
    change: step,
    targets: changeTargets(targets, calories, coach.style),
    headline: down ? `Calories down ${amount}` : `Calories up ${amount}`,
    why: words[coach.goal][down ? 0 : 1] + (atFloor ? ` That brings you to ${floor.toLocaleString()}, the lowest the coach will go.` : ''),
    note: notes[coach.goal][down ? 0 : 1].replace('from carbs', `from ${from}`),
  }
}

// ---------- The check-in day ----------

/** The day this coach week began: the latest check-in day on or before today. */
export function weekStart(today: string, checkInDay: number): string {
  const day = new Date(atNoon(today)).getDay()
  return addDays(today, -((day - checkInDay + 7) % 7))
}

/** Days until the next check-in; 0 on check-in day. */
export const daysToCheckIn = (today: string, checkInDay: number): number => (checkInDay - new Date(atNoon(today)).getDay() + 7) % 7

/** A check-in is waiting: it's check-in day or later, and there's been none since this week began. Skipped ones keep waiting. */
export function checkInDue(today: string, c: Pick<CoachSettings, 'checkInDay' | 'startedOn'>, lastCheckIn?: string): boolean {
  const start = weekStart(today, c.checkInDay)
  // Started this week: the first check-in is next check-in day.
  if (c.startedOn >= start) return false
  return !lastCheckIn || lastCheckIn < start
}

// ---------- This week's calories ----------

export type BudgetKind = 'done' | 'plan' | 'big' | 'small' | 'fast'

export interface BudgetDay extends Targets {
  date: string
  kind: BudgetKind
  /** calories over (+) or under (-) an even day, as planned */
  extra: number
}

export interface BudgetInput {
  /** the day the week begins */
  start: string
  today: string
  targets: Targets
  floor: number
  style: CoachStyle
  keepProtein: boolean
  /** calories eaten on days already done */
  eaten: Record<string, number>
  /** bigger (+) or smaller (-) upcoming days */
  extra: Record<string, number>
  /** planned fast days this week */
  fastDays: string[]
  fastMode: 'out' | 'spread'
}

export interface Budget {
  days: BudgetDay[]
  /** the week's calories */
  budget: number
  /** a day had to stop at the floor, so the week can't move any further */
  atFloor: boolean
  /** the plain day, before any day was made bigger */
  even: number
}

/** A day's macros: protein the same every day when asked, and carbs and fat in the eating style's split. */
function dayMacros(calories: number, t: Targets, style: CoachStyle, keepProtein: boolean): Targets {
  if (calories <= 0) return { calories: 0, protein: 0, carbs: 0, fat: 0 }
  if (keepProtein) return macrosFor(calories, t.protein, style)
  const k = calories / t.calories
  return { calories, protein: Math.round(t.protein * k), carbs: Math.round(t.carbs * k), fat: Math.round(t.fat * k) }
}

/**
 * The week's calories, day by day. Done days are what was eaten. The rest of the budget is shared over the upcoming eating days;
 * a bigger day takes from the others evenly, and no day goes below the floor.
 */
export function weekBudget(input: BudgetInput): Budget {
  const { start, today, targets, floor, style, keepProtein, eaten, extra, fastDays, fastMode } = input
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const fast = new Set(fastDays.filter((d) => dates.includes(d)))
  const budget = targets.calories * 7 - (fastMode === 'out' ? targets.calories * fast.size : 0)
  const done = dates.filter((d) => d < today)
  const upcoming = dates.filter((d) => d >= today && !fast.has(d))
  const left = budget - done.reduce((s, d) => s + (eaten[d] ?? 0), 0)
  const even = upcoming.length ? left / upcoming.length : 0
  const moved = upcoming.filter((d) => extra[d])
  const others = upcoming.filter((d) => !extra[d])
  const cal = new Map<string, number>()
  let atFloor = false
  for (const d of moved) {
    const v = round10(even + extra[d])
    if (v < floor) atFloor = true
    cal.set(d, Math.max(floor, v))
  }
  // The other days share what's left in steps of 10, a step more on the first ones, and the last takes the odd few
  // calories, so the week adds up exactly and every day stays within 10 of the others.
  const rest = left - moved.reduce((s, d) => s + cal.get(d)!, 0)
  const tens = others.length ? Math.floor(rest / others.length / 10) * 10 : 0
  let extraTens = others.length ? Math.floor((rest - tens * others.length) / 10) : 0
  const odd = others.length ? rest - tens * others.length - extraTens * 10 : 0
  others.forEach((d, i) => {
    let v = tens + (extraTens-- > 0 ? 10 : 0) + (i === others.length - 1 ? odd : 0)
    if (v < floor) {
      atFloor = true
      v = floor
    }
    cal.set(d, v)
  })
  const days = dates.map((date): BudgetDay => {
    if (done.includes(date)) {
      const c = Math.round(eaten[date] ?? 0)
      return { date, kind: 'done', extra: 0, ...dayMacros(c, targets, style, keepProtein) }
    }
    if (fast.has(date)) return { date, kind: 'fast', extra: 0, calories: 0, protein: 0, carbs: 0, fat: 0 }
    const c = Math.round(cal.get(date) ?? 0)
    const e = extra[date] ?? 0
    return { date, kind: e > 0 ? 'big' : e < 0 ? 'small' : 'plan', extra: e, ...dayMacros(c, targets, style, keepProtein) }
  })
  return { days, budget, atFloor, even: Math.round(even) }
}

/** Can this upcoming day move by this much, without any day going below the floor? */
export function canMove(input: BudgetInput, date: string, by: number): boolean {
  const next = (input.extra[date] ?? 0) + by
  const plan = weekBudget({ ...input, extra: { ...input.extra, [date]: next } })
  const upcoming = plan.days.filter((d) => d.kind !== 'done' && d.kind !== 'fast')
  // At least one other day must be left to take up the difference.
  if (!upcoming.some((d) => d.date !== date && !(input.extra[d.date] ?? 0))) return next === 0
  return !plan.atFloor
}

// ---------- How much can I have? ----------

export type FitKey = 'calories' | 'protein' | 'carbs' | 'fat'
export const FIT_KEYS: { key: FitKey; label: string; unit: string }[] = [
  { key: 'calories', label: 'Calories', unit: '' },
  { key: 'protein', label: 'Protein', unit: ' g' },
  { key: 'carbs', label: 'Carbs', unit: ' g' },
  { key: 'fat', label: 'Fat', unit: ' g' },
]

export interface Fit {
  /** grams, rounded down to 5; null when the food has none of what was picked */
  grams: number | null
  /** what's left after logging it: negative is over */
  after: Record<FitKey, number>
}

/** The most of a food that fits what's left of one macro, rounded down to 5 g. */
export function fitAmount(per100g: Targets, left: Targets, key: FitKey): Fit {
  const per = per100g[key]
  if (!(per > 0)) return { grams: null, after: { calories: left.calories, protein: left.protein, carbs: left.carbs, fat: left.fat } }
  const grams = Math.max(0, Math.floor(((left[key] / per) * 100) / 5) * 5)
  const after = (k: FitKey) => {
    const v = left[k] - (per100g[k] * grams) / 100
    return k === 'calories' ? Math.round(v) : Math.round(v * 10) / 10
  }
  return { grams, after: { calories: after('calories'), protein: after('protein'), carbs: after('carbs'), fat: after('fat') } }
}

/** "150 g fills your protein": the amount that uses up whatever is closest to running out. Null when it has nothing in it. */
export function fitsLine(per100g: Targets, left: Targets): { grams: number; key: FitKey } | null {
  let best: { grams: number; key: FitKey } | null = null
  for (const { key } of FIT_KEYS) {
    const f = fitAmount(per100g, left, key)
    if (f.grams !== null && (!best || f.grams < best.grams)) best = { grams: f.grams, key }
  }
  return best
}

/** Kilograms in the person's unit, rounded to 0.1. */
export const inUnit = (kg: number, unit: 'lb' | 'kg'): number => Math.round((unit === 'kg' ? kg : kg * LB_PER_KG) * 10) / 10
export const toKg = (value: number, unit: 'lb' | 'kg'): number => (unit === 'kg' ? value : value / LB_PER_KG)

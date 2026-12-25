/*
 * The rules of fasting, with no database: stages, fast types, weekly plans, fasting drinks and eating times.
 * Kept apart so they can be tested on their own.
 */
import type { Entry, Fast, FastType, Feeling, Hunger, PlanKind, Planned, ProfileSettings } from './db.ts'

export const HOUR = 3_600_000
const MINUTE = 60_000

// ---------- Stages, as Dr. Jason Fung explains them ----------

export interface Stage {
  /** hours into the fast it begins */
  at: number
  name: string
  text: string
}

export const STAGES: Stage[] = [
  { at: 0, name: 'Digesting and settling', text: 'Insulin starts to fall as your last meal is absorbed.' },
  { at: 18, name: 'Burning stored sugar', text: 'Insulin is falling, and your liver is releasing its stored sugar (glycogen) for energy.' },
  { at: 20, name: 'Stores running low', text: 'Still living on stored sugar, which lasts roughly a day. Hunger comes in waves and passes.' },
  { at: 24, name: 'Making new sugar', text: 'Glycogen is mostly used up. Your liver starts making its own glucose (gluconeogenesis), and insulin drops clearly.' },
  { at: 36, name: 'Switching to fat', text: "Low insulin unlocks body fat for fuel, and ketosis begins. Your metabolism keeps running, it doesn't shut down." },
  { at: 48, name: 'Running on fat and ketones', text: 'Ketones feed your brain. Metabolic rate is up about 3.6%. Hunger usually peaks around day 2, then eases.' },
]

/** The stage at this many hours, and the one after it. */
export function stageAt(hours: number): { now: Stage; next?: Stage } {
  let i = 0
  while (i + 1 < STAGES.length && hours >= STAGES[i + 1].at) i++
  return { now: STAGES[i], next: STAGES[i + 1] }
}

/** "Under 18 h" for the first stage, "24 h" for the others. */
export const stageLabel = (s: Stage): string => (s.at === 0 ? `Under ${STAGES[1].at} h` : `${s.at} h`)

/** "Now: burning stored sugar · Next at 24 h: making new sugar" */
export function stageLine(hours: number): string {
  const { now, next } = stageAt(hours)
  const low = (t: string) => t[0].toLowerCase() + t.slice(1)
  return `Now: ${low(now.name)}${next ? ` · Next at ${next.at} h: ${low(next.name)}` : ''}`
}

// ---------- Fast types and plans ----------

export const FAST_TYPES: { id: FastType; label: string; hours: number; detail?: string }[] = [
  { id: '16:8', label: '16:8', hours: 16 },
  { id: '18:6', label: '18:6', hours: 18 },
  { id: '20:4', label: '20:4', hours: 20 },
  { id: '24', label: '24 h', hours: 24, detail: 'Dinner to dinner' },
  { id: '36', label: '36 h', hours: 36 },
  { id: '42', label: '42 h', hours: 42, detail: 'Skip breakfast after a 36 h fast, break at noon' },
  { id: '48', label: '48 h', hours: 48, detail: 'Dinner to dinner two days later' },
  { id: '72', label: '72 h', hours: 72, detail: 'Dinner to dinner three days later' },
  { id: 'custom', label: 'Custom', hours: 30 },
]

/** "16:8" for a daily fast, "24-hour fast" for a longer one. */
export function fastName(f: { type: FastType; hours?: number; goalHours?: number }): string {
  const hours = f.goalHours ?? f.hours ?? 16
  if (['16:8', '18:6', '20:4'].includes(f.type)) return f.type
  return `${Math.round(hours * 10) / 10}-hour fast`
}

/** The type that matches a length, or custom. */
export function typeFor(hours: number): FastType {
  return FAST_TYPES.find((t) => t.id !== 'custom' && t.hours === hours)?.id ?? 'custom'
}

export const PLANS: { id: PlanKind; label: string }[] = [
  { id: '16:8', label: '16:8 daily' },
  { id: '3x24', label: '3 × 24 h' },
  { id: '2x36', label: '2 × 36 h' },
  { id: 'alternate', label: 'Alternate days' },
  { id: 'custom', label: 'Custom' },
  { id: '12:12', label: '12:12 starter' },
  { id: '3x36', label: '3 × 36 h' },
  { id: '3x42', label: '3 × 42 h' },
  { id: '2x48', label: '2 × 48 h' },
  { id: '1x72', label: '1 × 72 h' },
]

// ---------- The guide's plans ----------

export type PlanTag = 'Starter' | 'Intermittent' | 'Extended'

export interface GuidePlan {
  /** the saved plan id; 24 hours uses the older 3x24 */
  id: PlanKind
  name: string
  tag: PlanTag
  how: string
  /** 21 letters, Monday breakfast first: e for a meal, f for fasting */
  pattern: string
}

export const GUIDE_PLANS: GuidePlan[] = [
  { id: '12:12', name: '12:12 starter', tag: 'Starter', how: 'Stop after dinner, 12–14 hours overnight, every night. No snacks.', pattern: 'eeeeeeeeeeeeeeeeeeeee' },
  { id: '3x24', name: '24 hours, 3× a week', tag: 'Intermittent', how: 'Dinner to dinner on Mon, Wed, Fri. Also works lunch to lunch or breakfast to breakfast.', pattern: 'ffeeeeffeeeeffeeeeeee' },
  { id: '3x36', name: '36 hours, 3× a week', tag: 'Intermittent', how: 'Dinner to breakfast two days later. Fast all of Mon, Wed and Fri.', pattern: 'fffeeefffeeefffeeeeee' },
  { id: '3x42', name: '42 hours, 3× a week', tag: 'Intermittent', how: 'Dinner to lunch two days later.', pattern: 'ffffeeffffeeffffeeeee' },
  { id: '2x48', name: '48 hours, 2× a week', tag: 'Extended', how: 'Dinner to dinner two days later, twice a week.', pattern: 'fffffeeeefffffeeeeeee' },
  { id: '1x72', name: '72 hours, once a week', tag: 'Extended', how: 'Dinner Sunday to dinner Wednesday.', pattern: 'ffffffffeeeeeeeeeeeee' },
]

/** Longer fasts, each a length in hours (two for "66 h + 48 h"). */
export const LONGER_FASTS: { label: string; hours: number[] }[] = [
  { label: '66 h + 48 h', hours: [66, 48] },
  { label: '84 h', hours: [84] },
  { label: '120 h', hours: [120] },
  { label: '7 day', hours: [168] },
  { label: '14 day', hours: [336] },
]

/**
 * The fasts a 21-letter pattern puts in the week starting on this Monday.
 * Dinner is when my eating window ends; breakfast is 12 hours before it and lunch 6 hours before,
 * so "dinner to breakfast two days later" comes out at exactly 36 hours.
 * A pattern with no fasting at all is the 12:12 starter: 12 hours every night.
 */
export function patternWeek(pattern: string, monday: string, to: string): Planned[] {
  const dinner = minutesOf(to)
  const mealMinutes = [dinner - 12 * 60, dinner - 6 * 60, dinner]
  const mealAt = (i: number): string => {
    const day = Math.floor(i / 3)
    const m = mealMinutes[((i % 3) + 3) % 3]
    const at = atLocal(`${addDays(monday, day)}T00:00`) + m * MINUTE
    return localOf(at)
  }
  if (!pattern.includes('f')) {
    return [0, 1, 2, 3, 4, 5, 6].map((d) => {
      const date = addDays(monday, d)
      return { id: `plan-${date}`, start: `${addDays(date, -1)}T${to}`, hours: 12, type: typeFor(12) }
    })
  }
  const out: Planned[] = []
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] !== 'f' || (i > 0 && pattern[i - 1] === 'f')) continue
    let j = i
    while (j < pattern.length && pattern[j] === 'f') j++
    // The fast starts at the meal before the run, and ends at the meal after it.
    const start = mealAt(i - 1 < 0 ? -1 : i - 1)
    const end = mealAt(j)
    const hours = Math.round(((atLocal(end) - atLocal(start)) / HOUR) * 10) / 10
    out.push({ id: `plan-${dateOf(atLocal(start) + (hours * HOUR) / 2)}`, start, hours, type: typeFor(hours) })
  }
  return out
}

/** A guide plan's week grid, Sunday first: 7 days, each breakfast, lunch and dinner as a meal or fasting. */
export function weekGrid(pattern: string): { label: string; meals: boolean[] }[] {
  // The pattern starts on Monday; the grid starts on Sunday, the pattern's last day.
  return WEEK_DAYS.map((label, d) => ({ label, meals: [0, 1, 2].map((m) => pattern[((d + 6) % 7) * 3 + m] === 'e') }))
}

export const planLabel = (p: PlanKind | undefined): string => PLANS.find((x) => x.id === p)?.label ?? 'No plan'

export const DEFAULT_DRINKS = ['Water', 'Sparkling water', 'Black coffee', 'Tea', 'Bone broth']
export const DEFAULT_WINDOW = { from: '12:00', to: '20:00' }
export const DEFAULT_SALT_HOURS = 16

/** Everything about fasting from my settings, with the defaults filled in. */
export function fastingSettings(s: Partial<ProfileSettings>) {
  return {
    mode: s.fastingMode === true,
    auto: s.fastAuto !== false,
    plan: s.fastPlan ?? 'none',
    from: s.eatFrom ?? DEFAULT_WINDOW.from,
    to: s.eatTo ?? DEFAULT_WINDOW.to,
    drinks: s.fastDrinks ?? DEFAULT_DRINKS,
    cream: s.creamInCoffee === true,
    checkInHours: s.checkInHours ?? 0,
    saltHours: s.saltTipHours ?? DEFAULT_SALT_HOURS,
    eatTimesGoal: s.eatTimesGoal ?? 2,
  }
}
export type FastingSettings = ReturnType<typeof fastingSettings>

// ---------- Dates and times ----------

const pad = (n: number) => String(n).padStart(2, '0')
export const dateOf = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const clockOf = (at: number): string => {
  const d = new Date(at)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** A local "YYYY-MM-DDTHH:MM" as a moment. */
export const atLocal = (local: string): number => {
  const [date, time = '00:00'] = local.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  return new Date(y, m - 1, d, h, min).getTime()
}
export const localOf = (at: number): string => `${dateOf(at)}T${clockOf(at)}`
const addDays = (date: string, n: number): string => {
  const [y, m, d] = date.split('-').map(Number)
  const x = new Date(y, m - 1, d + n)
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}
export { addDays as shiftDay }

/** The Monday of the week a day is in. The plans themselves are written from a Monday. */
export function mondayOf(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const day = new Date(y, m - 1, d).getDay()
  return addDays(date, -((day + 6) % 7))
}

/** Weeks begin on Sunday. */
export const WEEK_DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

/** The Sunday a week begins on, for the week a day is in. */
export function weekStartOf(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return addDays(date, -new Date(y, m - 1, d).getDay())
}

const minutesOf = (time: string): number => {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

/** "16 h 42 m", "45 m" */
export function hm(ms: number): string {
  const total = Math.max(0, Math.floor(ms / MINUTE))
  const h = Math.floor(total / 60)
  const m = total % 60
  return h ? `${h} h ${m} m` : `${m} m`
}
/** "16:42" */
export function clockLength(ms: number): string {
  const total = Math.max(0, Math.floor(ms / MINUTE))
  return `${Math.floor(total / 60)}:${pad(total % 60)}`
}
/** "7 pm", "7:30 pm" */
export function shortTime(at: number): string {
  const d = new Date(at)
  const h = d.getHours() % 12 || 12
  const ampm = d.getHours() < 12 ? 'am' : 'pm'
  return d.getMinutes() ? `${h}:${pad(d.getMinutes())} ${ampm}` : `${h} ${ampm}`
}
/** "7:00 pm" */
export function fullTime(at: number): string {
  const d = new Date(at)
  return `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'am' : 'pm'}`
}
export const weekday = (at: number, long = false): string => new Date(at).toLocaleDateString('en-US', { weekday: long ? 'long' : 'short' })
/** "12 – 8 pm" */
export function windowLabel(from: string, to: string): string {
  const a = atLocal(`2000-01-01T${from}`)
  const b = atLocal(`2000-01-01T${to}`)
  const same = (new Date(a).getHours() < 12) === (new Date(b).getHours() < 12)
  return `${same ? shortTime(a).replace(/ (am|pm)$/, '') : shortTime(a)} – ${shortTime(b)}`
}

// ---------- Fasts ----------

/** How long a fast has run, or ran. */
export const lengthOf = (f: Pick<Fast, 'start' | 'end'>, now = Date.now()): number => Math.max(0, (f.end ?? now) - f.start)
export const goalReached = (f: Pick<Fast, 'start' | 'end' | 'goalHours'>, now = Date.now()): boolean => lengthOf(f, now) >= f.goalHours * HOUR
export const goalEnd = (f: Pick<Fast, 'start' | 'goalHours'>): number => f.start + f.goalHours * HOUR

// ---------- Fasting drinks ----------

const words = (s: string): string[] => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z]+/).filter(Boolean)
const keyWord = (drink: string): string => words(drink).at(-1) ?? ''

/** Never ends a fast: a fasting drink, or (when allowed) a little cream in coffee. */
export function isFastingDrink(e: Pick<Entry, 'name' | 'calories' | 'grams' | 'fastingDrink'>, s: Pick<FastingSettings, 'drinks' | 'cream'>): boolean {
  if (e.fastingDrink) return true
  const name = words(e.name)
  const text = name.join(' ')
  for (const drink of [...s.drinks, ...ELECTROLYTE_DRINKS]) {
    const d = words(drink)
    if (!d.length) continue
    // The whole of a longer name, such as "bone broth", whatever its calories.
    if (d.length > 1 && ` ${text} `.includes(` ${d.join(' ')} `)) return true
    // Or its main word with next to no calories, such as "Coffee, brewed".
    if (name.includes(keyWord(drink)) && e.calories <= 15) return true
  }
  if (s.cream && name.some((w) => w === 'cream' || w === 'creamer')) {
    if (e.grams <= 15) return true
    if (name.includes('coffee') && e.calories <= 60) return true
  }
  return false
}

/** Electrolytes count as fasting drinks too, so they never end a fast. */
export const ELECTROLYTE_DRINKS = ['Pickle juice', 'Salt', 'Magnesium']
/** The tap-to-log electrolyte buttons. Broth uses my own broth drink, so it still goes in the diary. */
export const ELECTROLYTE_BUTTONS: { label: string; drink: string }[] = [
  { label: 'Broth', drink: 'Bone broth' },
  { label: 'Pickle juice', drink: 'Pickle juice' },
  { label: 'Salt pinch', drink: 'Salt pinch' },
  { label: 'Magnesium', drink: 'Magnesium' },
]
/** The name my broth is logged under: my own broth drink, or Bone broth. */
export const brothDrink = (drinks: string[]): string => drinks.find((d) => /broth/i.test(d)) ?? 'Bone broth'

// ---------- Fat fasting ----------

export const FAT_TARGET = { from: 80, to: 90 }
export const CREAM_TBSP_LIMIT = 3
/** Grams in a tablespoon of heavy cream, near enough. */
export const CREAM_TBSP_GRAMS = 15

/** The share of today's calories that came from fat, as a whole percent. Null when nothing with calories is logged. */
export function fatShare(entries: Pick<Entry, 'fat' | 'calories' | 'pending'>[]): number | null {
  const list = entries.filter((e) => !e.pending)
  const calories = list.reduce((n, e) => n + (e.calories || 0), 0)
  if (!(calories > 0)) return null
  const fat = list.reduce((n, e) => n + (e.fat || 0), 0)
  return Math.round(Math.min(100, ((fat * 9) / calories) * 100))
}

/** Cream in today's diary, in tablespoons. "about" when it was worked out from grams. */
export function creamToday(entries: Pick<Entry, 'name' | 'grams' | 'pending'>[]): { tbsp: number; about: boolean; count: number } {
  let tbsp = 0
  let about = false
  let count = 0
  for (const e of entries) {
    if (e.pending || !/cream/i.test(e.name)) continue
    count++
    const said = e.name.match(/(\d+(?:[.,]\d+)?)\s*(?:tbsp|tbs|tablespoons?)\b/i)
    if (said) tbsp += Number(said[1].replace(',', '.'))
    else {
      tbsp += (e.grams || 0) / CREAM_TBSP_GRAMS
      about = true
    }
  }
  return { tbsp: Math.round(tbsp * 10) / 10, about, count }
}

// ---------- Eating times ----------

/** When an entry was eaten, as a moment. */
export function eatenAt(e: Pick<Entry, 'date' | 'time' | 'createdAt'>): number {
  const time = e.time ?? clockOf(e.createdAt)
  return atLocal(`${e.date}T${time}`)
}

export interface EatingTime {
  start: number
  end: number
  calories: number
  snack: boolean
  entries: Entry[]
}

const TOGETHER = 30 * MINUTE
const SNACK_KCAL = 200

/** Each separate time I ate. Foods within about 30 minutes are one time; a small one outside a meal is a snack. */
export function eatingTimes(entries: Entry[], s: Pick<FastingSettings, 'drinks' | 'cream'>): EatingTime[] {
  const food = entries.filter((e) => !e.pending && !isFastingDrink(e, s)).sort((a, b) => eatenAt(a) - eatenAt(b))
  const out: EatingTime[] = []
  for (const e of food) {
    const at = eatenAt(e)
    const last = out.at(-1)
    if (last && at - last.end <= TOGETHER) {
      last.end = at
      last.calories += e.calories
      last.entries.push(e)
    } else out.push({ start: at, end: at, calories: e.calories, snack: false, entries: [e] })
  }
  for (const t of out) t.snack = t.calories < SNACK_KCAL && t.entries.every((e) => e.meal === 'snack')
  return out
}

/** Meals, snacks and the eating window, for one day. */
export function eatingDay(entries: Entry[], s: Pick<FastingSettings, 'drinks' | 'cream'>) {
  const times = eatingTimes(entries, s)
  const snacks = times.filter((t) => t.snack).length
  return { times: times.length, meals: times.length - snacks, snacks, windowMs: times.length ? times.at(-1)!.end - times[0].start : 0 }
}

/** "6 h", or "under 1 h" */
export function windowHours(ms: number, times: number): string {
  if (!times) return '–'
  const h = Math.round(ms / HOUR)
  return h < 1 ? 'under 1 h' : `${h} h`
}

// ---------- Weekly plans ----------

/**
 * The fasts a weekly plan puts in the week starting on this day (a Sunday): each fast belongs to the day its middle falls on.
 * The plans are written from a Monday, so the two Monday weeks that overlap it are worked out and the days in this week kept.
 */
export function planWeek(plan: PlanKind, start: string, from: string, to: string): Planned[] {
  const last = addDays(start, 6)
  const seen = new Set<string>()
  return [mondayOf(start), addDays(mondayOf(start), 7)]
    .flatMap((monday) => planFromMonday(plan, monday, from, to))
    .filter((p) => {
      const day = dayOfPlanned(p)
      return day >= start && day <= last && !seen.has(p.start) && !!seen.add(p.start)
    })
    .sort((a, b) => atLocal(a.start) - atLocal(b.start))
}

/** The fasts a weekly plan puts in the week starting on this Monday. */
function planFromMonday(plan: PlanKind, monday: string, from: string, to: string): Planned[] {
  const windowH = Math.max(1, (minutesOf(to) - minutesOf(from) + 24 * 60) % (24 * 60)) / 60
  const daily = Math.round((24 - windowH) * 10) / 10
  const fastOn = (day: number, hours: number): Planned => {
    const date = addDays(monday, day)
    // A fast for a day starts when eating ends the evening before.
    return { id: `plan-${date}`, start: `${addDays(date, -1)}T${to}`, hours, type: typeFor(hours) }
  }
  const days = (list: number[], hours: number) => list.map((d) => fastOn(d, hours))
  switch (plan) {
    case '16:8':
      return days([0, 1, 2, 3, 4, 5, 6], daily)
    case '3x24':
      return days([0, 2, 4], 24)
    case '2x36':
      return days([0, 3], 36)
    case 'alternate': {
      // Every other day, carrying on from week to week.
      const base = Math.round(atLocal(`${monday}T12:00`) / 86_400_000)
      return days([0, 1, 2, 3, 4, 5, 6].filter((d) => (base + d) % 2 === 0), 24)
    }
    default: {
      const guide = GUIDE_PLANS.find((p) => p.id === plan)
      return guide ? patternWeek(guide.pattern, monday, to) : []
    }
  }
}

/** The day a planned fast belongs to: the one its middle falls on. */
export const dayOfPlanned = (p: Pick<Planned, 'start' | 'hours'>): string => dateOf(atLocal(p.start) + (p.hours * HOUR) / 2)

/** Move a planned fast to another day, keeping its start time. */
export function movePlanned(p: Planned, toDay: string): Planned {
  const from = dayOfPlanned(p)
  const diff = Math.round((atLocal(`${toDay}T12:00`) - atLocal(`${from}T12:00`)) / 86_400_000)
  const start = atLocal(p.start) + diff * 86_400_000
  // Keep the clock time across a change to or from daylight saving.
  return { ...p, start: `${dateOf(start)}T${p.start.split('T')[1]}`, movedFrom: p.movedFrom ?? from }
}

export const plannedEnd = (p: Pick<Planned, 'start' | 'hours'>): number => atLocal(p.start) + p.hours * HOUR

/** "Sun 7 pm → Mon 7 pm", or "Eat 12 – 8 pm" for a daily fast. */
export function plannedDetail(p: Planned, from: string, to: string): string {
  if (['16:8', '18:6', '20:4'].includes(p.type)) return `Eat ${windowLabel(from, to)}`
  const a = atLocal(p.start)
  const b = plannedEnd(p)
  return `${p.type === '24' ? 'Dinner to dinner · ' : ''}${weekday(a)} ${shortTime(a)} → ${weekday(b)} ${shortTime(b)}`
}

/** "Next fast: Fri, 24 hours from 7 pm" */
export const nextFastWords = (p: Pick<Planned, 'start' | 'hours'>): string => `${weekday(atLocal(p.start))}, ${Math.round(p.hours * 10) / 10} hours from ${shortTime(atLocal(p.start))}`

/** "Wednesday's 24-hour fast starts 7 pm" */
export const nextFastSentence = (p: Pick<Planned, 'start' | 'hours' | 'type'>, now = Date.now()): string => {
  const at = atLocal(p.start)
  const day = dateOf(at) === dateOf(now) ? 'Tonight' : `${weekday(at, true)}'s`
  return `${day === 'Tonight' ? "Tonight's" : day} ${fastName(p)} starts ${shortTime(at)}`
}

// ---------- Check-ins ----------

export const HUNGER: string[] = ['None', 'Mild', 'Some', 'Strong', 'Very']
export const FEELINGS: { id: Feeling; label: string }[] = [
  { id: 'great', label: 'Feel great' },
  { id: 'focused', label: 'Focused' },
  { id: 'tired', label: 'Tired' },
  { id: 'headache', label: 'Headache' },
  { id: 'cold', label: 'Cold' },
  { id: 'irritable', label: 'Irritable' },
  { id: 'cramps', label: 'Cramps' },
  { id: 'dizzy', label: 'Dizzy' },
]

/** Feelings that often mean low salt. */
export const SALT_FEELINGS: Feeling[] = ['headache', 'cramps', 'dizzy', 'tired']
export const SALT_NOTE = 'Often a sign of low salt. Try a cup of broth or a pinch of salt in water.'
export const saltNoteFor = (feelings: Feeling[]): boolean => feelings.some((f) => SALT_FEELINGS.includes(f))
export const hungerWord = (h: Hunger | number): string => HUNGER[Math.round(Math.min(4, Math.max(0, h)))]

/** The level heard most often, the higher one on a tie. */
export function mostly(levels: number[]): number | undefined {
  if (!levels.length) return undefined
  const counts = [0, 0, 0, 0, 0]
  for (const l of levels) counts[l]++
  return counts.lastIndexOf(Math.max(...counts))
}

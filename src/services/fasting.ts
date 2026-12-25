/*
 * My fasts, check-ins, fasting drinks and week plans, kept in my own database and synced like my diary.
 * The rules themselves are in fastingRules.ts.
 */
import { db, getSettings, saveSettings, type CheckIn, type DrinkDay, type Entry, type Fast, type FastType, type Feeling, type Food, type Hunger, type PlanKind, type PlanWeek, type Planned, type PrepTicks } from './db.ts'
import { NOT_FOR_BREAKING } from './fastingGuide.ts'
import { logFood } from './foods.ts'
import { mealForNow, nowTime } from './mealTimes.ts'
import { todayStr } from './dates.ts'
import {
  HOUR,
  atLocal,
  dateOf,
  eatenAt,
  eatingTimes,
  fastingSettings,
  isFastingDrink,
  localOf,
  dayOfPlanned,
  weekStartOf,
  planWeek,
  shiftDay,
  typeFor,
  type FastingSettings,
} from './fastingRules.ts'

const DAY = 86_400_000

export async function mySettings(): Promise<FastingSettings> {
  return fastingSettings(await getSettings())
}

/** Every fast I have, oldest first, without deleted ones. */
export async function allFasts(): Promise<Fast[]> {
  const list = (await db.fasting.where('kind').equals('fast').toArray()) as unknown as Fast[]
  return list.filter((f) => !f.removed).sort((a, b) => a.start - b.start)
}

/** The fast running now, if any. */
export async function runningFast(): Promise<Fast | undefined> {
  return (await allFasts()).reverse().find((f) => f.end === undefined)
}

/** Fasts that ended (or are running) between two moments. */
export async function fastsBetween(from: number, to: number): Promise<Fast[]> {
  return (await allFasts()).filter((f) => (f.end ?? Date.now()) >= from && f.start <= to)
}

export async function checkInsBetween(from: number, to: number): Promise<CheckIn[]> {
  return ((await db.fasting.where('at').between(from, to, true, true).toArray()) as unknown as CheckIn[]).filter((c) => c.kind === 'checkin').sort((a, b) => a.at - b.at)
}

// ---------- Starting, ending and fixing fasts ----------

/** The usual length when nothing is planned: the plan's daily fast, or 16 hours. */
function usualHours(s: FastingSettings): number {
  return s.plan === '16:8' ? (planWeek('16:8', weekStartOf(todayStr()), s.from, s.to)[0]?.hours ?? 16) : 16
}

/** What to aim for when a fast starts at this moment: a planned fast near it, or the usual. */
export async function goalFor(at: number, s?: FastingSettings): Promise<{ hours: number; type: FastType }> {
  const settings = s ?? (await mySettings())
  const near = await plannedNear(at, settings)
  if (near) return { hours: near.hours, type: near.type }
  const hours = usualHours(settings)
  return { hours, type: typeFor(hours) }
}

export async function startFast(hours: number, type: FastType, start = Date.now()): Promise<string> {
  const running = await runningFast()
  if (running) return running.id!
  return (await db.fasting.add({ kind: 'fast', start, goalHours: hours, type })) as string
}

/** End a fast. Gives a function that undoes it. */
export async function endFast(fast: Fast, end = Date.now()): Promise<() => Promise<void>> {
  await db.fasting.update(fast.id!, { end: Math.max(fast.start, end) })
  return async () => void (await db.fasting.update(fast.id!, { end: undefined }))
}

export async function updateFast(id: string, patch: Partial<Pick<Fast, 'start' | 'end' | 'goalHours' | 'type'>>): Promise<void> {
  await db.fasting.update(id, patch)
}

/** Delete a fast. Gives a function that puts it back. */
export async function deleteFast(fast: Fast): Promise<() => Promise<void>> {
  await db.fasting.update(fast.id!, { removed: true })
  return async () => void (await db.fasting.update(fast.id!, { removed: undefined }))
}

// ---------- Starting and ending by themselves ----------

/** My food (not fasting drinks) over the last few days, in the order eaten. */
async function recentFood(now: number, s: FastingSettings, days = 3): Promise<{ entry: Entry; at: number }[]> {
  const list = await db.entries.where('date').between(dateOf(now - days * DAY), dateOf(now), true, true).toArray()
  return list
    .filter((e) => !e.pending && !isFastingDrink(e, s))
    .map((entry) => ({ entry, at: eatenAt(entry) }))
    .filter((x) => x.at <= now + 5 * 60_000)
    .sort((a, b) => a.at - b.at)
}

/**
 * The last food of the day starts a fast: once my eating window is over (or an hour after food eaten later than that).
 * It starts from when that food was eaten, so it keeps the right time even if the app was closed.
 */
export async function autoFasting(now = Date.now()): Promise<void> {
  const s = await mySettings()
  if (!s.auto) return
  const fasts = (await db.fasting.where('kind').equals('fast').toArray()) as unknown as Fast[]
  if (fasts.some((f) => !f.removed && f.end === undefined)) return
  const last = (await recentFood(now, s)).at(-1)
  if (!last || now - last.at > 48 * HOUR) return
  // Already fasted after this food, or it ended a fast, or I deleted the fast it started.
  if (fasts.some((f) => f.start >= last.at - 60_000 || (f.end !== undefined && f.end >= last.at - 60_000) || f.id === autoId(last.entry))) return
  const windowEnd = atLocal(`${last.entry.date}T${s.to}`)
  if (now < Math.max(windowEnd, last.at + HOUR)) return
  const goal = await goalFor(last.at, s)
  await db.fasting.put({ id: autoId(last.entry), kind: 'fast', start: last.at, goalHours: goal.hours, type: goal.type, auto: true })
}

const autoId = (e: Entry) => `fast-auto-${e.id}`

export type NewFood = { kind: 'ask'; fast: Fast; at: number } | { kind: 'ended'; fast: Fast; at: number; undo: () => Promise<void> } | { kind: 'moved' } | null

/** Food just logged on this device: during a fast it asks whether to end it. Fasting drinks never do. */
export async function newFood(entry: Entry, now = Date.now()): Promise<NewFood> {
  const s = await mySettings()
  if (isFastingDrink(entry, s)) return null
  const at = eatenAt(entry)
  const fast = await runningFast()
  if (!fast) {
    if (s.auto && at > now - 36 * HOUR) await fastBefore(entry, at, s)
    return null
  }
  if (at < fast.start || at > now + 10 * 60_000) return null
  // More food the same evening: the fast just starts later.
  if (fast.auto && at - fast.start < 4 * HOUR) {
    await db.fasting.update(fast.id!, { start: at })
    return { kind: 'moved' }
  }
  // Someone not using Fasting mode isn't asked every morning: a fast that started by itself just ends, quietly.
  if (fast.auto && !s.mode) return { kind: 'ended', fast, at, undo: await endFast(fast, at) }
  return { kind: 'ask', fast, at }
}

/** Food after a long gap the app didn't see, such as overnight with the app closed: that gap was a fast. */
async function fastBefore(entry: Entry, at: number, s: FastingSettings): Promise<void> {
  const food = (await recentFood(at, s)).filter((x) => x.entry.id !== entry.id && x.at < at)
  const prev = food.at(-1)
  if (!prev || at - prev.at < 12 * HOUR || at - prev.at > 72 * HOUR) return
  const fasts = (await db.fasting.where('kind').equals('fast').toArray()) as unknown as Fast[]
  if (fasts.some((f) => f.id === autoId(prev.entry) || (f.start < at && (f.end ?? Infinity) > prev.at))) return
  const goal = await goalFor(prev.at, s)
  await db.fasting.put({ id: autoId(prev.entry), kind: 'fast', start: prev.at, end: at, goalHours: goal.hours, type: goal.type, auto: true })
}

// ---------- Plans ----------

/** A week I changed by hand. It's kept under the day the week begins on (stored as "monday" for older records). */
const weekId = (start: string) => `week-${start}`

/** The week's planned fasts, Sunday to Saturday: as I changed them, or from my weekly plan. */
export async function weekFasts(start: string, s?: FastingSettings): Promise<{ fasts: Planned[]; changed: boolean }> {
  const settings = s ?? (await mySettings())
  const own = (await db.fasting.get(weekId(start))) as unknown as PlanWeek | undefined
  if (own) return { fasts: own.fasts, changed: true }
  const planned = planWeek(settings.plan, start, settings.from, settings.to)
  // Weeks changed by hand before weeks began on Sunday were saved from a Monday. Their days still count.
  const older = ((await Promise.all([shiftDay(start, -6), shiftDay(start, 1)].map((m) => db.fasting.get(weekId(m))))) as unknown as (PlanWeek | undefined)[]).filter(
    (w): w is PlanWeek => !!w && w.kind === 'week' && new Date(atLocal(`${w.monday}T12:00`)).getDay() === 1,
  )
  if (!older.length) return { fasts: planned, changed: false }
  const last = shiftDay(start, 6)
  const covered = (day: string) => older.some((w) => day >= w.monday && day <= shiftDay(w.monday, 6))
  const fromOlder = older.flatMap((w) => w.fasts).filter((p) => dayOfPlanned(p) >= start && dayOfPlanned(p) <= last)
  const fasts = [...planned.filter((p) => !covered(dayOfPlanned(p))), ...fromOlder].sort((a, b) => atLocal(a.start) - atLocal(b.start))
  return { fasts, changed: true }
}

export async function saveWeek(start: string, fasts: Planned[]): Promise<void> {
  await db.fasting.put({ id: weekId(start), kind: 'week', monday: start, fasts: [...fasts].sort((a, b) => atLocal(a.start) - atLocal(b.start)) })
}

/** Planned fasts from last week to next week, in order. */
async function plannedAround(at: number, s: FastingSettings): Promise<Planned[]> {
  const start = weekStartOf(dateOf(at))
  const weeks = await Promise.all([-7, 0, 7].map((d) => weekFasts(shiftDay(start, d), s)))
  const seen = new Set<string>()
  return weeks
    .flatMap((w) => w.fasts)
    .filter((p) => !seen.has(p.start) && !!seen.add(p.start))
    .sort((a, b) => atLocal(a.start) - atLocal(b.start))
}

/** A planned fast that starts within a few hours of this moment. */
export async function plannedNear(at: number, s: FastingSettings): Promise<Planned | undefined> {
  return (await plannedAround(at, s)).find((p) => Math.abs(atLocal(p.start) - at) <= 6 * HOUR)
}

/** The next planned fast that hasn't started yet. */
export async function nextPlanned(now = Date.now(), s?: FastingSettings): Promise<Planned | undefined> {
  const settings = s ?? (await mySettings())
  const fasts = await allFasts()
  return (await plannedAround(now, settings)).find((p) => atLocal(p.start) > now && !fasts.some((f) => Math.abs(f.start - atLocal(p.start)) <= 6 * HOUR))
}

/** Weeks I changed by hand, from this week on, including older ones saved from this week's Monday. */
async function weeksFrom(start: string): Promise<PlanWeek[]> {
  return ((await db.fasting.where('monday').aboveOrEqual(start).toArray()) as unknown as PlanWeek[]).filter((w) => w.kind === 'week')
}

/** Pick a weekly plan. Weeks I changed by hand, from this one on, follow the new plan instead. */
export async function setPlan(plan: PlanKind): Promise<void> {
  await saveSettings({ fastPlan: plan })
  await db.fasting.bulkDelete((await weeksFrom(weekStartOf(todayStr()))).map((w) => w.id!))
}

/**
 * "Use this plan" from the guide: this week stays as it is, and the plan starts next Sunday.
 * Weeks I changed by hand from next Sunday on follow the new plan instead. Gives the next Sunday.
 */
export async function usePlanFromNextWeek(plan: PlanKind): Promise<string> {
  const settings = await mySettings()
  const start = weekStartOf(todayStr())
  const next = shiftDay(start, 7)
  const now = await weekFasts(start, settings)
  if (!(await db.fasting.get(weekId(start)))) await saveWeek(start, now.fasts)
  await saveSettings({ fastPlan: plan })
  await db.fasting.bulkDelete((await weeksFrom(next)).map((w) => w.id!))
  return next
}

// ---------- The Prepare checklist ----------

const PREP_ID = 'prep'

/** Which fast the Prepare ticks are for: the next planned fast, or else whatever comes after my latest fast. */
export async function prepKey(now = Date.now()): Promise<string> {
  const next = await nextPlanned(now)
  if (next) return `plan-${next.start}`
  const latest = (await allFasts()).at(-1)
  return `after-${latest ? localOf(latest.start) : 'none'}`
}

/** My ticks for the upcoming fast. Ticks saved for an earlier fast don't carry over. */
export async function prepTicks(now = Date.now()): Promise<string[]> {
  const [key, saved] = await Promise.all([prepKey(now), db.fasting.get(PREP_ID) as unknown as Promise<PrepTicks | undefined>])
  return saved && saved.key === key ? saved.ticks : []
}

export async function togglePrep(item: string, now = Date.now()): Promise<void> {
  const key = await prepKey(now)
  const ticks = await prepTicks(now)
  const next = ticks.includes(item) ? ticks.filter((t) => t !== item) : [...ticks, item]
  await db.fasting.put({ id: PREP_ID, kind: 'prep', key, ticks: next })
}

// ---------- Logging a named meal from real foods ----------

/** Log foods together as one named meal, such as "Break-fast", now. Gives an Undo. */
export async function logNamedMeal(items: { food: Food; grams: number }[], group: string): Promise<() => Promise<void>> {
  const meal = mealForNow()
  const time = nowTime()
  const ids: string[] = []
  for (const item of items) ids.push(await logFood(item.food, item.grams, todayStr(), meal, { time, group }))
  return async () => void (await db.entries.bulkDelete(ids))
}

// ---------- Fasting drinks ----------

/** Built-in numbers for a cup of bone broth (240 g), used when the family has no bone broth of its own. */
const BROTH = { grams: 240, calories: 40, protein: 9, carbs: 1, fat: 0.5, sodium: 450 }

export async function drinksOn(date: string): Promise<Record<string, number>> {
  return ((await db.fasting.get(`drinks-${date}`)) as unknown as DrinkDay | undefined)?.counts ?? {}
}

/** One tap on a fasting drink. Bone broth also goes in the diary with its calories and sodium. Gives an Undo. */
export async function tapDrink(name: string, date = todayStr()): Promise<() => Promise<void>> {
  const id = `drinks-${date}`
  const change = async (by: number) => {
    const day = ((await db.fasting.get(id)) as unknown as DrinkDay | undefined) ?? { id, kind: 'drinks' as const, date, counts: {} }
    const counts = { ...day.counts, [name]: Math.max(0, (day.counts[name] ?? 0) + by) }
    if (!counts[name]) delete counts[name]
    await db.fasting.put({ ...day, counts })
  }
  await change(1)
  let entryId: string | undefined
  if (/broth/i.test(name)) {
    const food = await db.foods.where('name').equalsIgnoreCase(name).first()
    const grams = food?.defaultServingGrams || BROTH.grams
    const per = food ? food.per100g : { calories: (BROTH.calories / BROTH.grams) * 100, protein: (BROTH.protein / BROTH.grams) * 100, carbs: (BROTH.carbs / BROTH.grams) * 100, fat: (BROTH.fat / BROTH.grams) * 100, sodium: (BROTH.sodium / BROTH.grams) * 100 }
    const r = (v: number) => Math.round(v * 10) / 10
    entryId = (await db.entries.add({
      date,
      meal: mealForNow(),
      name: food?.name ?? name,
      foodId: food?.id,
      grams,
      calories: Math.round((per.calories * grams) / 100),
      protein: r((per.protein * grams) / 100),
      carbs: r((per.carbs * grams) / 100),
      fat: r((per.fat * grams) / 100),
      ...(per.sodium !== undefined && { sodium: Math.round((per.sodium * grams) / 100) }),
      createdAt: Date.now(),
      time: nowTime(),
      fastingDrink: true,
    })) as string
  }
  return async () => {
    await change(-1)
    if (entryId) await db.entries.delete(entryId)
  }
}

// ---------- Check-ins ----------

export async function saveCheckIn(fast: Fast | undefined, hunger: Hunger, feelings: Feeling[], now = Date.now()): Promise<void> {
  await db.fasting.add({ kind: 'checkin', at: now, fastId: fast?.id, into: fast ? Math.round((now - fast.start) / 60_000) : 0, hunger, feelings })
}

/** When I last checked in during this fast, or when it started. */
export async function lastCheckInFor(fast: Fast): Promise<number> {
  const list = await checkInsBetween(fast.start, Date.now())
  return list.filter((c) => c.fastId === fast.id).at(-1)?.at ?? fast.start
}

// ---------- Breaking a fast ----------

export interface BreakFood {
  key: string
  label: string
  calories: number
  protein: number
  items: Entry[]
  times: number
}

/** What I usually eat first after a fast, learned from my past fasts. */
export async function breakFoods(limit = 3): Promise<BreakFood[]> {
  const s = await mySettings()
  const ended = (await allFasts()).filter((f) => f.end !== undefined && f.end > Date.now() - 120 * DAY)
  const found = new Map<string, BreakFood & { last: number }>()
  for (const f of ended) {
    const entries = await db.entries.where('date').between(dateOf(f.end!), shiftDay(dateOf(f.end!), 1), true, true).toArray()
    const first = eatingTimes(entries, s).find((t) => t.end >= f.end! - 5 * 60_000)
    if (!first || first.start > f.end! + 3 * HOUR) continue
    // A cup of broth just before counts as part of breaking it.
    const before = entries.filter((e) => isFastingDrink(e, s) && e.calories > 15 && eatenAt(e) >= f.end! - 5 * 60_000 && eatenAt(e) <= first.start).sort((a, b) => eatenAt(a) - eatenAt(b))
    first.entries.unshift(...before)
    if (before.length) first.start = eatenAt(before[0])
    // The guide says to leave eggs and yogurt out of the first meal, so those are never suggested.
    if (first.entries.some((e) => NOT_FOR_BREAKING.test(e.name))) continue
    const names = first.entries.map((e) => e.name)
    const key = [...names].map((n) => n.toLowerCase()).sort().join('|')
    const spread = first.end - first.start > 5 * 60_000
    const label = names.length === 2 ? names.join(spread ? ', then ' : ' and ').replace(/(, then | and )(\w)/, (_, a, b) => a + b.toLowerCase()) : names.join(', ')
    const had = found.get(key)
    found.set(key, {
      key,
      label,
      calories: Math.round(first.entries.reduce((n, e) => n + e.calories, 0)),
      protein: Math.round(first.entries.reduce((n, e) => n + e.protein, 0)),
      items: first.entries,
      times: (had?.times ?? 0) + 1,
      last: Math.max(had?.last ?? 0, first.start),
    })
  }
  return [...found.values()].sort((a, b) => b.times - a.times || b.last - a.last).slice(0, limit)
}

/** Log a usual fast-breaking meal again, now. */
export async function logBreakFood(food: BreakFood): Promise<() => Promise<void>> {
  const now = Date.now()
  const copies = food.items.map((e, i) => {
    const { id: _id, importKey: _k, importId: _i, imported: _m, updatedAt: _u, updatedBy: _b, pending: _p, ...rest } = e
    return { ...rest, date: todayStr(), time: nowTime(), meal: mealForNow(), createdAt: now + i }
  })
  const ids = (await db.entries.bulkAdd(copies, { allKeys: true })) as string[]
  return async () => void (await db.entries.bulkDelete(ids))
}

// ---------- Progress ----------

export interface FastingDay {
  date: string
  /** the longest fast that ended this day, in hours; null when none did */
  hours: number | null
  goal: number | null
  reached: boolean
  /** separate times I ate; null when nothing was logged */
  times: number | null
  snacks: number
  /** average hunger in check-ins during fasts; null when none */
  hunger: number | null
  levels: number[]
}

/** Each day from `from` to `to`: the fast that ended, how often I ate, and how hungry I was during fasts. */
export async function fastingDays(from: string, to: string): Promise<FastingDay[]> {
  const s = await mySettings()
  const start = atLocal(`${from}T00:00`)
  const stop = atLocal(`${shiftDay(to, 1)}T00:00`)
  const [fasts, entries, checks] = await Promise.all([allFasts(), db.entries.where('date').between(from, to, true, true).toArray(), checkInsBetween(start, stop)])
  const out: FastingDay[] = []
  for (let date = from; date <= to; date = shiftDay(date, 1)) {
    const ended = fasts.filter((f) => f.end !== undefined && dateOf(f.end) === date)
    const longest = ended.sort((a, b) => b.end! - b.start - (a.end! - a.start))[0]
    const day = entries.filter((e) => e.date === date && !e.pending)
    const times = eatingTimes(day, s)
    const levels: number[] = checks.filter((c) => c.fastId && dateOf(c.at) === date).map((c) => c.hunger)
    out.push({
      date,
      hours: longest ? Math.round(((longest.end! - longest.start) / HOUR) * 10) / 10 : null,
      goal: longest?.goalHours ?? null,
      reached: !!longest && longest.end! - longest.start >= longest.goalHours * HOUR,
      times: day.length ? times.length : null,
      snacks: times.filter((t) => t.snack).length,
      hunger: levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : null,
      levels,
    })
  }
  return out
}

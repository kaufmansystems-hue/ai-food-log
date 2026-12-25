/*
 * The coach's data: my typed weights, my coach answers and targets, past check-ins and the week's plan.
 * All private to my profile, like my diary. Health Connect weight is read here when needed and never kept.
 * The rules themselves are in coach.ts.
 */
import { db, getSettings, saveSettings, type CoachCheckIn, type CoachSettings, type CoachWeek, type Settings, type TypedWeight } from './db.ts'
import { todayStr } from './dates.ts'
import { healthLink, weightHistory } from './health.ts'
import { allFasts, weekFasts } from './fasting.ts'
import { atLocal, weekStartOf } from './fastingRules.ts'
import { addDays, checkIn, floorFor, startingTargets, toKg, weekBudget, weekStart, type Budget, type BudgetInput, type CheckInResult, type DayEaten, type LoggedAnswer, type Targets, type WeighIn } from './coach.ts'

const DAY = 86_400_000

// ---------- Weight ----------

/** The unit I see weight in: my own choice, else this phone's Health Connect choice when it's mine, else lb. */
export async function myUnit(s?: Settings): Promise<'lb' | 'kg'> {
  const settings = s ?? (await getSettings())
  if (settings.weightUnit) return settings.weightUnit
  const link = await healthLink()
  return link?.weightUnit ?? 'lb'
}

/** Type in my weight. Private like my diary; never sent to the AI. */
export const logWeight = (value: number, unit: 'lb' | 'kg', at = Date.now()): Promise<() => Promise<void>> => addWeight(toKg(value, unit), at)

/** A weigh-in from my own Bluetooth scale, kept just like a weight I typed in. */
export const logScaleWeight = (kg: number, ohms?: number): Promise<() => Promise<void>> => addWeight(kg, Date.now(), ohms)

async function addWeight(kg: number, at: number, ohms?: number): Promise<() => Promise<void>> {
  const d = new Date(at)
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const id = (await db.weights.add({ at, date, kg: Math.round(kg * 100) / 100, ...(ohms && { ohms }) })) as string
  return async () => void (await db.weights.delete(id))
}

export async function typedWeights(from = 0): Promise<TypedWeight[]> {
  return (await db.weights.where('at').aboveOrEqual(from).toArray()).sort((a, b) => a.at - b.at)
}

export async function deleteWeight(w: TypedWeight): Promise<() => Promise<void>> {
  await db.weights.delete(w.id!)
  return async () => void (await db.weights.put(w))
}

/**
 * Weights for the coach: on the phone owner's own phone, Health Connect (read now, never kept) plus typed ones;
 * everywhere else, typed ones. `source` says where they came from, for the words on screen.
 */
export async function coachWeights(days = 42): Promise<{ weights: WeighIn[]; source: 'health' | 'typed' | 'both' | 'none' }> {
  const from = Date.now() - days * DAY
  const typed = (await typedWeights(from)).map((w) => ({ at: w.at, kg: w.kg }))
  const health = await weightHistory(from, Date.now())
  const fromHealth = 'points' in health ? health.points : []
  const weights = [...fromHealth, ...typed].sort((a, b) => a.at - b.at)
  const source = fromHealth.length && typed.length ? 'both' : fromHealth.length ? 'health' : typed.length ? 'typed' : 'none'
  return { weights, source }
}

/** My newest weight, in kg: Health Connect or typed, whichever is newer. */
export async function latestKg(): Promise<number | undefined> {
  return (await coachWeights(365)).weights.at(-1)?.kg
}

// ---------- What I ate ----------

/** Calories logged on each day, and whether a fast finished that day. */
export async function daysEaten(from: string, to: string): Promise<DayEaten[]> {
  const [entries, fasts] = await Promise.all([db.entries.where('date').between(from, to, true, true).toArray(), allFasts()])
  const byDate = new Map<string, number>()
  for (const e of entries) if (!e.pending) byDate.set(e.date, (byDate.get(e.date) ?? 0) + e.calories)
  const out: DayEaten[] = []
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const calories = byDate.has(date) ? Math.round(byDate.get(date)!) : null
    const start = atLocal(`${date}T00:00`)
    const fasted = fasts.some((f) => f.end !== undefined && f.end >= start && f.end < start + DAY && f.end - f.start >= f.goalHours * 3_600_000 * 0.9)
    out.push({ date, calories, ...(fasted && { fasted }) })
  }
  return out
}

// ---------- Setting up ----------

export const targetsOf = (s: Settings): Targets => ({ calories: s.calories, protein: s.protein, carbs: s.carbs, fat: s.fat })

/** Turn the coach on with these answers and starting targets, and note it in Past check-ins. */
export async function startCoach(c: Omit<CoachSettings, 'on' | 'startedOn'>, targets: Targets): Promise<void> {
  const today = todayStr()
  await saveSettings({ coach: { ...c, on: true, startedOn: today, fastDays: c.fastDays ?? 'out', keepProtein: c.keepProtein ?? true }, ...targets })
  await db.coach.add({ kind: 'checkin', date: today, change: 0, started: true, reason: 'Starting targets from your setup answers.', after: targets } as CoachCheckIn)
}

/** Change answers without starting again: targets are worked out afresh. */
export async function changeCoach(c: CoachSettings, targets: Targets): Promise<void> {
  await saveSettings({ coach: c, ...targets })
  await db.coach.add({ kind: 'checkin', date: todayStr(), change: 0, started: true, reason: 'New targets from your changed answers.', after: targets } as CoachCheckIn)
}

/** Turn the coach off. Past check-ins are kept, and my targets stay as they are. */
export async function stopCoach(s: Settings): Promise<void> {
  if (s.coach) await saveSettings({ coach: { ...s.coach, on: false } })
}

/** Starting targets from my answers and weight. Eat more again starts from my last 2 weeks. */
export async function startFor(c: Pick<CoachSettings, 'goal' | 'pace' | 'sex' | 'heightCm' | 'age' | 'activity' | 'style'>, kg: number) {
  const today = todayStr()
  let eaten: number | null = null
  if (c.goal === 'reverse') {
    const days = (await daysEaten(addDays(today, -14), addDays(today, -1))).filter((d) => (d.calories ?? 0) > 0)
    eaten = days.length ? Math.round(days.reduce((s, d) => s + d.calories!, 0) / days.length) : null
  }
  return startingTargets(c, kg, eaten)
}

// ---------- Check-ins ----------

export async function pastCheckIns(): Promise<CoachCheckIn[]> {
  return ((await db.coach.where('kind').equals('checkin').toArray()) as CoachCheckIn[]).sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
}

/** The last real check-in (not the setup), as a date. */
export async function lastCheckIn(): Promise<string | undefined> {
  return (await pastCheckIns()).find((c) => !c.started)?.date
}

/** Work out this week's check-in. Nothing is saved until it's answered. */
export async function prepareCheckIn(answer: LoggedAnswer, s?: Settings): Promise<{ result: CheckInResult; source: Awaited<ReturnType<typeof coachWeights>>['source']; weights: WeighIn[]; days: DayEaten[] }> {
  const settings = s ?? (await getSettings())
  const today = todayStr()
  const { weights, source } = await coachWeights(42)
  const days = await daysEaten(addDays(today, -21), addDays(today, -1))
  const result = checkIn({ coach: settings.coach!, targets: targetsOf(settings), weights, today, days, answer })
  return { result, source, weights, days }
}

/** Save the check-in: the change and the reason, never a weight or a burn estimate. */
export async function finishCheckIn(result: CheckInResult, use: boolean, s?: Settings): Promise<void> {
  const settings = s ?? (await getSettings())
  const today = todayStr()
  const keep = !use && result.changed
  const after = use && result.changed ? result.targets : targetsOf(settings)
  const record: CoachCheckIn = { kind: 'checkin', date: today, change: use ? result.change : 0, reason: keep ? 'You kept your targets this week.' : result.note, after }
  await db.coach.add(record)
  const patch: Partial<Settings> = {}
  if (use && result.changed) Object.assign(patch, result.targets)
  if (result.switchGoal && settings.coach) patch.coach = { ...settings.coach, goal: result.switchGoal, pace: 0 }
  if (Object.keys(patch).length) await saveSettings(patch)
}

/** Switch goal, such as from the floor to Stay the same or Eat more again. */
export async function switchGoal(goal: CoachSettings['goal'], s?: Settings): Promise<void> {
  const settings = s ?? (await getSettings())
  if (settings.coach) await saveSettings({ coach: { ...settings.coach, goal, pace: 0 } })
}

// ---------- This week's calories ----------

const weekId = (start: string) => `week-${start}`

export async function weekPlan(start: string): Promise<CoachWeek | undefined> {
  return (await db.coach.get(weekId(start))) as CoachWeek | undefined
}

export async function saveWeekPlan(start: string, extra: Record<string, number>): Promise<void> {
  const clean = Object.fromEntries(Object.entries(extra).filter(([, v]) => v))
  await db.coach.put({ id: weekId(start), kind: 'week', date: start, extra: clean } as CoachWeek)
}

/** Days wholly inside a planned fast this week: they have no meals. */
async function plannedFastDays(start: string): Promise<string[]> {
  const weeks = await Promise.all([0, 7].map((d) => weekFasts(addDays(weekStartOf(start), d))))
  const out = new Set<string>()
  for (const p of weeks.flatMap((w) => w.fasts)) {
    const from = atLocal(p.start)
    const to = from + p.hours * 3_600_000
    for (let i = 0; i < 7; i++) {
      const date = addDays(start, i)
      if (atLocal(`${date}T00:00`) >= from && atLocal(`${addDays(date, 1)}T00:00`) <= to) out.add(date)
    }
  }
  return [...out].sort()
}

/** Everything the week's budget needs, for the coach week that has today in it. */
export async function budgetInput(s?: Settings, today = todayStr()): Promise<BudgetInput | null> {
  const settings = s ?? (await getSettings())
  const c = settings.coach
  if (!c?.on) return null
  const start = weekStart(today, c.checkInDay)
  const [days, plan, fastDays] = await Promise.all([daysEaten(start, addDays(start, 6)), weekPlan(start), plannedFastDays(start)])
  // A done day with nothing logged (or from before the coach) counts as a plain day at the target:
  // otherwise its calories would pile onto the days left and make them far too big.
  const eaten = Object.fromEntries(days.filter((d) => d.date < today).map((d) => [d.date, d.date < c.startedOn ? settings.calories : (d.calories ?? (d.fasted ? 0 : settings.calories))]))
  return {
    start,
    today,
    targets: targetsOf(settings),
    floor: floorFor(c.sex),
    style: c.style,
    keepProtein: c.keepProtein !== false,
    eaten,
    extra: Object.fromEntries(Object.entries(plan?.extra ?? {}).filter(([d]) => d >= today)),
    fastDays,
    fastMode: c.fastDays ?? 'out',
  }
}

/** Today's targets: from the week's budget while the coach is on, otherwise my own. */
export async function todayTargets(s?: Settings): Promise<{ targets: Targets; budget: Budget | null; input: BudgetInput | null }> {
  const settings = s ?? (await getSettings())
  const input = await budgetInput(settings)
  if (!input) return { targets: targetsOf(settings), budget: null, input: null }
  const budget = weekBudget(input)
  const day = budget.days.find((d) => d.date === input.today)
  return { targets: day ? { calories: day.calories, protein: day.protein, carbs: day.carbs, fat: day.fat } : targetsOf(settings), budget, input }
}

/*
 * Health coaches: a person who can see a client's diary, progress and typed weights, and set their macros, once the
 * client agrees. (The weekly coach in coach.ts is a formula in the app, not a person.)
 * What a coach sees comes straight from the Worker each time and is never saved on the coach's device.
 */
import { workerFetch } from './ai.ts'
import type { BodyStats } from './bodyStats.ts'
import { db, type DayPlan, type HealthCoach, type Macros, type Meal, type SavedMealItem, type WeightShare } from './db.ts'
import { todayStr } from './dates.ts'
import { timeForMeal } from './mealTimes.ts'
import { applyMe, type Me } from './session.ts'
import { syncNow } from './sync.ts'

export interface ClientSummary {
  id: string
  name: string
  since: number
  targets: Macros | null
  eaten: Macros
  /** when they last logged something for today */
  lastAt: number | null
  /** the last day with food logged, up to today */
  lastDate: string | null
}

export interface ClientEntry extends Macros {
  id: string
  name: string
  grams: number
  meal: Meal
  time?: string
  createdAt: number
  /** logged from the plan I made */
  planned?: boolean
}

export interface ClientDay {
  id: string
  name: string
  since: number
  targets: Macros | null
  setByCoach: boolean
  entries: ClientEntry[]
  /** the last 30 days that have food logged */
  days: (Macros & { date: string })[]
  /** 'change': `kg` is how far each weigh-in is from where they started, and the weights themselves never come */
  weightShare: WeightShare
  /** `stats` only comes with 'body', worked out by the Worker: the client's height, age and sex never come */
  weights: { at: number; date: string; kg: number; stats?: BodyStats }[]
}

// ---------- For the client ----------

/** Whose code this is, to show before agreeing. */
export const lookAtCode = async (code: string): Promise<string> => (await workerFetch<{ name: string }>('/coaching/look', { code })).name

export async function acceptCoach(code: string, weight: WeightShare): Promise<void> {
  await applyMe(await workerFetch<Me>('/coaching/accept', { code, weight }))
}

/** Change what my coach sees of my weight. */
export async function shareWeight(weight: WeightShare): Promise<void> {
  await applyMe(await workerFetch<Me>('/coaching/share', { weight }))
}

/** Who sees the weights I type in, for next to where I type them. */
export const whoSeesWeight = (coach?: HealthCoach): string =>
  !coach || coach.weight === 'none'
    ? `Private to you, like your diary. Never shown to anyone else${coach ? ', including your health coach' : ''}, and never sent to the AI.`
    : coach.weight === 'change'
      ? `Your health coach, ${coach.name}, sees only how much your weight changes, never your weight. Never sent to the AI.`
      : coach.weight === 'body'
        ? `Only you and your health coach, ${coach.name}, see your weight and body stats. Never sent to the AI.`
        : `Only you and your health coach, ${coach.name}, see your weight. Body stats from a scale stay with you. Never sent to the AI.`

/** Stop sharing. The macros the coach set stay, as my own. */
export async function stopCoach(): Promise<void> {
  await applyMe(await workerFetch<Me>('/coaching/stop', {}))
  await syncNow()
}

/** Marks what was logged from a plan, so the plan shows it as done, on every device of mine. */
export const planKey = (date: string, meal: Meal): string => `${date} ${meal}`

/** Log a planned meal, as planned or changed first, under its own meal. Returns a way to undo it. */
export async function logPlanned(meal: Meal, items: SavedMealItem[], date: string): Promise<() => Promise<void>> {
  const now = Date.now()
  const time = timeForMeal(meal, date, todayStr())
  const ids = (await db.entries.bulkAdd(
    items.map((i, k) => ({ ...i, date, meal, time, createdAt: now + k, fromPlan: planKey(date, meal) })),
    { allKeys: true },
  )) as string[]
  return () => db.entries.bulkDelete(ids)
}

// ---------- For the coach ----------

export const seePlans = async (id: string, from: string, to: string): Promise<Record<string, DayPlan>> => (await workerFetch<{ plans: Record<string, DayPlan> }>('/coaching/plan', { id, from, to })).plans

/** Plan one or more days the same. An empty plan clears them. */
export const savePlan = (id: string, dates: string[], meals: DayPlan): Promise<unknown> => workerFetch('/coaching/plan/save', { id, dates, meals })

export const inviteClient = async (): Promise<string> => (await workerFetch<{ code: string }>('/coaching/invite', {})).code

/** What to send a new client. */
export const inviteWords = (code: string): string =>
  `I'd like to be your health coach on Fuel Log.\n1. Open https://ai-food-log.pages.dev and sign in with Google.\n2. Tap "I have a health coach's code". If you already use the app, it's in Settings, under Health coach.\n3. Type this code: ${code}\nThe code works once, for a week.`

export const listClients = async (): Promise<ClientSummary[]> => (await workerFetch<{ clients: ClientSummary[] }>('/coaching/clients', { today: todayStr() })).clients

export const seeClient = (id: string, date: string): Promise<ClientDay> => workerFetch<ClientDay>('/coaching/client', { id, date, today: todayStr() })

export const setClientTargets = (id: string, t: Macros): Promise<unknown> => workerFetch('/coaching/targets', { id, calories: t.calories, protein: t.protein, carbs: t.carbs, fat: t.fat })

export async function removeClient(id: string): Promise<void> {
  await applyMe(await workerFetch<Me>('/coaching/remove', { id }))
}

const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

/** "Nothing logged for 3 days", and whether it needs a look. */
export function loggedWords(c: Pick<ClientSummary, 'lastAt' | 'lastDate'>, today = todayStr()): { text: string; quiet: boolean } {
  if (!c.lastDate) return { text: 'Nothing logged yet', quiet: false }
  if (c.lastDate === today) return { text: c.lastAt ? `Last logged at ${new Date(c.lastAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : 'Logged today', quiet: false }
  const n = daysBetween(c.lastDate, today)
  return n < 2 ? { text: 'Nothing logged today', quiet: false } : { text: `Nothing logged for ${n} days`, quiet: true }
}

// ---------- Opening My clients from anywhere ----------

const listeners = new Set<() => void>()
export const openClients = (): void => listeners.forEach((run) => run())
export function onOpenClients(run: () => void): () => void {
  listeners.add(run)
  return () => void listeners.delete(run)
}

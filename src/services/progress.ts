/**
 * The numbers behind the Progress tab: what I ate each day in a range, and the averages.
 * A day with nothing logged is a gap, never zero, and is left out of every average.
 */
import { db, type Entry } from './db.ts'
import { shiftDate, todayStr } from './dates.ts'
import { round1 } from './nutrition.ts'

export type Range = 'week' | 'month' | 'quarter' | 'year'
export const RANGES: { id: Range; label: string; days: number }[] = [
  { id: 'week', label: 'Week', days: 7 },
  { id: 'month', label: 'Month', days: 30 },
  { id: 'quarter', label: '3 months', days: 91 },
  { id: 'year', label: 'Year', days: 364 },
]

export interface Day {
  date: string
  /** null when nothing was logged that day */
  calories: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
  /** only from foods that have the number; null when none did */
  fiber: number | null
  sugar: number | null
  sodium: number | null
  count: number
}

const sumKnown = (list: Entry[], key: 'fiber' | 'sugar' | 'sodium'): number | null => {
  const known = list.filter((e) => typeof e[key] === 'number')
  return known.length ? known.reduce((s, e) => s + (e[key] as number), 0) : null
}

/** Each day of the range, oldest first, ending today. */
export async function daysIn(range: Range, today = todayStr()): Promise<Day[]> {
  const days = RANGES.find((r) => r.id === range)!.days
  const from = shiftDate(today, -(days - 1))
  const entries = (await db.entries.where('date').between(from, today, true, true).toArray()).filter((e) => !e.pending)
  const byDate = new Map<string, Entry[]>()
  for (const e of entries) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e])
  const out: Day[] = []
  for (let i = 0; i < days; i++) {
    const date = shiftDate(from, i)
    const list = byDate.get(date) ?? []
    const sum = (k: 'calories' | 'protein' | 'carbs' | 'fat') => (list.length ? list.reduce((s, e) => s + e[k], 0) : null)
    out.push({ date, calories: sum('calories'), protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat'), fiber: sumKnown(list, 'fiber'), sugar: sumKnown(list, 'sugar'), sodium: sumKnown(list, 'sodium'), count: list.length })
  }
  return out
}

/** For a year, weeks read better than 364 thin bars: each week is the average of its logged days. */
export function byWeek(days: Day[]): Day[] {
  const out: Day[] = []
  for (let i = 0; i < days.length; i += 7) {
    const week = days.slice(i, i + 7)
    const logged = week.filter((d) => d.count > 0)
    const avg = (k: keyof Omit<Day, 'date' | 'count'>) => {
      const known = logged.filter((d) => d[k] !== null)
      return known.length ? known.reduce((s, d) => s + (d[k] as number), 0) / known.length : null
    }
    out.push({ date: week[0].date, calories: avg('calories'), protein: avg('protein'), carbs: avg('carbs'), fat: avg('fat'), fiber: avg('fiber'), sugar: avg('sugar'), sodium: avg('sodium'), count: logged.length })
  }
  return out
}

/** The average over logged days only, or null when none had the number. */
export function average(days: Day[], key: keyof Omit<Day, 'date' | 'count'>): number | null {
  const known = days.filter((d) => d.count > 0 && d[key] !== null)
  if (!known.length) return null
  const v = known.reduce((s, d) => s + (d[key] as number), 0) / known.length
  return key === 'calories' || key === 'sodium' ? Math.round(v) : round1(v)
}

/** Each macro's share of the calories over the range: protein and carbs 4 kcal per gram, fat 9. */
export function macroSplit(days: Day[]): { protein: number; carbs: number; fat: number } | null {
  const logged = days.filter((d) => d.count > 0)
  const p = logged.reduce((s, d) => s + (d.protein ?? 0), 0) * 4
  const c = logged.reduce((s, d) => s + (d.carbs ?? 0), 0) * 4
  const f = logged.reduce((s, d) => s + (d.fat ?? 0), 0) * 9
  const total = p + c + f
  if (!total) return null
  const protein = Math.round((p / total) * 100)
  const carbs = Math.round((c / total) * 100)
  return { protein, carbs, fat: 100 - protein - carbs }
}

/** A trailing average over the last `n` readings up to each point, to smooth out daily ups and downs. */
export function smooth(points: { at: number; value: number }[], days = 7): { at: number; value: number }[] {
  const span = days * 86_400_000
  return points.map((p) => {
    const window = points.filter((q) => q.at <= p.at && q.at > p.at - span)
    return { at: p.at, value: window.reduce((s, q) => s + q.value, 0) / window.length }
  })
}

import type { Extras, Macros, Micro, Micros, Per100g } from './db.ts'

export const round1 = (n: number): number => Math.round(n * 10) / 10

/** What's left of a target, from the eaten amount as it is shown (rounded), so 150 − 54 always reads 96, never 97. */
export const leftOf = (target: number, eaten: number): number => Math.round(target) - Math.round(eaten)

export function scale(per100g: Per100g, grams: number): Macros {
  const f = grams / 100
  return {
    calories: Math.round(per100g.calories * f),
    protein: round1(per100g.protein * f),
    carbs: round1(per100g.carbs * f),
    fat: round1(per100g.fat * f),
  }
}

/** Three figures are plenty, and keep records small. */
export const tidyMicro = (n: number): number => (n === 0 ? 0 : Number(n.toPrecision(3)))

export const scaleMicros = (m: Micros, f: number): Micros => Object.fromEntries((Object.entries(m) as [Micro, number][]).map(([k, v]) => [k, tidyMicro(v * f)]))

/** Fiber, sugar, sodium, vitamins and minerals for an amount, leaving out whatever isn't known. */
export function extrasFor(per100g: Per100g, grams: number): Extras {
  const f = grams / 100
  return {
    ...(per100g.fiber !== undefined && { fiber: round1(per100g.fiber * f) }),
    ...(per100g.sugar !== undefined && { sugar: round1(per100g.sugar * f) }),
    ...(per100g.sodium !== undefined && { sodium: Math.round(per100g.sodium * f) }),
    ...(per100g.micros && Object.keys(per100g.micros).length > 0 && { micros: scaleMicros(per100g.micros, f) }),
  }
}

export function sumMacros(items: Macros[]): Macros {
  const t = items.reduce(
    (a, i) => ({
      calories: a.calories + i.calories,
      protein: a.protein + i.protein,
      carbs: a.carbs + i.carbs,
      fat: a.fat + i.fat,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 },
  )
  return { calories: Math.round(t.calories), protein: round1(t.protein), carbs: round1(t.carbs), fat: round1(t.fat) }
}

/** Per-100g macros implied by a logged amount. */
export function per100gOf(m: Macros, grams: number): Per100g {
  const f = grams > 0 ? 100 / grams : 0
  return { calories: m.calories * f, protein: m.protein * f, carbs: m.carbs * f, fat: m.fat * f }
}

/** Label values are per serving; foods are stored per 100 g. */
export function per100gFromServing(servingGrams: number, v: Macros & { fiber?: number; sugar?: number; sodium?: number; micros?: Micros }): Per100g {
  const f = 100 / servingGrams
  return {
    calories: round1(v.calories * f),
    protein: round1(v.protein * f),
    carbs: round1(v.carbs * f),
    fat: round1(v.fat * f),
    ...(v.fiber != null && { fiber: round1(v.fiber * f) }),
    ...(v.sugar != null && { sugar: round1(v.sugar * f) }),
    ...(v.sodium != null && { sodium: Math.round(v.sodium * f) }),
    ...(v.micros && Object.keys(v.micros).length > 0 && { micros: scaleMicros(v.micros, f) }),
  }
}

export { mealForNow } from './mealTimes.ts'

/** True when stated calories differ from 4P + 4C + 9F by more than 20%. */
export function isSuspect(p: Macros): boolean {
  const calc = 4 * p.protein + 4 * p.carbs + 9 * p.fat
  if (calc < 5 && p.calories < 5) return false
  return Math.abs(p.calories - calc) > 0.2 * Math.max(calc, 1)
}

export type Extra = 'fiber' | 'sugar' | 'sodium'
export const EXTRAS: { key: Extra; label: string; unit: string }[] = [
  { key: 'fiber', label: 'Fiber', unit: 'g' },
  { key: 'sugar', label: 'Sugar', unit: 'g' },
  { key: 'sodium', label: 'Sodium', unit: 'mg' },
]

/**
 * Fiber, sugar and sodium added up only from the foods that have them. A food with no value is unknown,
 * never zero, so `unknown` says how many foods are left out of each total.
 */
export function sumExtras(items: Extras[]): Record<Extra, { total: number; known: number; unknown: number }> {
  const out = {} as Record<Extra, { total: number; known: number; unknown: number }>
  for (const { key } of EXTRAS) {
    const known = items.filter((i) => typeof i[key] === 'number')
    const total = known.reduce((s, i) => s + (i[key] as number), 0)
    out[key] = { total: key === 'sodium' ? Math.round(total) : round1(total), known: known.length, unknown: items.length - known.length }
  }
  return out
}

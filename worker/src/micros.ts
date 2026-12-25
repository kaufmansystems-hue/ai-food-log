/** The vitamins and minerals the app keeps (the same names as in src/services/db.ts), their unit, and the most a pill could believably hold. */
const MICROS: [name: string, unit: 'mg' | 'mcg', mostPer100g: number, mostInPills: number][] = [
  ['magnesium', 'mg', 2000, 2000],
  ['potassium', 'mg', 20_000, 5000],
  ['calcium', 'mg', 5000, 5000],
  ['iron', 'mg', 200, 300],
  ['zinc', 'mg', 200, 300],
  ['folate', 'mcg', 5000, 20_000],
  ['vitaminA', 'mcg', 15_000, 15_000],
  ['vitaminB12', 'mcg', 500, 10_000],
  ['vitaminC', 'mg', 5000, 10_000],
  ['vitaminD', 'mcg', 250, 1250],
  ['vitaminE', 'mg', 500, 1000],
  ['vitaminK', 'mcg', 5000, 1000],
]

export const MICRO_WORDS = MICROS.map(([name, unit]) => `"${name}" (${unit})`).join(', ')

/** Only the ones with a sensible number; anything else is left out. */
export function checkMicros(raw: unknown, from: 'food' | 'pill'): Record<string, number> {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: Record<string, number> = {}
  for (const [name, , food, pill] of MICROS) {
    const v = o[name]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= (from === 'food' ? food : pill)) out[name] = v === 0 ? 0 : Number(v.toPrecision(3))
  }
  return out
}

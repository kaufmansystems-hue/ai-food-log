/**
 * Exact amounts typed in a meal. The AI says what amount and unit were typed; the maths happens here, so the numbers
 * are always exact: "200 g" is 200 g, "6 oz" is 170.1 g, "200 calories of granola" is whatever weight of that granola
 * has exactly 200 kcal, and "a small banana" is a small banana's weight.
 */
import type { Per100g, ServingSize } from './db.ts'
import { sizeCount, sizesOf } from './sizes.ts'

export interface TypedAmount {
  amount: number
  unit: string
}

const WEIGHT: Record<string, number> = { g: 1, gram: 1, grams: 1, kg: 1000, oz: 28.35, ounce: 28.35, ounces: 28.35, lb: 453.6, lbs: 453.6, pound: 453.6, pounds: 453.6 }
const VOLUME: Record<string, number> = { ml: 1, l: 1000, cup: 236.6, cups: 236.6, tbsp: 14.8, tablespoon: 14.8, tsp: 4.9, teaspoon: 4.9, 'fl oz': 29.6 }
const r1 = (n: number): number => Math.round(n * 10) / 10

export type AmountKind = 'weight' | 'kcal' | 'protein' | 'size'

export function kindOf(unit: string): AmountKind {
  const u = unit.toLowerCase().trim()
  if (WEIGHT[u] !== undefined) return 'weight'
  if (/^(kcal|cal|cals|calories?)$/.test(u)) return 'kcal'
  if (/protein/.test(u)) return 'protein'
  return 'size'
}

const singular = (w: string): string => w.toLowerCase().replace(/(es|s)$/, '')

/**
 * Grams for a typed amount of a food. Undefined when it can't be worked out, so the AI's own grams stay.
 * `size` is the named size used, such as "1 small banana", to show on the review screen.
 */
export function exactGrams(t: TypedAmount, per100g: Pick<Per100g, 'calories' | 'protein'>, food: { name: string; servings?: ServingSize[] }): { grams: number; size?: ServingSize } | undefined {
  const unit = t.unit.toLowerCase().trim()
  const kind = kindOf(unit)
  if (!(t.amount > 0)) return undefined
  if (kind === 'weight') return { grams: r1(t.amount * WEIGHT[unit]) }
  if (kind === 'kcal') return per100g.calories > 0 ? { grams: r1((t.amount * 100) / per100g.calories) } : undefined
  if (kind === 'protein') return per100g.protein > 0 ? { grams: r1((t.amount * 100) / per100g.protein) } : undefined
  // A size or count: the food's own sizes first, such as "1 small banana" or "1 slice".
  const word = singular(unit)
  const matches = sizesOf(food).filter((s) => s.label.toLowerCase().split(/[\s,()]+/).map(singular).includes(word))
  // Eggs come large unless said otherwise; other foods medium.
  const size = matches.find((s) => /\blarge egg\b/i.test(s.label) && !/extra/i.test(s.label)) ?? matches.find((s) => /\bmedium\b/i.test(s.label)) ?? matches[0]
  if (size) return { grams: r1((t.amount / sizeCount(size.label)) * size.grams), size }
  if (VOLUME[unit] !== undefined) return { grams: r1(t.amount * VOLUME[unit]) }
  return undefined
}

/** How a typed amount reads on the review screen, such as "200 kcal (44 g)" or "1 small banana (101 g)". */
export function typedText(t: TypedAmount, grams: number, size?: ServingSize): string {
  const kind = kindOf(t.unit)
  const g = `${r1(grams)} g`
  const whole = `${Math.round(grams)} g`
  if (kind === 'weight') return t.unit === 'g' ? g : `${t.amount} ${t.unit} (${g})`
  if (kind === 'kcal') return `${t.amount} kcal (${whole})`
  if (kind === 'protein') return `${t.amount} g protein (${whole})`
  if (size) return `${t.amount === sizeCount(size.label) ? size.label : `${t.amount} × ${size.label}`} (${g})`
  return `${t.amount} ${t.unit} (${g})`
}

/** Other sizes of the same kind, such as small, medium and large bananas, for switching in one tap. */
export function sizeChoices(food: { name: string; servings?: ServingSize[] }, size?: ServingSize): ServingSize[] {
  if (!size) return []
  const all = sizesOf(food)
  const family = all.filter((s) => /\b(small|medium|large|extra large)\b/i.test(s.label))
  return family.length > 1 && family.includes(size) ? family : []
}

/** The words that say a unit, to check it was really said ("2 cups"), not guessed by the AI ("two coffees"). */
const SAID: [RegExp, RegExp][] = [
  [/^(g|gram|grams)$/, /\d\s*g\b|\bgrams?\b/],
  [/^kg$/, /\bkg\b|kilo/],
  [/^(oz|ounce|ounces)$/, /\boz\b|ounce/],
  [/^(lb|lbs|pound|pounds)$/, /\blbs?\b|pound/],
  [/^ml$/, /\d\s*ml\b|millilit/],
  [/^l$/, /\d\s*l\b|\blit(er|re)s?\b/],
  [/^fl oz$/, /fl\.? ?oz|fluid/],
  [/^(cup|cups)$/, /\bcups?\b|\bmugs?\b/],
  [/^(tbsp|tablespoon)$/, /tbsp|tablespoon/],
  [/^(tsp|teaspoon)$/, /\btsp|teaspoon/],
  [/^(kcal|cal|cals|calorie|calories)$/, /\bk?cals?\b|calorie/],
  [/protein/, /protein/],
]

/** Did the words say this unit? "two coffees" doesn't say cups; "2 cups of coffee" does. */
export function unitSaid(unit: string, words: string): boolean {
  const u = unit.toLowerCase().trim()
  const m = words.toLowerCase()
  const known = SAID.find(([unitRe]) => unitRe.test(u))
  if (known) return known[1].test(m)
  const word = singular(u).replace(/[^a-z ]/g, '')
  return !!word && new RegExp(`\\b${word}`).test(m)
}

/** A unit that measures (weight, volume, calories, protein) rather than counting servings or pieces. */
export const isMeasure = (unit: string): boolean => {
  const u = unit.toLowerCase().trim()
  return kindOf(u) !== 'size' || VOLUME[u] !== undefined
}

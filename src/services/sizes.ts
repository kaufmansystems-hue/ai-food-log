/**
 * Everyday sizes of foods, such as "1 medium banana" = 118 g, so amounts can be chosen in real units.
 * A food's own sizes (from a label, the barcode database, USDA or an import) come first. For common foods
 * with none, a small built-in list from USDA's own portions fills in, so they work offline too.
 */
import type { Food, ServingSize } from './db.ts'

/** USDA portion weights for everyday foods (FoodData Central, SR Legacy). Matched by the words in a food's name. */
const COMMON: { words: RegExp; not?: RegExp; sizes: ServingSize[] }[] = [
  { words: /\bbananas?\b/, not: /\b(chips?|dried|dehydrated|powder|bread)\b/, sizes: [{ label: '1 small banana', grams: 101 }, { label: '1 medium banana', grams: 118 }, { label: '1 large banana', grams: 136 }] },
  { words: /\bapples?\b/, not: /\b(juice|sauce|chips?|dried|pie|butter|cider)\b/, sizes: [{ label: '1 small apple', grams: 149 }, { label: '1 medium apple', grams: 182 }, { label: '1 large apple', grams: 223 }] },
  { words: /\beggs?\b/, not: /\b(nog|plant|noodles?|roll|salad|substitute)\b/, sizes: [{ label: '1 medium egg', grams: 44 }, { label: '1 large egg', grams: 50 }, { label: '1 extra large egg', grams: 56 }] },
  { words: /\bbagels?\b/, sizes: [{ label: '1 small bagel', grams: 69 }, { label: '1 medium bagel', grams: 105 }, { label: '1 large bagel', grams: 131 }] },
  { words: /\bavocados?\b/, not: /\boil\b/, sizes: [{ label: '½ avocado', grams: 68 }, { label: '1 avocado', grams: 136 }, { label: '1 cup, sliced', grams: 146 }] },
  { words: /\bpotato(es)?\b/, not: /\b(chips?|fries|french|sweet|salad|flour|starch|mashed)\b/, sizes: [{ label: '1 small potato', grams: 170 }, { label: '1 medium potato', grams: 213 }, { label: '1 large potato', grams: 299 }] },
  { words: /\bchicken\b.*\bbreast\b|\bbreast\b.*\bchicken\b/, not: /\b(nuggets?|patty|deli|sliced)\b/, sizes: [{ label: '3 oz', grams: 85 }, { label: '½ breast', grams: 118 }, { label: '1 breast', grams: 236 }] },
  { words: /\bbread\b/, not: /\b(crumbs?|sticks?|pudding|banana|corn)\b/, sizes: [{ label: '1 slice', grams: 32 }, { label: '2 slices', grams: 64 }] },
  { words: /\bmilk\b/, not: /\b(powder|dry|chocolate bar)\b/, sizes: [{ label: '1 cup', grams: 244 }, { label: '½ cup', grams: 122 }] },
  { words: /\b(rice|oats|oatmeal)\b/, not: /\b(cakes?|crackers?|milk|flour|bran|bars?)\b/, sizes: [{ label: '½ cup cooked', grams: 93 }, { label: '1 cup cooked', grams: 186 }] },
]

/** "2 scoops" -> 2, "½ cup" -> 0.5, "1 medium" -> 1. */
export function sizeCount(label: string): number {
  const m = label.trim().match(/^(\d+(?:\.\d+)?|\d+\/\d+|½|¼|¾)\s/)
  if (!m) return 1
  const t = m[1]
  if (t === '½') return 0.5
  if (t === '¼') return 0.25
  if (t === '¾') return 0.75
  if (t.includes('/')) {
    const [a, b] = t.split('/').map(Number)
    return a / b
  }
  return Number(t)
}

const plain = (s: string) => s.toLowerCase()

/** Built-in sizes for a food's name, if it's an everyday food. */
export function commonSizes(name: string): ServingSize[] {
  const n = plain(name)
  return COMMON.find((c) => c.words.test(n) && !c.not?.test(n))?.sizes ?? []
}

/** Every size known for a food: its own first, then the built-in ones, without repeats. */
export function sizesOf(food: Pick<Food, 'name' | 'servings'>): ServingSize[] {
  const seen = new Set<string>()
  return [...(food.servings ?? []), ...commonSizes(food.name)].filter((s) => s.grams > 0 && !seen.has(plain(s.label)) && seen.add(plain(s.label)))
}

/** The size to show under a food's name: a medium one if there is, otherwise the first. */
export function mainSize(food: Pick<Food, 'name' | 'servings'>): ServingSize | undefined {
  const all = sizesOf(food)
  return all.find((s) => /\bmedium\b/i.test(s.label)) ?? all.find((s) => /\blarge egg\b/i.test(s.label)) ?? all[0]
}

/** "1 medium banana (118 g)" */
export const sizeText = (s: ServingSize): string => `${s.label} (${Math.round(s.grams * 10) / 10} g)`

/** A size from a label or the barcode database, such as "1 cup (28 g)", without the grams repeated in it. */
export function sizeFromText(text: string | undefined, grams: number): ServingSize | undefined {
  if (!(grams > 0)) return undefined
  const label = (text ?? '').replace(/\(\s*[\d.]+\s*g\s*\)/i, '').replace(/^\s*[\d.]+\s*g\s*$/i, '').trim()
  return { label: label || '1 serving', grams: Math.round(grams * 10) / 10 }
}

/** "1 medium banana · 118 g · 105 kcal", for under a food's name in a list. */
export function sizeLine(food: Pick<Food, 'name' | 'servings' | 'per100g' | 'source'>): string | undefined {
  if (food.source === 'recipe') return undefined
  const s = mainSize(food)
  return s && `${s.label} · ${Math.round(s.grams * 10) / 10} g · ${Math.round((food.per100g.calories * s.grams) / 100)} kcal`
}

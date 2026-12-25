import { HttpError } from './http.ts'

export interface FoodItem {
  name: string
  grams: number
  calories: number
  protein: number
  carbs: number
  fat: number
  /** the amount exactly as typed, when one was */
  amount?: number
  /** its unit as typed: g, oz, lb, kcal, protein, cup, small, slice… */
  unit?: string
}

const num = (v: unknown, max: number): number | null => {
  const n = typeof v === 'string' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > max) return null
  return n
}
const r1 = (n: number): number => Math.round(n * 10) / 10

export function validateItem(raw: unknown): FoodItem | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 120) : ''
  const grams = num(o.grams, 5000)
  const calories = num(o.calories, 5000)
  const protein = num(o.protein, 500)
  const carbs = num(o.carbs, 800)
  const fat = num(o.fat, 500)
  if (!name || !grams || grams <= 0 || calories == null || protein == null || carbs == null || fat == null) return null
  const amount = num(o.amount, 100_000)
  const unit = typeof o.unit === 'string' ? o.unit.trim().toLowerCase().slice(0, 20) : ''
  return { name, grams: r1(grams), calories: Math.round(calories), protein: r1(protein), carbs: r1(carbs), fat: r1(fat), ...(amount && unit && { amount, unit }) }
}

/** Accepts `{ items: [...] }` or a bare array; drops invalid items; throws if none survive. */
export function validateItems(raw: unknown, max = 30): FoodItem[] {
  const list = Array.isArray(raw) ? raw : (raw as { items?: unknown })?.items
  if (!Array.isArray(list)) throw new HttpError(502, 'Model reply had no items array')
  const items = list.slice(0, max).map(validateItem).filter((i): i is FoodItem => i !== null)
  if (!items.length) throw new HttpError(502, 'Model reply had no valid items')
  return items
}

export interface IngredientItem extends FoodItem {
  /** The original ingredient line */
  text: string
}

export function validateIngredients(raw: unknown): IngredientItem[] {
  const list = (raw as { items?: unknown })?.items
  if (!Array.isArray(list)) throw new HttpError(502, 'Model reply had no ingredient list')
  const out: IngredientItem[] = []
  for (const r of list.slice(0, 60)) {
    const item = validateItem(r)
    if (!item) continue
    const text = typeof (r as { text?: unknown }).text === 'string' ? (r as { text: string }).text.slice(0, 200) : item.name
    out.push({ ...item, text })
  }
  if (!out.length) throw new HttpError(502, 'Model reply had no valid ingredients')
  return out
}

export interface LabelData {
  name: string
  servingGrams: number
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  sugar?: number
  /** milligrams */
  sodium?: number
  /** micrograms */
  vitaminD?: number
  calcium?: number
  iron?: number
  potassium?: number
}

export interface FrontData {
  name: string
  brand: string
}

export function validateFront(raw: unknown): FrontData {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 120) : '')
  const front = { name: text(o.name), brand: text(o.brand) }
  if (!front.name && !front.brand) throw new HttpError(422, 'Could not read a product name from that photo')
  return front
}

export function validateLabel(raw: unknown): LabelData {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 120) : ''
  const servingGrams = num(o.servingGrams, 5000)
  const calories = num(o.calories, 5000)
  const protein = num(o.protein, 500)
  const carbs = num(o.carbs, 800)
  const fat = num(o.fat, 500)
  if (!servingGrams || servingGrams <= 0 || calories == null || protein == null || carbs == null || fat == null) {
    throw new HttpError(502, 'Could not read a nutrition label from that photo')
  }
  const opt = (v: unknown, max: number): number | undefined => num(v, max) ?? undefined
  return {
    name: name || 'Scanned product',
    servingGrams: r1(servingGrams),
    calories: Math.round(calories),
    protein: r1(protein),
    carbs: r1(carbs),
    fat: r1(fat),
    fiber: opt(o.fiber, 500),
    sugar: opt(o.sugar, 800),
    sodium: opt(o.sodium, 50000),
    vitaminD: opt(o.vitaminD, 1000),
    calcium: opt(o.calcium, 5000),
    iron: opt(o.iron, 200),
    potassium: opt(o.potassium, 10000),
  }
}

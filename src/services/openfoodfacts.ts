import { sizeFromText } from './sizes.ts'
import { MICROS, type Food, type Micro, type Micros } from './db.ts'
import { workerFetch } from './ai.ts'
import { isSuspect, round1, tidyMicro } from './nutrition.ts'

const BASE = 'https://world.openfoodfacts.org'
const FIELDS = 'code,product_name,brands,serving_quantity,serving_size,nutriments'
const TIMEOUT_MS = 12_000

interface OffProduct {
  code?: string
  product_name?: string
  brands?: string
  serving_quantity?: number | string
  serving_size?: string
  nutriments?: Record<string, number | string | undefined>
}

/** Open Food Facts' names, all in grams per 100 g, and what turns them into our mg or mcg. */
const OFF_MICROS: Record<Micro, [names: string[], times: number]> = {
  magnesium: [['magnesium'], 1e3],
  potassium: [['potassium'], 1e3],
  calcium: [['calcium'], 1e3],
  iron: [['iron'], 1e3],
  zinc: [['zinc'], 1e3],
  folate: [['vitamin-b9', 'folates'], 1e6],
  vitaminA: [['vitamin-a'], 1e6],
  vitaminB12: [['vitamin-b12'], 1e6],
  vitaminC: [['vitamin-c'], 1e3],
  vitaminD: [['vitamin-d'], 1e6],
  vitaminE: [['vitamin-e'], 1e3],
  vitaminK: [['vitamin-k'], 1e6],
}
/** Volunteers type these in, sometimes in the wrong unit. More than this per 100 g isn't believable, so it counts as unknown. */
const MOST: Record<Micro, number> = { magnesium: 2000, potassium: 20_000, calcium: 5000, iron: 200, zinc: 200, folate: 5000, vitaminA: 15_000, vitaminB12: 500, vitaminC: 5000, vitaminD: 250, vitaminE: 500, vitaminK: 5000 }

export function microsFromOff(n: Record<string, number | string | undefined>): Micros {
  const out: Micros = {}
  for (const k of MICROS) {
    const [names, times] = OFF_MICROS[k]
    const raw = names.map((name) => n[`${name}_100g`]).find((v) => v != null && v !== '')
    const v = Number(raw) * times
    if (raw != null && Number.isFinite(v) && v >= 0 && v <= MOST[k]) out[k] = tidyMicro(v)
  }
  return out
}

/** Just the vitamins and minerals for a barcode; undefined when there was no answer. */
export async function offMicros(code: string): Promise<Micros | undefined> {
  const body = await getJson<{ status?: number; product?: OffProduct }>(`${BASE}/api/v2/product/${encodeURIComponent(code)}.json?fields=nutriments`)
  return body?.status === 1 ? microsFromOff(body.product?.nutriments ?? {}) : undefined
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}

/** Convert an Open Food Facts product (nutriments are per 100 g) into a Food, or null if unusable. */
export function offToFood(p: OffProduct): Food | null {
  const n = p.nutriments ?? {}
  const val = (k: string): number | undefined => {
    const v = Number(n[k])
    return n[k] != null && n[k] !== '' && Number.isFinite(v) ? v : undefined
  }
  const kcal = val('energy-kcal_100g') ?? (val('energy_100g') != null ? val('energy_100g')! / 4.184 : undefined)
  const protein = val('proteins_100g')
  const carbs = val('carbohydrates_100g')
  const fat = val('fat_100g')
  const name = p.product_name?.trim()
  if (!name || kcal == null || protein == null || carbs == null || fat == null) return null
  return foodOf(p, name, kcal, protein, carbs, fat, [])
}

/** For a barcode: the product is used even with numbers missing, which are flagged to fill in from the label. */
export function offToFoodPartly(p: OffProduct): Food | null {
  const n = p.nutriments ?? {}
  const val = (k: string): number | undefined => {
    const v = Number(n[k])
    return n[k] != null && n[k] !== '' && Number.isFinite(v) ? v : undefined
  }
  const name = p.product_name?.trim()
  if (!name) return null
  const kcal = val('energy-kcal_100g') ?? (val('energy_100g') != null ? val('energy_100g')! / 4.184 : undefined)
  const got = { calories: kcal, protein: val('proteins_100g'), carbs: val('carbohydrates_100g'), fat: val('fat_100g') }
  const missing = (Object.keys(got) as (keyof typeof got)[]).filter((k) => got[k] == null)
  if (missing.length === 4) return null
  return foodOf(p, name, got.calories ?? 0, got.protein ?? 0, got.carbs ?? 0, got.fat ?? 0, missing)
}

function foodOf(p: OffProduct, name: string, kcal: number, protein: number, carbs: number, fat: number, missing: ('calories' | 'protein' | 'carbs' | 'fat')[]): Food {
  const n = p.nutriments ?? {}
  const val = (k: string): number | undefined => {
    const v = Number(n[k])
    return n[k] != null && n[k] !== '' && Number.isFinite(v) ? v : undefined
  }
  const fiber = val('fiber_100g')
  const sugar = val('sugars_100g')
  const sodiumG = val('sodium_100g')
  const micros = microsFromOff(n)
  const per100g = {
    calories: Math.round(kcal),
    protein: round1(protein),
    carbs: round1(carbs),
    fat: round1(fat),
    ...(fiber != null && { fiber: round1(fiber) }),
    ...(sugar != null && { sugar: round1(sugar) }),
    ...(sodiumG != null && { sodium: Math.round(sodiumG * 1000) }),
    micros,
  }
  const serving = Number(p.serving_quantity)
  return {
    name,
    brand: p.brands?.split(',')[0]?.trim() || undefined,
    barcode: p.code || undefined,
    per100g,
    defaultServingGrams: serving > 0 ? serving : 100,
    ...(serving > 0 && { servings: [sizeFromText(p.serving_size, serving)!] }),
    source: 'off',
    suspect: !missing.length && isSuspect(per100g),
    ...(missing.length && { checkLabel: missing }),
  }
}

export async function offBarcode(code: string): Promise<Food | null> {
  const body = await getJson<{ status?: number; product?: OffProduct }>(
    `${BASE}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`,
  )
  return body?.status === 1 && body.product ? offToFood({ ...body.product, code }) : null
}

/**
 * Open Food Facts for one form of a barcode: a food, null when it isn't there, or a throw when it couldn't answer.
 * A product with numbers missing still counts.
 */
export async function offBarcodeOnce(code: string, signal: AbortSignal): Promise<Food | null> {
  const res = await fetch(`${BASE}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`, { signal })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Open Food Facts ${res.status}`)
  const body = (await res.json()) as { status?: number; product?: OffProduct }
  return body.status === 1 && body.product ? offToFoodPartly({ ...body.product, code }) : null
}

export async function offSearch(query: string, limit = 6): Promise<Food[]> {
  try {
    const { products } = await workerFetch<{ products: OffProduct[] }>(`/off/search?q=${encodeURIComponent(query)}`)
    return products
      .map(offToFood)
      .filter((f): f is Food => f !== null)
      .slice(0, limit)
  } catch {
    return []
  }
}

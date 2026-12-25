import { HttpError, isMock, type Env } from '../http.ts'
import { mockSearch } from '../mock.ts'
import { portionsOf, type Portion, type RawPortion } from '../portions.ts'

export type Micros = Record<string, number>

export interface UsdaFood {
  fdcId: number
  name: string
  brand?: string
  /** UPC/EAN for branded foods */
  gtin?: string
  servingGrams?: number
  per100g: { calories: number; protein: number; carbs: number; fat: number; fiber?: number; sugar?: number; sodium?: number; micros?: Micros }
  /** numbers that were missing and count as 0, for a barcode lookup */
  missing?: string[]
}

interface RawNutrient {
  nutrientId?: number
  unitName?: string
  value?: number
  /** a single food's page words it this way instead */
  nutrient?: { id?: number; unitName?: string }
  amount?: number
}

/** USDA's numbers for the vitamins and minerals the app keeps, and the unit it keeps them in (the same names as in src/services/db.ts). */
const MICRO_IDS: [name: string, unit: 'mg' | 'ug', ids: number[]][] = [
  ['magnesium', 'mg', [1090]],
  ['potassium', 'mg', [1092]],
  ['calcium', 'mg', [1087]],
  ['iron', 'mg', [1089]],
  ['zinc', 'mg', [1095]],
  // Folate as it counts toward the goal (DFE), else plain total.
  ['folate', 'ug', [1190, 1177]],
  ['vitaminA', 'ug', [1106]],
  ['vitaminB12', 'ug', [1178]],
  ['vitaminC', 'mg', [1162]],
  ['vitaminD', 'ug', [1114, 1110]],
  ['vitaminE', 'mg', [1109]],
  ['vitaminK', 'ug', [1185]],
]
const IN_UG: Record<string, number> = { g: 1e6, mg: 1e3, ug: 1, '\u00b5g': 1, mcg: 1 }

/** Per 100 g, only the ones USDA has a number for. A unit it doesn't know is left out, never guessed. */
export function microsOf(nutrients: RawNutrient[] = []): Micros {
  const out: Micros = {}
  for (const [name, unit, ids] of MICRO_IDS)
    for (const id of ids) {
      const n = nutrients.find((x) => (x.nutrientId ?? x.nutrient?.id) === id && typeof (x.value ?? x.amount) === 'number')
      if (!n) continue
      const value = (n.value ?? n.amount)!
      const from = (n.unitName ?? n.nutrient?.unitName ?? '').toLowerCase()
      // Vitamin D's older unit: 40 IU is 1 mcg.
      const ug = id === 1110 ? (from === 'iu' ? value / 40 : undefined) : IN_UG[from] !== undefined ? value * IN_UG[from] : undefined
      if (ug === undefined || ug < 0) continue
      out[name] = ug === 0 ? 0 : Number((unit === 'mg' ? ug / 1000 : ug).toPrecision(3))
      break
    }
  return out
}

interface RawFood {
  fdcId: number
  description?: string
  brandOwner?: string
  brandName?: string
  gtinUpc?: string
  servingSize?: number
  servingSizeUnit?: string
  foodNutrients?: RawNutrient[]
}

const r1 = (n: number): number => Math.round(n * 10) / 10

function titleCase(s: string): string {
  if (s !== s.toUpperCase()) return s
  return s.toLowerCase().replace(/(^|[\s,(-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())
}

export function normalizeUsda(raw: RawFood, allowMissing = false): UsdaFood | null {
  const get = (...ids: number[]): number | undefined =>
    raw.foodNutrients?.find((n) => ids.includes(n.nutrientId ?? -1) && typeof n.value === 'number')?.value
  const calories = get(1008, 2047, 2048)
  const protein = get(1003)
  const carbs = get(1005)
  const fat = get(1004)
  const missing = (['calories', 'protein', 'carbs', 'fat'] as const).filter((_, i) => [calories, protein, carbs, fat][i] == null)
  if (!raw.description || missing.length === 4 || (missing.length && !allowMissing)) return null
  const fiber = get(1079)
  const sugar = get(2000, 1063)
  const sodium = get(1093)
  const micros = microsOf(raw.foodNutrients)
  const grams = raw.servingSizeUnit?.toLowerCase() === 'g' ? raw.servingSize : undefined
  return {
    fdcId: raw.fdcId,
    name: titleCase(raw.description),
    brand: raw.brandName || raw.brandOwner ? titleCase(raw.brandName || raw.brandOwner || '') : undefined,
    gtin: raw.gtinUpc,
    servingGrams: grams && grams > 0 ? grams : undefined,
    ...(missing.length && { missing: [...missing] }),
    per100g: {
      calories: Math.round(calories ?? 0),
      protein: r1(protein ?? 0),
      carbs: r1(carbs ?? 0),
      fat: r1(fat ?? 0),
      ...(fiber != null && { fiber: r1(fiber) }),
      ...(sugar != null && { sugar: r1(sugar) }),
      ...(sodium != null && { sodium: Math.round(sodium) }),
      // None at all may only mean the search left them out, so the app asks for the food itself later.
      ...(Object.keys(micros).length && { micros }),
    },
  }
}

/** One USDA search for the given data types. */
async function searchTypes(q: string, dataType: string, pageSize: number, key: string, allowMissing = false): Promise<UsdaFood[]> {
  const url = new URL('https://api.nal.usda.gov/fdc/v1/foods/search')
  url.searchParams.set('query', q)
  url.searchParams.set('pageSize', String(pageSize))
  url.searchParams.set('dataType', dataType)
  const res = await fetch(url, { headers: { 'X-Api-Key': key } })
  if (!res.ok) throw new HttpError(502, `USDA API error ${res.status}`)
  const body = (await res.json()) as { foods?: RawFood[] }
  return (body.foods ?? []).map((f) => normalizeUsda(f, allowMissing)).filter((f): f is UsdaFood => f !== null)
}

export async function usdaSearch(request: Request, env: Env): Promise<Response> {
  const q = new URL(request.url).searchParams.get('q')?.trim() ?? ''
  if (!q || q.length > 100) throw new HttpError(400, 'q must be 1-100 characters')
  if (isMock(env)) return Response.json({ foods: mockSearch(q), mock: true })
  if (!env.USDA_API_KEY) throw new HttpError(503, 'USDA_API_KEY is not configured')
  // A barcode: branded foods only, with any numbers missing still counted, so a real product isn't lost.
  if (new URL(request.url).searchParams.get('barcode') === '1') return Response.json({ foods: await searchTypes(q, 'Branded', 25, env.USDA_API_KEY, true) })

  // Plain generic foods are searched separately and listed first, so store products cannot crowd them out.
  const [generic, branded] = await Promise.all([
    searchTypes(q, 'Foundation,SR Legacy', 50, env.USDA_API_KEY),
    searchTypes(q, 'Branded', 10, env.USDA_API_KEY),
  ])
  return Response.json({ foods: [...generic, ...branded] })
}

const MOCK_PORTIONS: Portion[] = [
  { label: '1 small (6" to 6-7/8" long)', grams: 101 },
  { label: '1 medium (7" to 7-7/8" long)', grams: 118 },
  { label: '1 large (8" to 8-7/8" long)', grams: 136 },
]

/** GET /usda/portions?id=: a food's common sizes, and its vitamins and minerals per 100 g, fetched once when the food is first used and saved with it. */
export async function usdaPortions(request: Request, env: Env): Promise<Response> {
  const id = Number(new URL(request.url).searchParams.get('id'))
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'id must be a USDA food id')
  if (isMock(env)) return Response.json({ portions: MOCK_PORTIONS, micros: { magnesium: 27, potassium: 358, calcium: 5, iron: 0.26, zinc: 0.15, folate: 20, vitaminA: 3, vitaminB12: 0, vitaminC: 8.7, vitaminD: 0, vitaminE: 0.1, vitaminK: 0.5 }, mock: true })
  if (!env.USDA_API_KEY) throw new HttpError(503, 'USDA_API_KEY is not configured')
  const res = await fetch(`https://api.nal.usda.gov/fdc/v1/food/${id}?format=full`, { headers: { 'X-Api-Key': env.USDA_API_KEY } })
  if (res.status === 404) return Response.json({ portions: [], micros: {} })
  if (!res.ok) throw new HttpError(502, `USDA API error ${res.status}`)
  const food = (await res.json()) as { foodPortions?: RawPortion[]; foodNutrients?: RawNutrient[] }
  return Response.json({ portions: portionsOf(food), micros: microsOf(food.foodNutrients) })
}

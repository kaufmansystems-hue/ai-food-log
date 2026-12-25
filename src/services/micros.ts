/*
 * Vitamins and minerals, from food and pills. A listed number always wins; where a food lists none, the AI's estimate is
 * used and marked as one. With neither it is unknown, never zero, so nothing is called low unless most of what was eaten
 * has a number. "Low" is about what was eaten: a real deficiency takes a blood test.
 */
import { workerFetch } from './ai.ts'
import { shiftDate, todayStr } from './dates.ts'
import { MICROS, db, onNewEntry, type Entry, type Food, type Micro, type Micros, type MicrosGuess, type PillRow, type ProfileSettings, type Recipe } from './db.ts'
import { offMicros } from './openfoodfacts.ts'
import { scale, scaleMicros, tidyMicro } from './nutrition.ts'

export const MICRO: Record<Micro, { label: string; unit: 'mg' | 'mcg'; what: string }> = {
  magnesium: { label: 'Magnesium', unit: 'mg', what: 'For muscles, nerves and steady energy.' },
  potassium: { label: 'Potassium', unit: 'mg', what: 'For blood pressure, muscles and the heart. With kidney trouble or some blood pressure pills, ask your doctor before eating more of it.' },
  calcium: { label: 'Calcium', unit: 'mg', what: 'For bones and teeth.' },
  iron: { label: 'Iron', unit: 'mg', what: 'For carrying oxygen in the blood. Vitamin C in the same meal helps your body take in iron from plants.' },
  zinc: { label: 'Zinc', unit: 'mg', what: 'For healing and fighting off illness.' },
  folate: { label: 'Folate', unit: 'mcg', what: 'For making new cells. It matters most before and during pregnancy.' },
  vitaminA: { label: 'Vitamin A', unit: 'mcg', what: 'For eyes and skin.' },
  vitaminB12: { label: 'Vitamin B12', unit: 'mcg', what: 'For nerves and blood. It comes almost only from animal foods and foods with it added.' },
  vitaminC: { label: 'Vitamin C', unit: 'mg', what: 'For healing and for taking in iron.' },
  vitaminD: { label: 'Vitamin D', unit: 'mcg', what: 'For bones. Your skin also makes it in the sun, which the app can\'t see, so low in food is common.' },
  vitaminE: { label: 'Vitamin E', unit: 'mg', what: 'Protects your cells.' },
  vitaminK: { label: 'Vitamin K', unit: 'mcg', what: 'For blood clotting. If you take a blood thinner such as warfarin, ask your doctor before changing how much you eat.' },
}

// ---------- Daily goals ----------

export type NutrientSex = 'male' | 'female'
export type AgeBand = '19' | '31' | '51' | '71'
export const AGE_BANDS: { id: AgeBand; label: string }[] = [
  { id: '19', label: '19 to 30' },
  { id: '31', label: '31 to 50' },
  { id: '51', label: '51 to 70' },
  { id: '71', label: '71 or older' },
]

/** The Daily Values on US food labels, until I say my age and sex. */
const LABEL_GOALS: Record<Micro, number> = { magnesium: 420, potassium: 4700, calcium: 1300, iron: 18, zinc: 11, folate: 400, vitaminA: 900, vitaminB12: 2.4, vitaminC: 90, vitaminD: 20, vitaminE: 15, vitaminK: 120 }

/** The National Academies' recommended amounts for adults, not pregnant or breastfeeding. */
export function goalsFor(sex: NutrientSex, age: AgeBand): Record<Micro, number> {
  const man = sex === 'male'
  return {
    magnesium: (man ? 400 : 310) + (age === '19' ? 0 : man ? 20 : 10),
    potassium: man ? 3400 : 2600,
    calcium: age === '71' || (age === '51' && !man) ? 1200 : 1000,
    iron: man || age === '51' || age === '71' ? 8 : 18,
    zinc: man ? 11 : 8,
    folate: 400,
    vitaminA: man ? 900 : 700,
    vitaminB12: 2.4,
    vitaminC: man ? 90 : 75,
    vitaminD: age === '71' ? 20 : 15,
    vitaminE: 15,
    vitaminK: man ? 120 : 90,
  }
}

const bandOf = (age: number): AgeBand | undefined => (age >= 71 ? '71' : age >= 51 ? '51' : age >= 31 ? '31' : age >= 19 ? '19' : undefined)

/** My goals, and who they are for. Uses the answers from the weekly coach when I haven't said here. */
export function myGoals(s: Pick<ProfileSettings, 'nutrientSex' | 'nutrientAge' | 'coach'>): { goals: Record<Micro, number>; sex?: NutrientSex; age?: AgeBand; words: string } {
  const sex = s.nutrientSex ?? s.coach?.sex
  const age = s.nutrientAge ?? (s.coach?.age ? bandOf(s.coach.age) : undefined)
  if (!sex || !age) return { goals: LABEL_GOALS, words: 'the general ones on US food labels' }
  return { goals: goalsFor(sex, age), sex, age, words: `for a ${sex === 'male' ? 'man' : 'woman'}, ${AGE_BANDS.find((b) => b.id === age)!.label}` }
}

// ---------- Adding up ----------

/** This much of the calories must come from foods with a number before anything is called low. */
const ENOUGH_KNOWN = 0.75
/** Food with next to no calories, such as black coffee, says nothing about how much is unknown. */
const TINY_KCAL = 5

/** Per 100 g: what the food lists, and the AI's estimate for the rest. */
export type FoodMicros = Map<string, { per: Micros; guess?: Micros; kcal: number }>

const near = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(10, b * 0.15)
/** An estimate made for other calories was for a different food, so it no longer counts. */
export const guessFor = (g: MicrosGuess | undefined, kcal: number): Micros | undefined => (g && near(g.kcal, kcal) ? g.micros : undefined)

/** An entry's numbers: its own, or else its food's as it is now, when it is still the same food; and estimates for what neither lists. The diary's numbers aren't touched. */
export function microsOf(e: Entry, foods: FoodMicros): { listed: Micros; guess: Micros } {
  const food = e.foodId ? foods.get(e.foodId) : undefined
  const same = food && e.grams > 0 && near((food.kcal * e.grams) / 100, e.calories) ? food : undefined
  const guess = same?.guess ?? (e.grams > 0 ? guessFor(e.microsGuess, (e.calories * 100) / e.grams) : undefined)
  return {
    listed: e.micros ?? (same ? scaleMicros(same.per, e.grams / 100) : {}),
    guess: guess ? scaleMicros(guess, e.grams / 100) : {},
  }
}

/** A recipe's numbers per 100 g, from its ingredients' foods. One is known only when most of the calories have it. */
export function recipeMicros(recipe: Recipe, foods: Map<string, Food>, guesses = false): Micros | undefined {
  const lines = recipe.ingredients.map((i) => {
    const per = i.foodId ? foods.get(i.foodId)?.per100g : undefined
    return { grams: i.grams, kcal: per ? (per.calories * i.grams) / 100 : (i.macros?.calories ?? 100), micros: guesses ? { ...guessFor(i.foodId ? foods.get(i.foodId)?.microsGuess : undefined, per?.calories ?? 0), ...per?.micros } : per?.micros }
  })
  const total = lines.reduce((s, l) => s + l.kcal, 0)
  const dish = recipe.cookedGrams || recipe.totalGrams || lines.reduce((s, l) => s + l.grams, 0)
  if (!(total > 0) || !(dish > 0)) return undefined
  const out: Micros = {}
  for (const k of MICROS) {
    const known = lines.filter((l) => l.micros?.[k] !== undefined)
    if (known.reduce((s, l) => s + l.kcal, 0) < total * 0.85) continue
    out[k] = tidyMicro(known.reduce((s, l) => s + (l.micros![k]! * l.grams) / 100, 0) * (100 / dish))
  }
  return Object.keys(out).length ? out : undefined
}

/** Foods with numbers, for the entries given: their own, or a recipe's from its ingredients. */
export async function foodMicros(entries: Entry[]): Promise<FoodMicros> {
  const ids = [...new Set(entries.flatMap((e) => (e.foodId ? [e.foodId] : [])))]
  const out: FoodMicros = new Map()
  if (!ids.length) return out
  const foods = (await db.foods.bulkGet(ids)).filter((f): f is Food => !!f)
  const recipeIds = new Set(foods.filter((f) => f.source === 'recipe').map((f) => f.id!))
  const recipes = recipeIds.size ? await db.recipes.filter((r) => !!r.foodId && recipeIds.has(r.foodId)).toArray() : []
  const parts = new Map((await db.foods.bulkGet([...new Set(recipes.flatMap((r) => r.ingredients.flatMap((i) => (i.foodId ? [i.foodId] : []))))])).flatMap((f) => (f ? [[f.id!, f] as const] : [])))
  for (const f of foods) {
    const recipe = recipes.find((r) => r.foodId === f.id)
    const per = f.per100g.micros ?? (recipe && recipeMicros(recipe, parts)) ?? {}
    const guess = { ...guessFor(f.microsGuess, f.per100g.calories), ...(recipe && recipeMicros(recipe, parts, true)) }
    out.set(f.id!, { per, guess, kcal: f.per100g.calories })
  }
  return out
}

export interface MicroSum {
  total: number
  /** foods with a number, how many of those are only estimated, and all the foods that count */
  known: number
  guessed: number
  foods: number
  /** the share of the calories that has a number, 0 to 1 */
  share: number
}

export function sumMicro(key: Micro, entries: Entry[], foods: FoodMicros, pills: PillRow[] = []): MicroSum {
  let total = pills.reduce((s, p) => s + (p.micros[key] ?? 0), 0)
  let guessed = 0
  let known = 0
  let count = 0
  let knownKcal = 0
  let kcal = 0
  for (const e of entries) {
    if (e.pending) continue
    const { listed, guess } = microsOf(e, foods)
    const v = listed[key] ?? guess[key]
    if (v === undefined && e.calories < TINY_KCAL) continue
    count++
    kcal += e.calories
    if (v === undefined) continue
    known++
    if (listed[key] === undefined) guessed++
    knownKcal += e.calories
    total += v
  }
  return { total: tidyMicro(total), known, guessed, foods: count, share: kcal > 0 ? knownKcal / kcal : count ? known / count : 0 }
}

export const enoughKnown = (s: MicroSum): boolean => s.foods > 0 && s.share >= ENOUGH_KNOWN

/** Low, close or enough; "unknown" when too many foods have no number to say. */
export type Verdict = 'low' | 'close' | 'enough' | 'unknown'

/** What is known already reaches the goal: enough, whatever is missing. Otherwise the missing part gets the benefit of the doubt. */
export function verdictFor(total: number, share: number, goal: number): Verdict {
  if (total >= goal) return 'enough'
  if (share < ENOUGH_KNOWN) return 'unknown'
  const likely = total / share / goal
  return likely < 0.8 ? 'low' : 'close'
}

export interface MicroReport {
  key: Micro
  goal: number
  verdict: Verdict
  /** a day, on average, over the days that count */
  average: number
  lowDays: number
  known: number
  guessed: number
  foods: number
}

/** Days need this share of the calorie target to count, or a day I forgot to log would look like a day of missing vitamins. */
const FULL_DAY = 0.5
export const DAYS_NEEDED = 3

/** The days before today with most of a day's food logged. */
export function fullDays(entries: Entry[], target: number, today = todayStr()): Entry[][] {
  const byDay = new Map<string, Entry[]>()
  for (const e of entries) if (!e.pending && e.date < today) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e])
  return [...byDay.values()].filter((d) => d.reduce((s, e) => s + e.calories, 0) >= target * FULL_DAY)
}

export function report(days: Entry[][], foods: FoodMicros, goals: Record<Micro, number>, taken: PillRow[] = []): MicroReport[] {
  const pillsOn = days.map((d) => taken.filter((p) => p.date === d[0].date))
  return MICROS.map((key) => {
    const goal = goals[key]
    const daily = days.map((d, i) => sumMicro(key, d, foods, pillsOn[i]))
    const all = sumMicro(key, days.flat(), foods, pillsOn.flat())
    const average = days.length ? tidyMicro(all.total / days.length) : 0
    return {
      key,
      goal,
      average,
      verdict: days.length < DAYS_NEEDED ? 'unknown' : verdictFor(average, all.share, goal),
      lowDays: daily.filter((s) => verdictFor(s.total, s.share, goal) === 'low').length,
      known: all.known,
      guessed: all.guessed,
      foods: all.foods,
    }
  })
}

export interface Source {
  name: string
  amount: number
  /** an estimate, not a listed number */
  guess?: boolean
  pill?: boolean
}

/** Which foods and pills gave the most of it, over these days. */
export function sourcesOf(key: Micro, entries: Entry[], foods: FoodMicros, taken: PillRow[] = [], limit = 5): Source[] {
  const by = new Map<string, Source>()
  for (const p of taken) if (p.micros[key]) by.set(`pill ${p.pillId}`, { name: p.name, pill: true, amount: (by.get(`pill ${p.pillId}`)?.amount ?? 0) + p.micros[key] })
  for (const e of entries) {
    const { listed, guess } = microsOf(e, foods)
    const v = e.pending ? undefined : (listed[key] ?? guess[key])
    if (!v) continue
    const id = e.foodId ?? e.name.toLowerCase()
    by.set(id, { name: e.name, amount: (by.get(id)?.amount ?? 0) + v, ...((listed[key] === undefined || by.get(id)?.guess) && { guess: true }) })
  }
  return [...by.values()].sort((a, b) => b.amount - a.amount).slice(0, limit).map((x) => ({ ...x, amount: tidyMicro(x.amount) }))
}

/** Different foods eaten: how many count, which use the AI's estimates for some or all of it, and which have nothing. Most often first. */
export function howKnown(entries: Entry[], foods: FoodMicros): { count: number; guessed: string[]; without: string[] } {
  const guessed = new Map<string, number>()
  const without = new Map<string, number>()
  const all = new Set<string>()
  for (const e of entries) {
    if (e.pending) continue
    const { listed, guess } = microsOf(e, foods)
    const has = Object.keys(listed).length + Object.keys(guess).length > 0
    if (e.calories < TINY_KCAL && !has) continue
    all.add(e.name)
    if (!has) without.set(e.name, (without.get(e.name) ?? 0) + 1)
    else if (Object.keys(guess).some((k) => listed[k as Micro] === undefined)) guessed.set(e.name, (guessed.get(e.name) ?? 0) + 1)
  }
  const names = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  return { count: all.size, guessed: names(guessed), without: names(without) }
}

export const showMicro = (key: Micro, v: number): string => `${v >= 100 ? Math.round(v).toLocaleString() : tidyMicro(v)} ${MICRO[key].unit}`

// ---------- Foods with a lot of it ----------

interface Helper {
  name: string
  portion: string
  grams: number
  /** per 100 g, from USDA's SR Legacy tables */
  per: Micros & { kcal: number }
}
const HELPERS: Helper[] = [
  { name: 'Pumpkin seeds', portion: '1 oz', grams: 28, per: { kcal: 559, magnesium: 592, potassium: 809, calcium: 46, iron: 8.82, zinc: 7.81, folate: 58, vitaminA: 1, vitaminC: 1.9, vitaminE: 2.18, vitaminK: 7.3 } },
  { name: 'Sunflower seeds', portion: '1 oz', grams: 28, per: { kcal: 584, magnesium: 325, potassium: 645, calcium: 78, iron: 5.25, zinc: 5, folate: 227, vitaminA: 3, vitaminC: 1.4, vitaminE: 35.17 } },
  { name: 'Almonds', portion: '1 oz', grams: 28, per: { kcal: 579, magnesium: 270, potassium: 733, calcium: 269, iron: 3.71, zinc: 3.12, folate: 44, vitaminE: 25.63 } },
  { name: 'Black beans, cooked', portion: '½ cup', grams: 86, per: { kcal: 132, magnesium: 70, potassium: 355, calcium: 27, iron: 2.1, zinc: 1.12, folate: 149, vitaminE: 0.87, vitaminK: 3.3 } },
  { name: 'Chickpeas, cooked', portion: '½ cup', grams: 82, per: { kcal: 164, magnesium: 48, potassium: 291, calcium: 49, iron: 2.89, zinc: 1.53, folate: 172, vitaminA: 1, vitaminC: 1.3, vitaminE: 0.35, vitaminK: 4 } },
  { name: 'Lentils, cooked', portion: '½ cup', grams: 99, per: { kcal: 116, magnesium: 36, potassium: 369, calcium: 19, iron: 3.33, zinc: 1.27, folate: 181, vitaminC: 1.5, vitaminE: 0.11, vitaminK: 1.7 } },
  { name: 'Spinach, cooked', portion: '½ cup', grams: 90, per: { kcal: 23, magnesium: 87, potassium: 466, calcium: 136, iron: 3.57, zinc: 0.76, folate: 146, vitaminA: 524, vitaminC: 9.8, vitaminE: 2.08, vitaminK: 493.6 } },
  { name: 'Kale, cooked', portion: '½ cup', grams: 59, per: { kcal: 36, magnesium: 25, potassium: 144, calcium: 150, iron: 0.84, zinc: 0.27, folate: 65, vitaminA: 146, vitaminC: 17.8, vitaminE: 1.61, vitaminK: 418.5 } },
  { name: 'Broccoli, cooked', portion: '½ cup', grams: 78, per: { kcal: 35, magnesium: 21, potassium: 293, calcium: 40, iron: 0.67, zinc: 0.45, folate: 108, vitaminA: 77, vitaminC: 64.9, vitaminE: 1.45, vitaminK: 141.1 } },
  { name: 'Asparagus, cooked', portion: '½ cup', grams: 90, per: { kcal: 22, magnesium: 14, potassium: 224, calcium: 23, iron: 0.91, zinc: 0.6, folate: 149, vitaminA: 50, vitaminC: 7.7, vitaminE: 1.5, vitaminK: 50.6 } },
  { name: 'Baked potato with skin', portion: '1 medium', grams: 173, per: { kcal: 93, magnesium: 28, potassium: 535, calcium: 15, iron: 1.08, zinc: 0.36, folate: 28, vitaminA: 1, vitaminC: 9.6, vitaminE: 0.04, vitaminK: 2 } },
  { name: 'Baked sweet potato', portion: '1 medium', grams: 114, per: { kcal: 90, magnesium: 27, potassium: 475, calcium: 38, iron: 0.69, zinc: 0.32, folate: 6, vitaminA: 961, vitaminC: 19.6, vitaminE: 0.71, vitaminK: 2.3 } },
  { name: 'Carrot', portion: '1 medium', grams: 61, per: { kcal: 41, magnesium: 12, potassium: 320, calcium: 33, iron: 0.3, zinc: 0.24, folate: 19, vitaminA: 835, vitaminC: 5.9, vitaminE: 0.66, vitaminK: 13.2 } },
  { name: 'Red pepper', portion: '1 medium', grams: 119, per: { kcal: 26, magnesium: 12, potassium: 211, calcium: 7, iron: 0.43, zinc: 0.25, folate: 46, vitaminA: 157, vitaminC: 127.7, vitaminE: 1.58, vitaminK: 4.9 } },
  { name: 'Avocado', portion: '½', grams: 100, per: { kcal: 160, magnesium: 29, potassium: 485, calcium: 12, iron: 0.55, zinc: 0.64, folate: 81, vitaminA: 7, vitaminC: 10, vitaminE: 2.07, vitaminK: 21 } },
  { name: 'Banana', portion: '1 medium', grams: 118, per: { kcal: 89, magnesium: 27, potassium: 358, calcium: 5, iron: 0.26, zinc: 0.15, folate: 20, vitaminA: 3, vitaminC: 8.7, vitaminE: 0.1, vitaminK: 0.5 } },
  { name: 'Orange', portion: '1 medium', grams: 131, per: { kcal: 47, magnesium: 10, potassium: 181, calcium: 40, iron: 0.1, zinc: 0.07, folate: 30, vitaminA: 11, vitaminC: 53.2, vitaminE: 0.18 } },
  { name: 'Strawberries', portion: '1 cup', grams: 152, per: { kcal: 32, magnesium: 13, potassium: 153, calcium: 16, iron: 0.41, zinc: 0.14, folate: 24, vitaminA: 1, vitaminC: 58.8, vitaminE: 0.29, vitaminK: 2.2 } },
  { name: 'Plain yogurt, low fat', portion: '1 cup', grams: 245, per: { kcal: 63, magnesium: 17, potassium: 234, calcium: 183, iron: 0.08, zinc: 0.89, folate: 11, vitaminA: 14, vitaminB12: 0.56, vitaminC: 0.8, vitaminE: 0.03, vitaminK: 0.2 } },
  { name: 'Milk, 2%', portion: '1 cup', grams: 244, per: { kcal: 50, magnesium: 11, potassium: 140, calcium: 120, iron: 0.02, zinc: 0.48, folate: 5, vitaminA: 55, vitaminB12: 0.53, vitaminC: 0.2, vitaminD: 1.2, vitaminE: 0.03, vitaminK: 0.2 } },
  { name: 'Eggs', portion: '2 large', grams: 100, per: { kcal: 155, magnesium: 10, potassium: 126, calcium: 50, iron: 1.19, zinc: 1.05, folate: 44, vitaminA: 149, vitaminB12: 1.11, vitaminD: 2.2, vitaminE: 1.03, vitaminK: 0.3 } },
  { name: 'Salmon, cooked', portion: '3 oz', grams: 85, per: { kcal: 206, magnesium: 30, potassium: 384, calcium: 15, iron: 0.34, zinc: 0.43, folate: 34, vitaminA: 69, vitaminB12: 2.8, vitaminC: 3.7, vitaminD: 13.1, vitaminE: 1.14, vitaminK: 0.1 } },
  { name: 'Sardines, canned', portion: '1 can, drained', grams: 92, per: { kcal: 208, magnesium: 39, potassium: 397, calcium: 382, iron: 2.92, zinc: 1.31, folate: 10, vitaminA: 32, vitaminB12: 8.94, vitaminD: 4.8, vitaminE: 2.04, vitaminK: 2.6 } },
  { name: 'Ground beef, 85% lean, cooked', portion: '3 oz', grams: 85, per: { kcal: 250, magnesium: 21, potassium: 318, calcium: 18, iron: 2.6, zinc: 6.31, folate: 9, vitaminA: 3, vitaminB12: 2.64, vitaminE: 0.12, vitaminK: 1.2 } },
]

/** Everyday foods with a lot of one, most first. */
export function helpersFor(key: Micro, limit = 4): { name: string; portion: string; kcal: number; amount: number }[] {
  return HELPERS.map((h) => ({ name: h.name, portion: h.portion, kcal: Math.round((h.per.kcal * h.grams) / 100), amount: tidyMicro(((h.per[key] ?? 0) * h.grams) / 100) }))
    .filter((h) => h.amount >= LABEL_GOALS[key] * 0.08)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit)
}

// ---------- Numbers for foods saved before this ----------

const asked = new Set<string>()
let filling: Promise<void> | undefined
const LOOKUPS = 20
/** Foods in one question to the AI, and questions in one go. */
const BATCH = 15
const BATCHES = 5

/** Names that say nothing about what the food was. */
const nameless = (name: string): boolean => /^quick add\b/i.test(name) || !/[a-z\u0080-\uffff]{3}/i.test(name)
const complete = (m: Micros | undefined): boolean => !!m && MICROS.every((k) => m[k] !== undefined)

/** Foods with a USDA or barcode number from before the app kept these get the listed ones, once. */
async function lookUp(foods: Food[]): Promise<void> {
  const todo = foods.filter((f) => !f.per100g.micros && !asked.has(f.id!) && ((f.source === 'usda' && !!f.fdcId) || (f.source === 'off' && !!f.barcode)))
  for (const f of todo.slice(0, LOOKUPS)) {
    const micros = f.source === 'usda' ? (await workerFetch<{ micros?: Micros }>(`/usda/portions?id=${f.fdcId}`)).micros : await offMicros(f.barcode!)
    asked.add(f.id!)
    // Nothing came back: no answer. Asked again another time.
    if (!micros) continue
    const now = await db.foods.get(f.id!)
    if (now && !now.per100g.micros && now.per100g.calories === f.per100g.calories) await db.foods.update(f.id!, { per100g: { ...now.per100g, micros } })
  }
}

interface Ask {
  key: string
  name: string
  brand?: string
  per: { calories: number; protein: number; carbs: number; fat: number }
  ingredients?: string[]
  save: (g: MicrosGuess) => Promise<unknown>
}

/** What still needs an estimate: foods that don't list everything, and entries with no food behind them. Only names and numbers per 100 g are sent, never the diary. */
async function toEstimate(entries: Entry[], foods: Food[], recipes: Recipe[]): Promise<Ask[]> {
  const out: Ask[] = []
  for (const f of foods) {
    if (complete(f.per100g.micros) || guessFor(f.microsGuess, f.per100g.calories) || nameless(f.name)) continue
    const recipe = recipes.find((r) => r.foodId === f.id)
    // A recipe made only of known foods is added up from them.
    if (recipe && recipe.ingredients.length && recipe.ingredients.every((i) => i.foodId)) continue
    out.push({ key: `f:${f.id}:${Math.round(f.per100g.calories)}`, name: f.name, brand: f.brand, per: f.per100g, ingredients: recipe?.ingredients.map((i) => i.text || `${Math.round(i.grams)} g ${i.name}`), save: (g) => db.foods.update(f.id!, { microsGuess: g }) })
  }
  const loose = new Map<string, Entry[]>()
  const here = new Set(foods.map((f) => f.id))
  for (const e of entries) {
    if (e.pending || (e.foodId && here.has(e.foodId)) || !(e.grams > 0) || complete(e.micros) || nameless(e.name)) continue
    const kcal = (e.calories * 100) / e.grams
    if (guessFor(e.microsGuess, kcal)) continue
    const key = `e:${e.name.toLowerCase()}:${Math.round(kcal / 10)}`
    loose.set(key, [...(loose.get(key) ?? []), e])
  }
  for (const [key, list] of loose) {
    const [e] = list
    out.push({ key, name: e.name, per: scale({ calories: e.calories, protein: e.protein, carbs: e.carbs, fat: e.fat }, 10_000 / e.grams), save: (g) => Promise.all(list.map((x) => db.entries.update(x.id!, { microsGuess: g }))) })
  }
  return out.filter((a) => !asked.has(a.key))
}

/**
 * Get numbers for what was eaten lately, quietly: listed ones first, then the AI's estimate for the rest. Each food is
 * asked about once and saved with the food, so the family shares it. Logged calories and macros are never touched.
 */
export function fillMicros(entries: Entry[]): Promise<void> {
  if (filling) return filling
  const run = async (): Promise<void> => {
    const ids = new Set(entries.flatMap((e) => (e.foodId ? [e.foodId] : [])))
    const recipes = await db.recipes.filter((r) => !!r.foodId && ids.has(r.foodId)).toArray()
    for (const r of recipes) for (const i of r.ingredients) if (i.foodId) ids.add(i.foodId)
    const read = async () => (await db.foods.bulkGet([...ids])).filter((f): f is Food => !!f)
    await lookUp(await read()).catch(() => undefined)
    const todo = await toEstimate(entries, await read(), recipes)
    for (let i = 0; i < Math.min(todo.length, BATCH * BATCHES); i += BATCH) {
      const batch = todo.slice(i, i + BATCH)
      const { foods } = await workerFetch<{ foods?: (Micros | null)[] }>('/ai/estimate-micros', { foods: batch.map(({ name, brand, per, ingredients }) => ({ name, brand, calories: per.calories, protein: per.protein, carbs: per.carbs, fat: per.fat, ingredients })) })
      if (!Array.isArray(foods)) return
      for (const [k, a] of batch.entries()) {
        asked.add(a.key)
        const micros = foods[k]
        if (micros) await a.save({ kcal: Math.round(a.per.calories), micros })
      }
    }
  }
  // Offline, or the server is busy: the screen shows what is known, and it tries again later.
  filling = run()
    .catch(() => undefined)
    .finally(() => (filling = undefined))
  return filling
}

/** While the app is open: soon after it opens, and a moment after food is logged. */
export function keepMicrosFilled(): () => void {
  let timer = 0
  const soon = (ms: number) => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void recentEntries(30).then(fillMicros).catch(() => undefined), ms)
  }
  soon(6000)
  const stop = onNewEntry(() => soon(5000))
  return () => {
    window.clearTimeout(timer)
    stop()
  }
}

/** The food logged in the days before and including today. */
export const recentEntries = (days: number, today = todayStr()): Promise<Entry[]> => db.entries.where('date').between(shiftDate(today, -days), today, true, true).toArray()

/** What a food gives for an amount, for showing beside it; estimates are marked. */
export const microsFor = (food: Food, grams: number): { key: Micro; amount: number; guess: boolean }[] => {
  const listed = scaleMicros(food.per100g.micros ?? {}, grams / 100)
  const guess = scaleMicros(guessFor(food.microsGuess, food.per100g.calories) ?? {}, grams / 100)
  return MICROS.flatMap((key) => {
    const amount = listed[key] ?? guess[key]
    return amount ? [{ key, amount, guess: listed[key] === undefined }] : []
  })
}

// ---------- Opening the screen from anywhere ----------

const listeners = new Set<() => void>()
export const openNutrients = (): void => listeners.forEach((run) => run())
export function onOpenNutrients(run: () => void): () => void {
  listeners.add(run)
  return () => void listeners.delete(run)
}

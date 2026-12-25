import { db, type Entry, type Food, type Macros, type Meal, type Recipe, type RecipeIngredient } from './db.ts'
import { WorkerError, workerFetch, type ParsedItem } from './ai.ts'
import { matchFood, saveFood } from './foods.ts'
import { per100gOf, round1, scale, sumMacros } from './nutrition.ts'
import { foodsById, markUsed } from './myFoods.ts'

export interface ImportedRecipe {
  name: string
  servings: number
  ingredients: (ParsedItem & { text: string })[]
  sourceUrl: string
  via: 'json-ld' | 'ai' | 'text' | 'mock'
}

export const importRecipe = async (url: string): Promise<ImportedRecipe> =>
  (await workerFetch<{ recipe: ImportedRecipe }>('/recipe/import', { url })).recipe

export const MAX_RECIPE_TEXT = 12_000

/** Read a recipe pasted as text. A worker from before this feature asks for a url, so say that plainly. */
export async function importRecipeText(text: string): Promise<ImportedRecipe> {
  try {
    return (await workerFetch<{ recipe: ImportedRecipe }>('/recipe/import', { text })).recipe
  } catch (e) {
    if (e instanceof WorkerError && e.message === 'url must be a string') throw new WorkerError('Your AI worker needs updating to read pasted recipes.', e.status)
    throw e
  }
}

export interface DraftIngredient extends RecipeIngredient, Macros {
  /** true when macros come from the food database instead of the AI estimate */
  matched: boolean
}

export interface RecipeDraft {
  name: string
  servings: number
  sourceUrl: string
  ingredients: DraftIngredient[]
}

/** Match each ingredient to the food database; fall back to the AI's own macros. */
export async function buildDraft(data: ImportedRecipe): Promise<RecipeDraft> {
  if (!data?.name?.trim() || !data.ingredients?.length) throw new Error("Couldn't find a recipe with ingredients there")
  const ingredients = await Promise.all(
    data.ingredients.map(async (i): Promise<DraftIngredient> => {
      const food = await matchFood(i.name, i).catch(() => undefined)
      const base = { text: i.text, name: i.name, grams: i.grams }
      if (food) return { ...base, foodId: food.id, ...scale(food.per100g, i.grams), matched: true }
      return { ...base, calories: i.calories, protein: i.protein, carbs: i.carbs, fat: i.fat, matched: false }
    }),
  )
  return { name: data.name, servings: data.servings, sourceUrl: data.sourceUrl, ingredients }
}

function draftTotals(draft: RecipeDraft): { total: Macros; totalGrams: number } {
  return { total: sumMacros(draft.ingredients), totalGrams: draft.ingredients.reduce((s, i) => s + i.grams, 0) }
}

export function perServing(draft: RecipeDraft, servings = draft.servings): Macros {
  const { total } = draftTotals(draft)
  const n = Math.max(1, servings)
  return {
    calories: Math.round(total.calories / n),
    protein: round1(total.protein / n),
    carbs: round1(total.carbs / n),
    fat: round1(total.fat / n),
  }
}

/** Save the recipe and a matching food (one serving = default portion) so it is searchable and one-tap loggable. */
export async function saveRecipe(draft: RecipeDraft): Promise<Food> {
  const servings = Math.max(1, draft.servings)
  const { total, totalGrams } = draftTotals(draft)
  const servingGrams = Math.max(1, Math.round(totalGrams / servings))

  // Saving over a recipe updates it in place, so everyone's usuals for it carry on.
  const previous = await db.recipes.where('name').equals(draft.name).first()

  const p = per100gOf(total, totalGrams)
  const food = await saveFood({
    id: previous?.foodId,
    name: draft.name,
    per100g: { calories: round1(p.calories), protein: round1(p.protein), carbs: round1(p.carbs), fat: round1(p.fat) },
    defaultServingGrams: servingGrams,
    source: 'recipe',
  })
  await db.recipes.put({
    id: previous?.id,
    name: draft.name,
    servings,
    ingredients: draft.ingredients.map(({ text, name, grams, foodId }) => ({ text, name, grams, foodId })),
    perServing: perServing(draft, servings),
    servingGrams,
    sourceUrl: draft.sourceUrl,
    foodId: food.id,
  })
  return food
}

export async function recipeNameTaken(name: string): Promise<boolean> {
  return (await db.recipes.where('name').equals(name).count()) > 0
}

/** After a recipe's food is edited, keep the recipe's own copy of its name and numbers the same. */
export async function syncRecipeFood(food: Food): Promise<void> {
  if (food.source !== 'recipe' || !food.id) return
  await db.recipes
    .filter((r) => r.foodId === food.id)
    .modify({ name: food.name, servingGrams: food.defaultServingGrams, perServing: scale(food.per100g, food.defaultServingGrams) })
}

const WORD_QTY: Record<string, number> = { a: 1, an: 1, one: 1, half: 0.5, two: 2, three: 3, four: 4 }

/** "1 serving of chili" -> { servings: 1, term: "chili" }; null when the text has no serving phrase. */
export function parseServingQuery(text: string): { servings: number; term: string } | null {
  const m = text.trim().match(/^(\d+(?:\.\d+)?|\d+\/\d+|[a-z]+)?\s*(?:servings?|portions?)\s+(?:of\s+)?(.+)$/i)
  if (!m) return null
  const raw = (m[1] ?? '1').toLowerCase()
  let servings = Number(raw)
  if (raw.includes('/')) {
    const [a, b] = raw.split('/').map(Number)
    servings = a / b
  } else if (Number.isNaN(servings)) servings = WORD_QTY[raw] ?? NaN
  if (!(servings > 0)) return null
  return { servings, term: m[2].trim() }
}

/** The saved recipe food whose name contains every word of the term. */
export async function findRecipeFood(term: string): Promise<Food | undefined> {
  const words = term.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return undefined
  const hits = (await db.foods.where('source').equals('recipe').toArray())
    .filter((f) => words.every((w) => f.name.toLowerCase().includes(w)))
    .sort((a, b) => a.name.length - b.name.length)
  return hits[0]
}

/** The recipe behind a recipe food. */
export const recipeForFood = (foodId: string): Promise<Recipe | undefined> => db.recipes.filter((r) => r.foodId === foodId).first()

/** One ingredient while a recipe is being edited, with its numbers worked out from its food. */
export interface IngredientLine extends Macros {
  key: string
  foodId?: string
  name: string
  grams: number
  per100g: { calories: number; protein: number; carbs: number; fat: number }
}

let lineCount = 0

/** A recipe's ingredients with numbers from their foods. One with no food counts as nothing until a food is picked. */
export async function ingredientLines(recipe: Recipe): Promise<IngredientLine[]> {
  const foods = await foodsById(recipe.ingredients.flatMap((i) => (i.foodId ? [i.foodId] : [])))
  return recipe.ingredients.map((i) => {
    const food = foods.find((f) => f?.id === i.foodId)
    const per100g = food?.per100g ?? (i.macros && i.grams > 0 ? per100gOf(i.macros, i.grams) : { calories: 0, protein: 0, carbs: 0, fat: 0 })
    return { key: `ing${lineCount++}`, foodId: food ? i.foodId : undefined, name: i.name, grams: i.grams, per100g, ...scale(per100g, i.grams) }
  })
}

/** Weights and numbers for a recipe as it stands. The cooked weight decides how heavy a serving is; leave it out to use the ingredients' weight. */
export function recipeNumbers(lines: (Macros & { grams: number })[], servings: number, cookedGrams?: number) {
  const total = sumMacros(lines)
  const rawGrams = round1(lines.reduce((s, l) => s + l.grams, 0))
  const dishGrams = cookedGrams && cookedGrams > 0 ? cookedGrams : rawGrams
  const n = Math.max(1, servings)
  const perServing: Macros = { calories: Math.round(total.calories / n), protein: round1(total.protein / n), carbs: round1(total.carbs / n), fat: round1(total.fat / n) }
  return { total, rawGrams, dishGrams, servingGrams: Math.max(1, Math.round(dishGrams / n)), perServing }
}

/** Every ingredient has a food and an amount, so a draft can be marked finished. */
export const allFilledIn = (lines: (Macros & { foodId?: string; grams: number })[]): boolean =>
  lines.length > 0 && lines.every((l) => l.grams > 0 && (!!l.foodId || l.calories + l.protein + l.carbs + l.fat > 0))

export async function recipeNameTakenByOther(name: string, id?: string): Promise<boolean> {
  return (await db.recipes.where('name').equals(name).filter((r) => r.id !== id).count()) > 0
}

/**
 * Save changes to a family recipe and its food. Who changed it is recorded with the change.
 * Logged entries keep their own numbers, so nothing already logged changes.
 */
export async function updateRecipe(recipe: Recipe, change: { name: string; servings: number; cookedGrams?: number; lines: IngredientLine[]; finished?: boolean }): Promise<void> {
  const servings = Math.max(1, Math.floor(change.servings))
  const cooked = change.cookedGrams && change.cookedGrams > 0 ? change.cookedGrams : undefined
  const n = recipeNumbers(change.lines, servings, cooked)
  const p = n.dishGrams > 0 ? per100gOf(n.total, n.dishGrams) : { calories: 0, protein: 0, carbs: 0, fat: 0 }
  const draft = !!recipe.draft && !change.finished
  if (recipe.foodId) {
    const food = await db.foods.get(recipe.foodId)
    if (food)
      await db.foods.put({
        ...food,
        name: change.name,
        per100g: { ...food.per100g, calories: round1(p.calories), protein: round1(p.protein), carbs: round1(p.carbs), fat: round1(p.fat) },
        defaultServingGrams: n.servingGrams,
        draft: draft || undefined,
      })
  }
  const { draft: _d, cookedGrams: _c, ...rest } = recipe
  await db.recipes.put({
    ...rest,
    name: change.name,
    servings,
    ingredients: change.lines.map(({ name, grams, foodId, calories, protein, carbs, fat }) => ({
      text: `${grams} g ${name}`,
      name,
      grams,
      ...(foodId ? { foodId } : calories + protein + carbs + fat > 0 && { macros: { calories, protein, carbs, fat } }),
    })),
    perServing: n.perServing,
    servingGrams: n.servingGrams,
    totalGrams: n.rawGrams,
    ...(cooked && { cookedGrams: cooked }),
    ...(draft && { draft: true }),
  })
}

/**
 * Log a recipe changed for this time only, as one entry. The saved recipe stays as it is.
 * `servings` is how much of the changed recipe was eaten.
 */
export async function logRecipeOnce(recipe: Recipe, food: Food, lines: IngredientLine[], servings: number, when: { date: string; time: string; meal: Meal }): Promise<string> {
  const n = recipeNumbers(lines, recipe.servings, recipe.cookedGrams && recipe.totalGrams ? (recipe.cookedGrams * recipeNumbers(lines, 1).rawGrams) / recipe.totalGrams : undefined)
  const f = servings / Math.max(1, recipe.servings)
  const grams = Math.round(n.dishGrams * f)
  const macros: Macros = { calories: Math.round(n.total.calories * f), protein: round1(n.total.protein * f), carbs: round1(n.total.carbs * f), fat: round1(n.total.fat * f) }
  if (food.id) await markUsed(food.id)
  const entry: Entry = { date: when.date, meal: when.meal, time: when.time, foodId: food.id, name: `${recipe.name} (changed)`, grams, ...macros, createdAt: Date.now() }
  return db.entries.add(entry) as Promise<string>
}

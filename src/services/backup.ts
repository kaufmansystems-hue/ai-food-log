import { db, getSettings, privateDb, saveDevice, DEFAULT_SETTINGS, type Entry, type CoachRow, type FastingRow, type Food, type PillRow, type TypedWeight, type ProfileSettings, type Recipe, type SavedMeal } from './db.ts'
import { saveTextFile } from './files.ts'
import { saveFood } from './foods.ts'
import { allFoods, saveHabit } from './myFoods.ts'


/** My diary, saved meals and targets, plus the family's foods and recipes. The app password is left out, so a backup file is safe to keep anywhere. */
export interface Backup {
  app: 'ai-food-log'
  version: 1
  exportedAt: number
  foods: Food[]
  entries: Entry[]
  recipes: Recipe[]
  meals: SavedMeal[]
  settings: Partial<ProfileSettings>
  /** my fasts, check-ins and week plans; files from before fasting have none */
  fasting?: FastingRow[]
  /** weights I typed in myself (never Health Connect weight); files from before the coach have none */
  weights?: TypedWeight[]
  /** the coach's past check-ins and week plans */
  coach?: CoachRow[]
  /** my vitamin pills and the days I took them */
  pills?: PillRow[]
}

export interface BackupCounts {
  foods: number
  entries: number
  recipes: number
  meals: number
}

const counts = (b: BackupCounts): BackupCounts => ({ foods: b.foods, entries: b.entries, recipes: b.recipes, meals: b.meals })

export const countsOf = (b: Backup): BackupCounts => counts({ foods: b.foods.length, entries: b.entries.length, recipes: b.recipes.length, meals: b.meals.length })

export async function countsHere(): Promise<BackupCounts> {
  const [foods, entries, recipes, meals] = await Promise.all([db.foods.count(), db.entries.count(), db.recipes.count(), db.meals.count()])
  return { foods, entries, recipes, meals }
}

export const describeCounts = (c: BackupCounts): string => {
  const part = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  return `${part(c.entries, 'logged entry').replace('entrys', 'entries')}, ${part(c.foods, 'food')}, ${part(c.meals, 'meal')} and ${part(c.recipes, 'recipe')}`
}

/** What Replace would take away: only my own diary and saved meals. */
export const describeMine = (c: BackupCounts): string => {
  const entries = `${c.entries} logged ${c.entries === 1 ? 'entry' : 'entries'}`
  return `${entries} and ${c.meals} saved ${c.meals === 1 ? 'meal' : 'meals'}`
}

export async function buildBackup(): Promise<Backup> {
  const [foods, entries, recipes, meals, stored, fasting, weights, coach, pills] = await Promise.all([allFoods(), db.entries.toArray(), db.recipes.toArray(), db.meals.toArray(), db.settings.get('main'), db.fasting.toArray(), db.weights.toArray(), db.coach.toArray(), db.pills.toArray()])
  const settings = stored ?? { id: 'main', calories: DEFAULT_SETTINGS.calories, protein: DEFAULT_SETTINGS.protein, carbs: DEFAULT_SETTINGS.carbs, fat: DEFAULT_SETTINGS.fat }
  return { app: 'ai-food-log', version: 1, exportedAt: Date.now(), foods, entries: entries.filter((e) => !e.pending), recipes, meals, settings, fasting, weights, coach, pills }
}

/** Save a backup file and remember when. False if I backed out; throws if the file could not be saved. */
export async function backUpNow(): Promise<boolean> {
  const backup = await buildBackup()
  const day = new Date(backup.exportedAt).toISOString().slice(0, 10)
  const saved = await saveTextFile(`food-log-backup-${day}.json`, JSON.stringify(backup), 'application/json')
  if (saved) await saveDevice({ lastBackupAt: backup.exportedAt })
  return saved
}

const isText = (v: unknown): v is string => typeof v === 'string'
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const macrosOk = (m?: Partial<Record<'calories' | 'protein' | 'carbs' | 'fat', unknown>>): boolean => !!m && isNumber(m.calories) && isNumber(m.protein) && isNumber(m.carbs) && isNumber(m.fat)

const BAD_FILE = "That doesn't look like a Food Log backup. Nothing was changed."

/** Read a backup file. Throws a plain message, and changes nothing, if the file isn't a good backup. */
export function parseBackup(text: string): Backup {
  let b: Partial<Backup>
  try {
    b = JSON.parse(text) as Partial<Backup>
  } catch {
    throw new Error(BAD_FILE)
  }
  if (b?.app !== 'ai-food-log' || !isNumber(b.exportedAt)) throw new Error(BAD_FILE)
  if (b.version !== 1) throw new Error('This backup came from a newer version of the app. Update the app, then try again. Nothing was changed.')
  const { foods, entries, recipes, meals } = b
  if (!Array.isArray(foods) || !Array.isArray(entries) || !Array.isArray(recipes) || !Array.isArray(meals)) throw new Error(BAD_FILE)
  const good =
    foods.every((f) => isText(f?.name) && macrosOk(f.per100g) && isNumber(f.defaultServingGrams)) &&
    entries.every((e) => isText(e?.date) && isText(e.name) && isNumber(e.grams) && isNumber(e.createdAt) && macrosOk(e)) &&
    recipes.every((r) => isText(r?.name) && Array.isArray(r.ingredients)) &&
    meals.every((m) => isText(m?.name) && Array.isArray(m.items))
  const { fasting, weights, coach, pills } = b
  const rows = (list: unknown, ok: (r: Record<string, unknown>) => boolean) => list === undefined || (Array.isArray(list) && list.every((r) => isText(r?.id) && ok(r)))
  if (!good || !rows(fasting, (r) => isText(r.kind)) || !rows(weights, (r) => isNumber(r.kg) && isNumber(r.at) && isText(r.date)) || !rows(coach, (r) => isText(r.kind) && isText(r.date)) || !rows(pills, (r) => isText(r.kind) && isText(r.name) && !!r.micros && typeof r.micros === 'object'))
    throw new Error('Part of this backup is damaged. Nothing was changed.')
  return { app: 'ai-food-log', version: 1, exportedAt: b.exportedAt, foods, entries, recipes, meals, settings: b.settings ?? {}, ...(fasting && { fasting }), ...(weights && { weights }), ...(coach && { coach }), ...(pills && { pills }) }
}

const foodKey = (f: Food): string => `${f.name}|${f.brand ?? ''}|${f.barcode ?? ''}`.toLowerCase()
const entryKey = (e: Entry): string => `${e.date}|${e.createdAt}|${e.name}|${e.grams}`

/** Files from before records had long ids used plain numbers, which mean nothing here. */
const oldId = (id: unknown): boolean => typeof id !== 'string'
const withoutOldId = <T extends { id?: unknown }>(record: T): T => {
  if (!oldId(record.id)) return record
  const { id: _id, ...rest } = record
  return rest as T
}

/** Bring foods and recipes into the family library, keeping what is there. Gives how the file's food ids map to the library's. */
async function addToLibrary(b: Backup, added: BackupCounts): Promise<{ mapped: (id?: unknown) => string | undefined; file: Map<string, Food> }> {
  const known = new Map((await db.foods.toArray()).map((f) => [foodKey(f), f.id!]))
  /** The same food has a different id in the file and on this device. */
  const newId = new Map<unknown, string>()
  const file = new Map<string, Food>()
  for (const food of b.foods) {
    let here = known.get(foodKey(food))
    if (here === undefined) {
      here = (await saveFood(withoutOldId(food))).id!
      known.set(foodKey(food), here)
      added.foods++
    }
    if (food.id !== undefined) newId.set(food.id, here)
    file.set(here, food)
  }
  const mapped = (id?: unknown): string | undefined => (id === undefined ? undefined : newId.get(id))

  const recipeNames = new Set((await db.recipes.toArray()).map((r) => r.name.toLowerCase()))
  for (const recipe of b.recipes) {
    if (recipeNames.has(recipe.name.toLowerCase())) continue
    recipeNames.add(recipe.name.toLowerCase())
    await db.recipes.add({ ...withoutOldId(recipe), foodId: mapped(recipe.foodId), ingredients: recipe.ingredients.map((i) => ({ ...i, foodId: mapped(i.foodId) })) })
    added.recipes++
  }
  return { mapped, file }
}

/**
 * Swap my diary, saved meals and targets for the backup, all at once: if that fails, none of them change.
 * Shared foods and recipes are only ever added to, because they belong to the whole family.
 */
export async function replaceWithBackup(b: Backup): Promise<void> {
  const { mapped, file } = await addToLibrary(b, { foods: 0, entries: 0, recipes: 0, meals: 0 })
  const mine = privateDb()
  await mine.transaction('rw', [mine.entries, mine.meals, mine.habits, mine.settings, mine.fasting, mine.weights, mine.coach, mine.pills], async () => {
    await Promise.all([mine.entries.clear(), mine.meals.clear(), mine.habits.clear()])
    if (b.fasting) {
      await mine.fasting.clear()
      await mine.fasting.bulkPut(b.fasting)
    }
    if (b.weights) {
      await mine.weights.clear()
      await mine.weights.bulkPut(b.weights)
    }
    if (b.coach) {
      await mine.coach.clear()
      await mine.coach.bulkPut(b.coach)
    }
    if (b.pills) {
      await mine.pills.clear()
      await mine.pills.bulkPut(b.pills)
    }
    await mine.entries.bulkPut(b.entries.map((e) => ({ ...withoutOldId(e), foodId: mapped(e.foodId) })))
    await mine.meals.bulkPut(b.meals.map((m) => ({ ...withoutOldId(m), items: m.items.map((i) => ({ ...i, foodId: mapped(i.foodId) })) })))
    for (const [id, food] of file) await saveHabit({ ...food, id })
    await mine.settings.put({ ...DEFAULT_SETTINGS, ...settingsOnly(b.settings), id: 'main' })
  })
  await getSettings()
}

/** A file from before may also hold this device's details, which must not come back as mine. */
function settingsOnly(s: Partial<ProfileSettings>): Partial<ProfileSettings> {
  const { appSecret: _a, workerUrl: _w, lastBackupAt: _l, backupSnoozedAt: _b, ...rest } = s as Record<string, unknown>
  return rest
}

/** Add what is new from the backup and keep everything already here, so merging the same file twice adds nothing. */
export async function mergeBackup(b: Backup): Promise<BackupCounts> {
  const added: BackupCounts = { foods: 0, entries: 0, recipes: 0, meals: 0 }
  const { mapped, file } = await addToLibrary(b, added)
  const mine = privateDb()
  await mine.transaction('rw', [mine.entries, mine.meals, mine.habits, mine.fasting, mine.weights, mine.coach, mine.pills], async () => {
    for (const [id, food] of file) if (!(await mine.habits.get(id))) await saveHabit({ ...food, id })
    for (const row of b.fasting ?? []) if (!(await mine.fasting.get(row.id!))) await mine.fasting.add(row)
    for (const row of b.weights ?? []) if (!(await mine.weights.get(row.id!))) await mine.weights.add(row)
    for (const row of b.coach ?? []) if (!(await mine.coach.get(row.id!))) await mine.coach.add(row)
    for (const row of b.pills ?? []) if (!(await mine.pills.get(row.id!))) await mine.pills.add(row)

    const logged = new Set((await mine.entries.toArray()).map(entryKey))
    for (const entry of b.entries) {
      if (logged.has(entryKey(entry))) continue
      logged.add(entryKey(entry))
      const { id: _id, ...rest } = entry
      await mine.entries.add({ ...rest, foodId: mapped(entry.foodId) })
      added.entries++
    }

    const mealNames = new Set((await mine.meals.toArray()).map((m) => m.name.toLowerCase()))
    for (const meal of b.meals) {
      if (mealNames.has(meal.name.toLowerCase())) continue
      mealNames.add(meal.name.toLowerCase())
      const { id: _id, ...rest } = meal
      await mine.meals.add({ ...rest, items: meal.items.map((i) => ({ ...i, foodId: mapped(i.foodId) })) })
      added.meals++
    }
  })
  return added
}


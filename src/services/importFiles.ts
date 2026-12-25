/**
 * Reading import files. Each file says what it is by its own contents, never by its name.
 * Nothing here saves anything: it only turns a file into plain lists, or says plainly why it can't.
 */
import type { Backup } from './backup.ts'
import { parseBackup } from './backup.ts'
import { MICROS, type Micro, type Micros, type Per100g } from './db.ts'
import { tidyMicro } from './nutrition.ts'

export type ImportKind = 'backup' | 'diary' | 'foodCsv' | 'customFoods' | 'recipes' | 'meals'

/** What each kind of file is, and where it goes, in plain words. The Import screen lists these. */
export const KINDS: { kind: ImportKind; title: string; file: string; does: string }[] = [
  { kind: 'backup', title: 'Fuel Log backup', file: 'from Back up', does: 'Restores your data. You choose whether to add it to what is here or replace it.' },
  { kind: 'diary', title: 'Cronometer diary', file: 'servings.csv', does: 'Adds your logged food history to your diary.' },
  { kind: 'foodCsv', title: 'Cronometer recipe or food', file: 'food.csv, one per file', does: 'Adds that recipe or food to the family food library.' },
  { kind: 'customFoods', title: 'Custom foods file', file: 'cronometer-custom-foods.json', does: 'Adds those foods to the family food library.' },
  { kind: 'recipes', title: 'Recipes file', file: 'cronometer-recipes.json', does: 'Adds those recipes, with their ingredients, to the family recipes.' },
  { kind: 'meals', title: 'Meals file', file: 'cronometer-meals.json', does: 'Adds those as your own private saved meals.' },
]

export const kindTitle = (kind: ImportKind): string => KINDS.find((k) => k.kind === kind)!.title

export interface CustomFood {
  name: string
  serving: string
  servingGrams: number
  calories: number
  protein: number | null
  /** carbs minus fiber; counted as the food's carbs */
  netCarbs: number | null
  fat: number | null
  approx?: string[]
  note?: string
}

export interface RecipeLine {
  name: string
  amount: string
  grams: number | null
  ml?: number
  source?: string
}

export interface CronoRecipe {
  name: string
  totalWeightGrams?: number
  incomplete?: boolean
  note?: string
  ingredients: RecipeLine[]
}

export interface MealLine {
  name: string
  amount: string
  grams: number
  source?: string
}

export interface CronoMeal {
  name: string
  items: MealLine[]
}

export interface DiaryRow {
  day: string
  group: string
  name: string
  amount: string
  time?: string
  /** only when the file has nutrition columns */
  numbers?: Per100g
}

export interface FoodCsv {
  name: string
  /** numbers for 100 g */
  per100g: Per100g
}

export type ImportFile =
  | { kind: 'backup'; backup: Backup }
  | { kind: 'diary'; rows: DiaryRow[]; hasNumbers: boolean }
  | { kind: 'foodCsv'; food: FoodCsv }
  | { kind: 'customFoods'; foods: CustomFood[] }
  | { kind: 'recipes'; recipes: CronoRecipe[] }
  | { kind: 'meals'; meals: CronoMeal[] }

/** A file that can't be imported, with a plain reason. Nothing is imported from it. */
export class NotImportable extends Error {}

const NOT_ONE = "isn't one of the files Import accepts, so nothing was imported from it."

/** Read a CSV file into rows, with quotes and "" inside quotes handled. */
export function readCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(cell)
      if (row.some((x) => x !== '')) rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  row.push(cell)
  if (row.some((x) => x !== '')) rows.push(row)
  return rows
}

const num = (v: string | undefined): number | undefined => {
  if (v === undefined || v.trim() === '') return undefined
  const n = Number(v.replace(/,/g, ''))
  return Number.isFinite(n) ? n : undefined
}

/** Cronometer names its nutrition columns like "Energy (kcal)" and "Protein (g)". */
function column(header: string[], ...names: string[]): number {
  const plain = header.map((h) => h.trim().toLowerCase())
  for (const n of names) {
    const i = plain.indexOf(n.toLowerCase())
    if (i >= 0) return i
  }
  return -1
}

/** Cronometer's columns for the vitamins and minerals the app keeps, and what turns them into our units. */
const MICRO_COLUMNS: Record<Micro, [name: string, times?: number]> = {
  magnesium: ['Magnesium (mg)'],
  potassium: ['Potassium (mg)'],
  calcium: ['Calcium (mg)'],
  iron: ['Iron (mg)'],
  zinc: ['Zinc (mg)'],
  folate: ['Folate (µg)'],
  vitaminA: ['Vitamin A (µg)'],
  vitaminB12: ['B12 (Cobalamin) (µg)'],
  vitaminC: ['Vitamin C (mg)'],
  // 40 IU is 1 mcg.
  vitaminD: ['Vitamin D (IU)', 1 / 40],
  vitaminE: ['Vitamin E (mg)'],
  vitaminK: ['Vitamin K (µg)'],
}

/** Only the ones the row has a number for. */
function rowMicros(header: string[], row: string[], times = 1): Micros | undefined {
  const out: Micros = {}
  for (const k of MICROS) {
    const [name, unit = 1] = MICRO_COLUMNS[k]
    const i = column(header, name)
    const v = i >= 0 ? num(row[i]) : undefined
    if (v !== undefined) out[k] = tidyMicro(v * unit * times)
  }
  return Object.keys(out).length ? out : undefined
}

function readDiary(rows: string[][], fileName: string): ImportFile {
  const [header, ...body] = rows
  const at = {
    day: column(header, 'Day', 'Date'),
    group: column(header, 'Group', 'Meal'),
    name: column(header, 'Food Name'),
    amount: column(header, 'Amount'),
    time: column(header, 'Time'),
    calories: column(header, 'Energy (kcal)', 'Calories'),
    protein: column(header, 'Protein (g)'),
    carbs: column(header, 'Carbs (g)', 'Carbohydrates (g)'),
    fat: column(header, 'Fat (g)'),
    fiber: column(header, 'Fiber (g)'),
    sugar: column(header, 'Sugars (g)'),
    sodium: column(header, 'Sodium (mg)'),
  }
  if (at.day < 0 || at.name < 0 || at.amount < 0) throw new NotImportable(`${fileName} ${NOT_ONE}`)
  const hasNumbers = at.calories >= 0 && at.protein >= 0 && at.carbs >= 0 && at.fat >= 0
  const out: DiaryRow[] = []
  for (const r of body) {
    const day = r[at.day]?.trim()
    const name = r[at.name]?.trim()
    if (!day || !name || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
    const row: DiaryRow = { day, group: r[at.group]?.trim() ?? '', name, amount: r[at.amount]?.trim() ?? '' }
    const time = at.time >= 0 ? r[at.time]?.trim() : ''
    if (time) row.time = time
    if (hasNumbers) {
      const get = (i: number) => (i >= 0 ? num(r[i]) : undefined)
      row.numbers = { calories: get(at.calories) ?? 0, protein: get(at.protein) ?? 0, carbs: get(at.carbs) ?? 0, fat: get(at.fat) ?? 0 }
      const fiber = get(at.fiber)
      const sugar = get(at.sugar)
      const sodium = get(at.sodium)
      if (fiber !== undefined) row.numbers.fiber = fiber
      if (sugar !== undefined) row.numbers.sugar = sugar
      if (sodium !== undefined) row.numbers.sodium = sodium
      const micros = rowMicros(header, r)
      if (micros) row.numbers.micros = micros
    }
    out.push(row)
  }
  if (!out.length) throw new NotImportable(`${fileName} has no diary rows in it, so nothing was imported from it.`)
  return { kind: 'diary', rows: out, hasNumbers }
}

function readFoodCsv(rows: string[][], fileName: string): ImportFile {
  const [header, ...body] = rows
  if (body.length !== 1) throw new NotImportable(`${fileName} should hold one recipe or food, but it has ${body.length}. Export one at a time. Nothing was imported from it.`)
  const r = body[0]
  const get = (...names: string[]) => num(r[column(header, ...names)])
  const name = r[column(header, 'Food Name')]?.trim()
  const amount = r[column(header, 'Amount')]?.trim().toLowerCase()
  if (!name) throw new NotImportable(`${fileName} has no food name, so nothing was imported from it.`)
  // Numbers are for the Amount shown. Only a weight can become numbers per 100 g.
  const grams = amount === 'g' ? 1 : amount?.match(/^([\d.]+)\s*g$/) ? Number(amount.match(/^([\d.]+)/)![1]) : undefined
  if (!grams) throw new NotImportable(`${fileName} gives numbers for "${amount}", not for a weight, so they can't be worked out per gram. Nothing was imported from it.`)
  const per = (v: number | undefined) => (v === undefined ? undefined : (v * 100) / grams)
  const calories = per(get('Energy (kcal)'))
  if (calories === undefined) throw new NotImportable(`${fileName} has no calories, so nothing was imported from it.`)
  const per100g: FoodCsv['per100g'] = { calories, protein: per(get('Protein (g)')) ?? 0, carbs: per(get('Carbs (g)')) ?? 0, fat: per(get('Fat (g)')) ?? 0 }
  const fiber = per(get('Fiber (g)'))
  const sugar = per(get('Sugars (g)'))
  const sodium = per(get('Sodium (mg)'))
  if (fiber !== undefined) per100g.fiber = fiber
  if (sugar !== undefined) per100g.sugar = sugar
  if (sodium !== undefined) per100g.sodium = sodium
  const micros = rowMicros(header, r, 100 / grams)
  if (micros) per100g.micros = micros
  return { kind: 'foodCsv', food: { name, per100g } }
}

const isList = (v: unknown): v is unknown[] => Array.isArray(v)
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const numOrNull = (v: unknown): boolean => v === null || v === undefined || isNum(v)

function readJson(data: unknown, fileName: string): ImportFile {
  if (isObj(data) && data.app === 'ai-food-log') return { kind: 'backup', backup: parseBackup(JSON.stringify(data)) }
  if (!isObj(data)) throw new NotImportable(`${fileName} ${NOT_ONE}`)
  const damaged = (what: string) => new NotImportable(`Part of ${fileName} is damaged (${what}), so nothing was imported from it.`)
  const { foods, recipes, meals } = data
  if (isList(foods) && !recipes && !meals) {
    foods.forEach((f, i) => {
      if (!isObj(f) || !isText(f.name) || !isNum(f.servingGrams) || f.servingGrams <= 0 || !isNum(f.calories) || !numOrNull(f.protein) || !numOrNull(f.netCarbs) || !numOrNull(f.fat)) throw damaged(`food ${i + 1}`)
    })
    return { kind: 'customFoods', foods: foods as CustomFood[] }
  }
  if (isList(recipes) && !foods && !meals) {
    recipes.forEach((r, i) => {
      if (!isObj(r) || !isText(r.name) || !isList(r.ingredients)) throw damaged(`recipe ${i + 1}`)
      r.ingredients.forEach((g) => {
        if (!isObj(g) || !isText(g.name) || !numOrNull(g.grams) || !numOrNull(g.ml)) throw damaged(`recipe ${i + 1}`)
      })
    })
    return { kind: 'recipes', recipes: recipes as CronoRecipe[] }
  }
  if (isList(meals) && !foods && !recipes) {
    meals.forEach((m, i) => {
      if (!isObj(m) || !isText(m.name) || !isList(m.items)) throw damaged(`meal ${i + 1}`)
      m.items.forEach((g) => {
        if (!isObj(g) || !isText(g.name) || !isNum(g.grams)) throw damaged(`meal ${i + 1}`)
      })
    })
    return { kind: 'meals', meals: meals as CronoMeal[] }
  }
  throw new NotImportable(`${fileName} ${NOT_ONE}`)
}

/** Work out what a file is from its contents, and read it. Throws NotImportable with a plain message otherwise. */
export function readImportFile(text: string, fileName = 'That file'): ImportFile {
  const start = text.replace(/^﻿/, '').trimStart()
  if (start.startsWith('{') || start.startsWith('[')) {
    let data: unknown
    try {
      data = JSON.parse(start)
    } catch {
      throw new NotImportable(`${fileName} ${NOT_ONE}`)
    }
    try {
      return readJson(data, fileName)
    } catch (e) {
      if (e instanceof NotImportable) throw e
      // A Fuel Log backup that can't be read says why in its own words.
      throw new NotImportable(e instanceof Error ? e.message : `${fileName} ${NOT_ONE}`)
    }
  }
  const rows = readCsv(start)
  const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? []
  if (header[0] === 'food id' && header[1] === 'food name' && header.includes('amount')) return readFoodCsv(rows, fileName)
  if ((header.includes('day') || header.includes('date')) && header.includes('food name') && header.includes('amount')) return readDiary(rows, fileName)
  throw new NotImportable(`${fileName} ${NOT_ONE}`)
}

/**
 * Importing from Cronometer. First a plan is made: every name is matched to a food and every amount turned into grams,
 * and nothing is saved. The Import screen shows the plan for checking; only then is it saved, in the app's own format,
 * with a mark on everything it added so the import can be undone and the same file never adds anything twice.
 */
import { db, getSettings, openProfileId, privateDb, saveDevice, shared, type Entry, type Food, type ImportRecord, type Meal, type Per100g, type Recipe, type SavedMeal } from './db.ts'
import { cacheFood, remoteSearch, saveFood } from './foods.ts'
import { genericScore, MATCH_THRESHOLD, nameScore } from './match.ts'
import { DEFAULT_MEAL_ENDS, DEFAULT_MEAL_STARTS, type MealStarts } from './mealTimes.ts'
import { allFoods, isMine, isOwn, shareFood } from './myFoods.ts'
import { extrasFor, isSuspect, per100gFromServing, per100gOf, round1, scale, sumMacros } from './nutrition.ts'
import type { CronoMeal, CronoRecipe, CustomFood, DiaryRow, FoodCsv, ImportFile, ImportKind } from './importFiles.ts'
import type { Backup } from './backup.ts'

const FROM = 'cronometer'
/** A name scoring this well against a food is the same food. Below it, down to MATCH_THRESHOLD, it's a guess to check. */
const SURE = 0.9
/** How many names are looked up online at once. */
const AT_ONCE = 4

/** Where a match came from, in the order they are tried. */
export type How = 'custom' | 'mine' | 'family' | 'barcode' | 'usda' | 'picked' | 'none'

export const HOW_WORDS: Record<How, string> = {
  custom: 'your Cronometer food',
  mine: 'your saved food',
  family: 'a family food',
  barcode: 'the barcode database',
  usda: 'USDA',
  picked: 'your choice',
  none: 'no food found',
}

/** One food name from the files, and the food it is linked to. Every row with that name follows it. */
export interface Link {
  id: string
  name: string
  food?: Food
  /** false when the match is only a guess, so it needs checking */
  sure: boolean
  how: How
}

export interface SpotCheck {
  name: string
  serving: string
  file: { calories: number; protein: number }
  saved: { calories: number; protein: number }
  ok: boolean
}

export interface PlannedFood {
  key: string
  food: Food
  /** set when this food is already here from an earlier import */
  already?: Food
  spot?: SpotCheck
}

export interface PlannedLine {
  name: string
  amount: string
  grams: number
  /** how the amount was read, when it wasn't a weight */
  gramsNote?: string
  link: string
}

export interface PlannedRecipe {
  key: string
  name: string
  draft: boolean
  note?: string
  /** set when a recipe of this name is already here */
  already?: boolean
  lines: PlannedLine[]
}

export interface PlannedMeal {
  key: string
  name: string
  meal: Meal
  already?: boolean
  items: PlannedLine[]
}

export interface PlannedEntry {
  key: string
  row: DiaryRow
  date: string
  meal: Meal
  time: string
  grams: number
  gramsSure: boolean
  link: string
  already?: boolean
}

export interface PlannedFile {
  fileName: string
  kind: ImportKind
  backup?: Backup
  foods?: PlannedFood[]
  recipes?: PlannedRecipe[]
  meals?: PlannedMeal[]
  entries?: PlannedEntry[]
  hasNumbers?: boolean
}

export interface Plan {
  files: PlannedFile[]
  links: Record<string, Link>
  /** true when the food databases couldn't be reached, so some names may be unmatched only for that reason */
  offline: boolean
}

export interface Counts {
  matched: number
  estimated: number
  check: number
  /** already here, so they won't be added again */
  already: number
}

/** Lower case, accents and punctuation gone, so "Pete's" and "Petes" read the same. */
export const plainName = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const foodKey = (name: string) => `${FROM}:food:${plainName(name)}`
const recipeKey = (name: string) => `${FROM}:recipe:${plainName(name)}`
const mealKey = (name: string) => `${FROM}:meal:${plainName(name)}`

/** "Called 'X' in the diary history. Same food." gives another name for the food. */
const aliasesIn = (note?: string): string[] => [...(note ?? '').matchAll(/called '([^']+)'/gi)].map((m) => m[1])

/** How well a name fits a food, counting its brand. */
function fit(name: string, f: Food): number {
  const withBrand = f.brand ? `${f.brand}, ${f.name}` : f.name
  return Math.max(nameScore(name, f.name), nameScore(name, withBrand), f.source === 'usda' && !f.brand ? genericScore(name, f.name) : 0)
}

/** Numbers per 100 g from a custom food's serving. Net carbs count as carbs; a missing number counts as 0 and is flagged. */
function customFood(c: CustomFood): Food {
  const per100g = per100gFromServing(c.servingGrams, { calories: c.calories, protein: c.protein ?? 0, carbs: c.netCarbs ?? 0, fat: c.fat ?? 0 })
  const field: Record<string, keyof Per100g> = { calories: 'calories', protein: 'protein', netCarbs: 'carbs', carbs: 'carbs', fat: 'fat' }
  const check = new Set<keyof Per100g>((c.approx ?? []).flatMap((a) => (field[a] ? [field[a]] : [])))
  if (c.protein === null) check.add('protein')
  if (c.netCarbs === null) check.add('carbs')
  if (c.fat === null) check.add('fat')
  return {
    name: c.name.trim(),
    per100g,
    defaultServingGrams: c.servingGrams,
    servings: [{ label: c.serving.trim(), grams: c.servingGrams }],
    source: 'user',
    imported: FROM,
    importKey: foodKey(c.name),
    ...(check.size && { checkLabel: [...check] }),
    ...(isSuspect(per100g) && { suspect: true }),
  }
}

function spotCheck(c: CustomFood, food: Food): SpotCheck {
  const saved = scale(food.per100g, c.servingGrams)
  const file = { calories: c.calories, protein: c.protein ?? 0 }
  return { name: c.name, serving: c.serving, file, saved: { calories: saved.calories, protein: saved.protein }, ok: Math.abs(saved.calories - file.calories) <= 1 && Math.abs(saved.protein - file.protein) <= 0.2 }
}

function csvFood(f: FoodCsv): Food {
  const p = f.per100g
  const per100g: Per100g = { calories: round1(p.calories), protein: round1(p.protein), carbs: round1(p.carbs), fat: round1(p.fat) }
  if (p.fiber !== undefined) per100g.fiber = round1(p.fiber)
  if (p.sugar !== undefined) per100g.sugar = round1(p.sugar)
  if (p.sodium !== undefined) per100g.sodium = Math.round(p.sodium)
  if (p.micros) per100g.micros = p.micros
  return { name: f.name.trim(), per100g, defaultServingGrams: 100, source: 'user', imported: FROM, importKey: `${FROM}:foodcsv:${plainName(f.name)}`, ...(isSuspect(per100g) && { suspect: true }) }
}

// ---- Amounts

const WEIGHTS: Record<string, number> = { g: 1, gram: 1, grams: 1, gr: 1, kg: 1000, mg: 0.001, oz: 28.3495, ounce: 28.3495, ounces: 28.3495, lb: 453.592, lbs: 453.592, pound: 453.592 }
const VOLUMES: Record<string, number> = { ml: 1, l: 1000, cup: 236.6, cups: 236.6, tbsp: 14.787, tablespoon: 14.787, tablespoons: 14.787, tsp: 4.929, teaspoon: 4.929, teaspoons: 4.929 }
/** About 1 g per ml, as for water. */
const LIQUID = /\b(milk|juice|broth|stock|water|extract|drink|beverage|coffee|tea|soda|seltzer|kefir|lemonade)\b/i

const amountNumber = (s: string): number => {
  if (s.includes('/')) {
    const [a, b] = s.split('/').map(Number)
    return b ? a / b : NaN
  }
  return Number(s)
}

const singular = (w: string): string => w.toLowerCase().replace(/(es|s)$/, '').replace(/ie$/, 'y')

/** Turn a Cronometer amount like "200.00 g", "2.00 tbsp", "1.00 x 0.5 cup" or "4.00 egg" into grams. */
export function amountToGrams(amount: string, name: string, food?: Food): { grams: number; sure: boolean; note?: string } {
  const m = amount.trim().match(/^([\d.]+(?:\/\d+)?)\s*(?:x\s*([\d.]+(?:\/\d+)?)\s*)?(.*)$/i)
  if (!m) return { grams: 0, sure: false, note: `couldn't read "${amount}"` }
  const qty = amountNumber(m[1]) * (m[2] ? amountNumber(m[2]) : 1)
  const unit = m[3].trim().toLowerCase()
  if (!(qty > 0)) return { grams: 0, sure: false, note: `couldn't read "${amount}"` }
  const word = unit.split(/[\s,(-]+/)[0] ?? ''
  if (WEIGHTS[word] !== undefined && !unit.startsWith('fl')) return { grams: round1(qty * WEIGHTS[word]), sure: true }
  const ml = unit.startsWith('fl oz') || unit.startsWith('fl. oz') ? 29.5735 : VOLUMES[word]
  if (ml !== undefined) {
    const liquid = LIQUID.test(name) || (!!food && LIQUID.test(food.name))
    return { grams: round1(qty * ml), sure: liquid, note: liquid ? `${amount} counted as about 1 g per ml` : `${amount} turned into grams as if it were water` }
  }
  // A named serving of the food, such as "slice" for "5 slices = 56 g".
  for (const s of food?.servings ?? []) {
    const sm = s.label.match(/^([\d.]+(?:\/\d+)?)\s+(.+)$/)
    const count = sm ? amountNumber(sm[1]) : 1
    const label = (sm ? sm[2] : s.label).toLowerCase()
    if (count > 0 && word && singular(label.split(/[\s(]+/)[0]) === singular(word)) return { grams: round1((qty * s.grams) / count), sure: true }
  }
  if (!food) return { grams: 0, sure: false, note: `no food to turn "${amount}" into grams` }
  return { grams: round1(qty * food.defaultServingGrams), sure: false, note: `"${amount}" counted as ${qty} × ${food.defaultServingGrams} g` }
}

// ---- Meals and times

const MEAL_WORDS: [RegExp, Meal][] = [
  [/breakfast/i, 'breakfast'],
  [/lunch/i, 'lunch'],
  [/dinner|supper/i, 'dinner'],
  [/snack/i, 'snack'],
]

/** Cronometer's diary groups. "Uncategorized" goes in Snack. */
export function mealOfGroup(group: string): Meal {
  for (const [re, meal] of MEAL_WORDS) if (re.test(group)) return meal
  return 'snack'
}

/** A saved meal is suggested at the time its name says; otherwise around lunch. */
const mealOfName = (name: string): Meal => MEAL_WORDS.find(([re]) => re.test(name))?.[1] ?? 'lunch'

const toMinutes = (t: string): number => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
const fromMinutes = (n: number): string => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(Math.round(n % 60)).padStart(2, '0')}`

/** "8:05 AM", "20:05" or "20:05:00" as "HH:MM". */
export function readTime(t?: string): string | undefined {
  const m = t?.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i)
  if (!m) return undefined
  let h = Number(m[1])
  const pm = m[3]?.toLowerCase().startsWith('p')
  if (m[3]) h = (h % 12) + (pm ? 12 : 0)
  return h < 24 && Number(m[2]) < 60 ? `${String(h).padStart(2, '0')}:${m[2]}` : undefined
}

/** With no time in the file, an entry goes in the middle of its meal. */
function middleOf(meal: Meal, starts: MealStarts, ends: MealStarts): string {
  if (meal === 'snack') return fromMinutes((toMinutes(ends.lunch) + toMinutes(starts.dinner)) / 2)
  return fromMinutes((toMinutes(starts[meal]) + toMinutes(ends[meal])) / 2)
}

// ---- Making the plan

/** Diaries and saved meals are each person's own, so their keys say whose they are. */
const mine = (key: string): string => `${openProfileId()}|${key}`

async function importedBefore(): Promise<Set<string>> {
  return new Set((await shared.device.get('main'))?.importedKeys ?? [])
}

async function rememberKeys(add: string[], remove: string[] = []): Promise<void> {
  const keys = await importedBefore()
  add.forEach((k) => keys.add(k))
  remove.forEach((k) => keys.delete(k))
  await saveDevice({ importedKeys: [...keys] })
}

interface Library {
  custom: Map<string, Food>
  own: Food[]
  family: Food[]
}

async function findFood(name: string, lib: Library, online: boolean): Promise<Omit<Link, 'id' | 'name'> & { offline?: boolean }> {
  const plain = plainName(name)
  const exact = lib.custom.get(plain)
  if (exact) return { food: exact, sure: true, how: 'custom' }
  const best = (foods: Food[]) => foods.map((f) => ({ f, s: fit(name, f) })).sort((a, b) => b.s - a.s)[0]
  const custom = best([...new Set(lib.custom.values())])
  if (custom && custom.s >= SURE) return { food: custom.f, sure: true, how: 'custom' }
  const own = best(lib.own)
  if (own && own.s >= SURE) return { food: own.f, sure: true, how: 'mine' }
  const family = best(lib.family)
  if (family && family.s >= SURE) return { food: family.f, sure: true, how: 'family' }
  let found: Food[] = []
  let offline = typeof navigator !== 'undefined' && navigator.onLine === false
  if (online && !offline) {
    try {
      found = await remoteSearch(name)
    } catch {
      offline = true
    }
  }
  const barcode = best(found.filter((f) => f.source === 'off'))
  if (barcode && barcode.s >= SURE) return { food: barcode.f, sure: true, how: 'barcode' }
  const usda = best(found.filter((f) => f.source === 'usda'))
  if (usda && usda.s >= SURE) return { food: usda.f, sure: true, how: 'usda' }
  const guesses: [How, { f: Food; s: number } | undefined][] = [
    ['custom', custom],
    ['mine', own],
    ['family', family],
    ['barcode', barcode],
    ['usda', usda],
  ]
  const guess = guesses.filter(([, g]) => g && g.s >= MATCH_THRESHOLD).sort((a, b) => b[1]!.s - a[1]!.s)[0]
  if (guess) return { food: guess[1]!.f, sure: false, how: guess[0], offline }
  return { sure: false, how: 'none', offline }
}

/** Run jobs a few at a time. */
async function pool<T>(items: T[], run: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
      while (next < items.length) await run(items[next++])
    }),
  )
}

/**
 * Make the plan for these files. Nothing is saved. `progress` says how many food names have been matched so far.
 * `online: false` matches only foods already on this device, for tests and for when there is no connection.
 */
export async function makePlan(files: { fileName: string; file: ImportFile }[], progress?: (done: number, total: number) => void, online = true): Promise<Plan> {
  const settings = await getSettings()
  const done = await importedBefore()
  const starts = { ...DEFAULT_MEAL_STARTS, ...settings.mealStarts }
  const ends = { ...DEFAULT_MEAL_ENDS, ...settings.mealEnds }
  const library = (await allFoods()).filter(isMine)
  const [recipeNames, mealNames, entryKeys] = await Promise.all([
    db.recipes.toArray().then((r) => new Set(r.map((x) => plainName(x.name)))),
    db.meals.toArray().then((m) => new Set(m.map((x) => plainName(x.name)))),
    db.entries.toArray().then((e) => new Set(e.flatMap((x) => (x.importKey ? [x.importKey] : [])))),
  ])

  // Cronometer foods, from this import or an earlier one, are matched first, by name or by the other names in their notes.
  const custom = new Map<string, Food>()
  for (const f of library) if (f.imported === FROM && f.source !== 'recipe') custom.set(plainName(f.name), f)
  const lib: Library = { custom, own: library.filter((f) => isOwn(f) && f.source !== 'recipe'), family: library.filter((f) => !isOwn(f) && f.source !== 'recipe') }

  const planned: PlannedFile[] = []
  const foodKeysHere = new Set(library.flatMap((f) => (f.importKey ? [f.importKey] : [])))
  const byKey = new Map(library.filter((f) => f.importKey).map((f) => [f.importKey!, f]))
  const seen = new Set<string>()

  /**
   * A food imported before is not added again. If it's still here, links go to it.
   * If it was deleted since, it stays deleted and nothing links to it.
   */
  const alreadyHere = (food: Food): { already?: Food; usable?: Food } => {
    const key = food.importKey!
    const here = byKey.get(key)
    const before = foodKeysHere.has(key) || seen.has(key) || done.has(key)
    seen.add(key)
    if (!before) {
      byKey.set(key, food)
      return { usable: food }
    }
    return { already: here ?? food, usable: here }
  }

  for (const { fileName, file } of files) {
    if (file.kind === 'customFoods') {
      const foods = file.foods.map((c): PlannedFood => {
        const food = customFood(c)
        const { already, usable } = alreadyHere(food)
        if (usable) {
          custom.set(plainName(c.name), usable)
          for (const alias of aliasesIn(c.note)) custom.set(plainName(alias), usable)
        }
        return { key: food.importKey!, food, already, spot: spotCheck(c, food) }
      })
      planned.push({ fileName, kind: 'customFoods', foods })
    } else if (file.kind === 'foodCsv') {
      const food = csvFood(file.food)
      const { already, usable } = alreadyHere(food)
      if (usable) custom.set(plainName(food.name), usable)
      planned.push({ fileName, kind: 'foodCsv', foods: [{ key: food.importKey!, food, already }] })
    } else if (file.kind === 'backup') planned.push({ fileName, kind: 'backup', backup: file.backup })
  }

  // Every other name is linked to a food, once per name.
  const links: Record<string, Link> = {}
  const linkFor = (name: string): string => {
    const id = plainName(name)
    links[id] ??= { id, name, sure: false, how: 'none' }
    return id
  }

  for (const { fileName, file } of files) {
    if (file.kind === 'recipes') {
      const recipes = file.recipes.map((r: CronoRecipe): PlannedRecipe => {
        const key = recipeKey(r.name)
        const already = recipeNames.has(plainName(r.name)) || seen.has(key) || done.has(key)
        seen.add(key)
        const lines = r.ingredients.map((i): PlannedLine => {
          const fromMl = (i.grams === null || i.grams === undefined) && typeof i.ml === 'number'
          const grams = typeof i.grams === 'number' ? i.grams : fromMl ? i.ml! : 0
          return {
            name: i.name,
            amount: i.amount,
            grams: round1(grams),
            gramsNote: fromMl ? `${i.amount} (${i.ml} ml) counted as ${i.ml} g` : grams ? undefined : `no amount in the file`,
            link: linkFor(i.name),
          }
        })
        const missing = lines.some((l) => !l.grams)
        return { key, name: r.name.trim(), draft: !!r.incomplete || missing, note: r.note, already, lines }
      })
      planned.push({ fileName, kind: 'recipes', recipes })
    } else if (file.kind === 'meals') {
      const meals = file.meals.map((m: CronoMeal): PlannedMeal => {
        const key = mealKey(m.name)
        const already = mealNames.has(plainName(m.name)) || seen.has(key) || done.has(mine(key))
        seen.add(key)
        return { key, name: m.name.trim(), meal: mealOfName(m.name), already, items: m.items.map((i) => ({ name: i.name, amount: i.amount, grams: round1(i.grams), link: linkFor(i.name) })) }
      })
      planned.push({ fileName, kind: 'meals', meals })
    } else if (file.kind === 'diary') {
      const times = new Map<string, number>()
      const entries = file.rows.map((row): PlannedEntry => {
        const base = `${FROM}:diary:${row.day}|${plainName(row.group)}|${plainName(row.name)}|${row.amount.trim().toLowerCase()}`
        const n = (times.get(base) ?? 0) + 1
        times.set(base, n)
        const key = `${base}|${n}`
        const meal = mealOfGroup(row.group)
        const already = entryKeys.has(key) || seen.has(key) || done.has(mine(key))
        seen.add(key)
        return { key, row, date: row.day, meal, time: readTime(row.time) ?? middleOf(meal, starts, ends), grams: 0, gramsSure: false, link: linkFor(row.name), already }
      })
      planned.push({ fileName, kind: 'diary', entries, hasNumbers: file.hasNumbers })
    }
  }

  // Match the names. Ones only needed by rows already here are left alone.
  const needed = new Set<string>()
  for (const f of planned) {
    for (const r of f.recipes ?? []) if (!r.already) r.lines.forEach((l) => needed.add(l.link))
    for (const m of f.meals ?? []) if (!m.already) m.items.forEach((i) => needed.add(i.link))
    for (const e of f.entries ?? []) if (!e.already) needed.add(e.link)
  }
  const todo = [...needed]
  let matched = 0
  let offline = false
  progress?.(0, todo.length)
  await pool(todo, async (id) => {
    const found = await findFood(links[id].name, lib, online)
    offline ||= !!found.offline
    Object.assign(links[id], { food: found.food, sure: found.sure, how: found.how })
    progress?.(++matched, todo.length)
  })
  const plan: Plan = { files: planned, links, offline }
  regram(plan)
  return plan
}

/** Work out each diary amount again from its linked food, after a food was picked. */
export function regram(plan: Plan): void {
  for (const f of plan.files)
    for (const e of f.entries ?? []) {
      const { grams, sure } = amountToGrams(e.row.amount, e.row.name, plan.links[e.link].food)
      e.grams = grams
      e.gramsSure = sure
    }
}

/** Link a name to a different food. Every row with that name follows. */
export function pickFood(plan: Plan, linkId: string, food: Food): Plan {
  const next: Plan = { ...plan, links: { ...plan.links, [linkId]: { ...plan.links[linkId], food, sure: true, how: 'picked' } } }
  regram(next)
  return next
}

const linkOk = (plan: Plan, id: string): boolean => !!plan.links[id]?.food && plan.links[id].sure

/** Counts for one file: matched, estimated (diary numbers worked out from a food), needs checking, and already here. */
export function countsOf(plan: Plan, f: PlannedFile): Counts {
  const c: Counts = { matched: 0, estimated: 0, check: 0, already: 0 }
  for (const x of f.foods ?? []) x.already ? c.already++ : x.food.checkLabel?.length ? c.check++ : c.matched++
  for (const r of f.recipes ?? []) r.already ? c.already++ : r.draft || !r.lines.every((l) => linkOk(plan, l.link)) ? c.check++ : c.matched++
  for (const m of f.meals ?? []) m.already ? c.already++ : !m.items.every((i) => linkOk(plan, i.link)) ? c.check++ : c.matched++
  for (const e of f.entries ?? []) {
    if (e.already) c.already++
    else if (f.hasNumbers) linkOk(plan, e.link) || !plan.links[e.link].food ? c.matched++ : c.check++
    else linkOk(plan, e.link) && e.gramsSure ? c.estimated++ : c.check++
  }
  return c
}

/** Names whose food is only a guess, or wasn't found, among the items that will be added. */
export function doubtfulLinks(plan: Plan): Link[] {
  const used = new Set<string>()
  for (const f of plan.files) {
    for (const r of f.recipes ?? []) if (!r.already) r.lines.forEach((l) => used.add(l.link))
    for (const m of f.meals ?? []) if (!m.already) m.items.forEach((i) => used.add(i.link))
    for (const e of f.entries ?? []) if (!e.already) used.add(e.link)
  }
  return [...used].map((id) => plan.links[id]).filter((l) => !l.sure)
}

/** Diary amounts that had to be guessed, once per name and amount. */
export function guessedAmounts(plan: Plan): { name: string; amount: string; grams: number }[] {
  const out = new Map<string, { name: string; amount: string; grams: number }>()
  for (const f of plan.files)
    for (const e of f.entries ?? [])
      if (!e.already && !e.gramsSure && plan.links[e.link].food) out.set(`${e.row.name}|${e.row.amount}`, { name: e.row.name, amount: e.row.amount, grams: e.grams })
  return [...out.values()]
}

// ---- Saving

const describe = (added: ImportRecord['added']): string => {
  const part = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : [])
  const parts = [...part(added.entries.length, 'diary entry', 'diary entries'), ...part(added.foods.length, 'food', 'foods'), ...part(added.recipes.length, 'recipe', 'recipes'), ...part(added.meals.length, 'saved meal', 'saved meals')]
  if (!parts.length) return 'nothing new'
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

export const newImportId = (): string => `import-${Date.now().toString(36)}`

/** Save the plan. Only what isn't already here is added. Gives what was added, which Undo removes. */
export async function saveImport(plan: Plan, importId = newImportId()): Promise<ImportRecord> {
  const added: ImportRecord['added'] = { foods: [], recipes: [], meals: [], entries: [] }
  const keys: string[] = []
  const mark = { imported: FROM, importId }

  // Cronometer foods first, so everything linked to them can point at their saved ids.
  const savedAs = new Map<Food, Food>()
  for (const f of plan.files)
    for (const p of f.foods ?? []) {
      if (p.already) continue
      const saved = await saveFood({ ...p.food, ...mark })
      savedAs.set(p.food, saved)
      added.foods.push(saved.id!)
      keys.push(p.key)
    }

  const resolved = new Map<string, Food | undefined>()
  const foodOf = async (linkId: string): Promise<Food | undefined> => {
    if (resolved.has(linkId)) return resolved.get(linkId)
    const link = plan.links[linkId]
    let food = link?.food && (savedAs.get(link.food) ?? link.food)
    if (food && !food.id) food = await cacheFood(food)
    // A food used in the family's recipes or in a diary belongs to the family library.
    if (food?.id) await shareFood(food.id)
    resolved.set(linkId, food)
    return food
  }

  for (const f of plan.files)
    for (const r of f.recipes ?? []) {
      if (r.already) continue
      const lines = await Promise.all(
        r.lines.map(async (l) => {
          const food = await foodOf(l.link)
          return { text: `${l.amount} ${l.name}`.trim(), name: l.name, grams: l.grams, foodId: food?.id, macros: food ? scale(food.per100g, l.grams) : { calories: 0, protein: 0, carbs: 0, fat: 0 }, linked: !!food }
        }),
      )
      const total = sumMacros(lines.map((l) => l.macros))
      const totalGrams = round1(lines.reduce((s, l) => s + l.grams, 0))
      const p = totalGrams > 0 ? per100gOf(total, totalGrams) : { calories: 0, protein: 0, carbs: 0, fat: 0 }
      const unlinked = lines.filter((l) => !l.linked).map((l) => l.name)
      const draft = r.draft || unlinked.length > 0
      const servingGrams = Math.max(1, Math.round(totalGrams))
      const notes = [r.note, unlinked.length ? `No food was linked for: ${unlinked.join(', ')}.` : undefined, 'Cronometer gave no number of servings, so one serving is the whole recipe. Log it by grams for a smaller amount.'].filter(Boolean)
      const food = await saveFood({
        name: r.name,
        per100g: { calories: round1(p.calories), protein: round1(p.protein), carbs: round1(p.carbs), fat: round1(p.fat) },
        defaultServingGrams: servingGrams,
        source: 'recipe',
        ...mark,
        importKey: r.key,
        ...(draft && { draft: true }),
      })
      added.foods.push(food.id!)
      const recipe: Recipe = {
        name: r.name,
        servings: 1,
        ingredients: lines.map(({ text, name, grams, foodId }) => ({ text, name, grams, ...(foodId && { foodId }) })),
        perServing: total,
        servingGrams,
        totalGrams,
        sourceUrl: '',
        foodId: food.id,
        ...mark,
        importKey: r.key,
        ...(draft && { draft: true }),
        note: notes.join(' '),
      }
      added.recipes.push((await db.recipes.add(recipe)) as string)
      keys.push(r.key)
    }

  for (const f of plan.files)
    for (const m of f.meals ?? []) {
      if (m.already) continue
      const items = []
      for (const i of m.items) {
        const food = await foodOf(i.link)
        if (food) items.push({ foodId: food.id, name: i.name, grams: i.grams, ...scale(food.per100g, i.grams) })
      }
      if (!items.length) continue
      const meal: SavedMeal = { name: m.name, meal: m.meal, items, createdAt: Date.now(), ...mark, importKey: m.key }
      added.meals.push((await db.meals.add(meal)) as string)
      keys.push(mine(m.key))
    }

  for (const f of plan.files) {
    const rows: Entry[] = []
    for (const [k, e] of (f.entries ?? []).entries()) {
      if (e.already) continue
      const food = await foodOf(e.link)
      const at = new Date(`${e.date}T${e.time}:00`).getTime() + (k % 1000)
      const base = { date: e.date, meal: e.meal, name: e.row.name, grams: e.grams, createdAt: at, time: e.time, ...mark, importKey: e.key, ...(food?.id && { foodId: food.id }) }
      if (e.row.numbers) {
        const { calories, protein, carbs, fat, fiber, sugar, sodium, micros } = e.row.numbers
        rows.push({ ...base, calories: Math.round(calories), protein: round1(protein), carbs: round1(carbs), fat: round1(fat), ...(fiber !== undefined && { fiber: round1(fiber) }), ...(sugar !== undefined && { sugar: round1(sugar) }), ...(sodium !== undefined && { sodium: Math.round(sodium) }), ...(micros && { micros }) })
      } else if (food && e.grams > 0) rows.push({ ...base, ...scale(food.per100g, e.grams), ...extrasFor(food.per100g, e.grams), estimate: true })
      else continue
      keys.push(mine(e.key))
    }
    for (let i = 0; i < rows.length; i += 500) added.entries.push(...((await db.entries.bulkAdd(rows.slice(i, i + 500), { allKeys: true })) as string[]))
  }

  const record: ImportRecord = { id: importId, at: Date.now(), profileId: openProfileId() ?? '', summary: describe(added), added, keys }
  await rememberKeys(keys)
  // Importing the same files again adds nothing, and Undo still takes out the import that did.
  if (Object.values(added).some((ids) => ids.length)) await saveDevice({ lastImport: record })
  return record
}

/** Every id in the four tables, to see what a backup merge added. */
export async function idsNow(): Promise<Record<keyof ImportRecord['added'], Set<string>>> {
  const keys = async (t: { toCollection: () => { primaryKeys: () => Promise<unknown[]> } }) => new Set((await t.toCollection().primaryKeys()) as string[])
  const [foods, recipes, meals, entries] = await Promise.all([keys(db.foods), keys(db.recipes), keys(db.meals), keys(db.entries)])
  return { foods, recipes, meals, entries }
}

/** Remember what a backup merge added, so it can be undone too. */
export async function rememberAdded(before: Awaited<ReturnType<typeof idsNow>>): Promise<ImportRecord> {
  const after = await idsNow()
  const added = {
    foods: [...after.foods].filter((id) => !before.foods.has(id)),
    recipes: [...after.recipes].filter((id) => !before.recipes.has(id)),
    meals: [...after.meals].filter((id) => !before.meals.has(id)),
    entries: [...after.entries].filter((id) => !before.entries.has(id)),
  }
  const record: ImportRecord = { id: newImportId(), at: Date.now(), profileId: openProfileId() ?? '', summary: describe(added), added }
  if (Object.values(added).some((ids) => ids.length)) await saveDevice({ lastImport: record })
  return record
}

export const lastImport = async (): Promise<ImportRecord | undefined> => {
  const r = (await shared.device.get('main'))?.lastImport
  return r && r.profileId === openProfileId() ? r : undefined
}

export const forgetLastImport = (): Promise<void> => saveDevice({ lastImport: undefined })

/** Take out exactly what the last import added. Anything edited since is still taken out, as it came from the import. */
export async function undoImport(): Promise<string> {
  const record = await lastImport()
  if (!record) return 'There is no import to undo.'
  const mine = privateDb()
  await mine.transaction('rw', [mine.entries, mine.meals], async () => {
    await mine.entries.bulkDelete(record.added.entries)
    await mine.meals.bulkDelete(record.added.meals)
  })
  await shared.transaction('rw', [shared.foods, shared.recipes], async () => {
    await shared.recipes.bulkDelete(record.added.recipes)
    await shared.foods.bulkDelete(record.added.foods)
  })
  await forgetLastImport()
  // Taken out by Undo, so importing the file again brings them back.
  await rememberKeys([], record.keys ?? [])
  return `Took out ${record.summary}.`
}

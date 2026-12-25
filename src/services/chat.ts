/*
 * Chat logging. The AI (through the Worker) only says WHICH foods and HOW MUCH. Every number shown or logged comes
 * from My Foods (the family's foods and recipes) first, then USDA. Nothing goes in the diary until "Log it".
 */
import { pillWords } from './pills.ts'
import { db, getSettings, shared, openProfileId, type ChatDraft, type ChatMessage, type DraftRow, type Food, type Macros, type Meal, type SavedMeal } from './db.ts'
import { familyKeeps, fitsName, personalFood, savedMealFor, withoutPointers } from './personal.ts'
import { workerFetch } from './ai.ts'
import { exactGrams, isMeasure, kindOf, unitSaid } from './amounts.ts'
import { estimateFood, matchFoodSimpler, usualFood } from './foods.ts'
import { allFoods, frecency, markUsed, usualGrams } from './myFoods.ts'
import { suggestions } from './habits.ts'
import { mealForNow, nowTime } from './mealTimes.ts'
import { extrasFor, leftOf, round1, scale, sumMacros } from './nutrition.ts'
import { todayStr } from './dates.ts'
import { downscaleImage, type UploadImage } from './image.ts'
import { explainProblem } from './problems.ts'
import { amountWords, assumedOf, usualBrandFood } from './usualBrands.ts'

export const MAX_CHAT_TEXT = 600

/** What the Worker sends back: names and amounts only. */
export interface ChatItem {
  name: string
  amount: number
  unit: string
  grams: number
  /** false when the person only named the food, without saying how much */
  amountGiven?: boolean
}

interface ChatAnswer {
  intent: 'draft' | 'log' | 'undo' | 'none'
  items: ChatItem[]
  reply: string
}

const MEAL_NAMES: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }
export const mealName = (m: Meal): string => MEAL_NAMES[m]

// ---------- Storing the conversation (this device only) ----------

let lastAt = 0
async function add(message: Omit<ChatMessage, 'id' | 'at' | 'date'> & { date?: string }): Promise<ChatMessage> {
  lastAt = Math.max(lastAt + 1, Date.now())
  const full: ChatMessage = { date: todayStr(), ...message, at: lastAt, id: `${lastAt.toString(36).padStart(9, '0')}-${crypto.randomUUID()}` }
  await db.chat.add(full)
  return full
}

export const say = (text: string): Promise<ChatMessage> => add({ from: 'app', text })

export const messagesFor = (date: string): Promise<ChatMessage[]> => db.chat.where('date').equals(date).sortBy('at')

/** The draft still waiting to be logged today, if there is one. */
export async function openDraft(date = todayStr()): Promise<ChatMessage | undefined> {
  const all = await messagesFor(date)
  return all.reverse().find((m) => m.draft?.status === 'open')
}

// ---------- Today's numbers ----------

export interface DayLeft {
  eaten: Macros
  goal: Macros
  left: { calories: number; protein: number }
}

export async function dayLeft(date = todayStr()): Promise<DayLeft> {
  const [entries, settings] = await Promise.all([db.entries.where('date').equals(date).toArray(), getSettings()])
  const eaten = sumMacros(entries)
  const goal = { calories: settings.calories, protein: settings.protein, carbs: settings.carbs, fat: settings.fat }
  return { eaten, goal, left: { calories: leftOf(goal.calories, eaten.calories), protein: leftOf(goal.protein, eaten.protein) } }
}

const num = (n: number): string => Math.round(n).toLocaleString('en-US')

export function leftWords({ left }: DayLeft): string {
  const cal = left.calories >= 0 ? `${num(left.calories)} calories left` : `${num(-left.calories)} calories over`
  const pro = left.protein >= 0 ? `${num(left.protein)} g protein left` : `protein goal reached`
  return `${cal} and ${pro}`
}

/** Only the first name: "Alex", not "Alex Miller". */
export const firstName = (name?: string): string | undefined => name?.trim().split(/\s+/)[0] || undefined

export async function myName(): Promise<string | undefined> {
  const id = openProfileId()
  return firstName((await shared.device.get('main'))?.people?.find((p) => p.id === id)?.name)
}

/** "Good afternoon, Alex. You have 988 calories left and 96 g protein left today. …" */
export function greetingWords(hello: string, name: string | undefined, day: DayLeft): string {
  return `${hello}${name ? `, ${name}` : ''}. You have ${leftWords(day)} today. Tell me what you ate, or send a photo.`
}

/** A greeting saved before greetings were drawn live: its hello, so it can be drawn live too. */
export function oldGreeting(m: ChatMessage): string | undefined {
  if (m.from !== 'app' || !m.text) return undefined
  return /^(Good (?:morning|afternoon|evening))(?:, [^.]+)?\. You have .+ today\. Tell me what you ate, or send a photo\.$/.exec(m.text)?.[1]
}

const greeting = new Map<string, Promise<void>>()

/**
 * The first message each day: hello by name, and what's left. Only once, even if asked twice at the same moment.
 * Only the hello is kept: the name and numbers are drawn live from the same "left today" as the bars, so they are
 * right once today's food has loaded, and change as food is logged or deleted.
 */
export function greetOnce(date = todayStr()): Promise<void> {
  const key = `${openProfileId()}|${date}`
  if (!greeting.has(key)) greeting.set(key, greet(date).catch(() => void greeting.delete(key)))
  return greeting.get(key)!
}

async function greet(date: string): Promise<void> {
  if ((await db.chat.where('date').equals(date).count()) > 0) return
  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const text = greetingWords(hello, await myName(), await dayLeft(date))
  if ((await db.chat.where('date').equals(date).count()) > 0) return
  await add({ from: 'app', text, greeting: hello, date })
}

// ---------- Turning names into real numbers ----------

interface Found {
  food: Food
  /** a general food ("bread") taken to be my usual brand */
  brand?: import('./db.ts').UsualBrand
  /** the version of this food I log most often */
  usual?: boolean
  /** one of the family's own foods or recipes, so a count means that many of its saved servings */
  family?: boolean
  /** the shorter name that found it */
  via?: string
}

/** Foods picked by hand for a name, kept for this visit so the next draft keeps them. */
const picked = new Map<string, Found>()
/** Database answers for a name, kept for this visit so the same search isn't sent twice. */
const looked = new Map<string, Found>()

/**
 * Words for foods the person turned down this visit, so those foods never come back (the owner, Dec 15 2026: "I didn't say
 * hummus", and the hummus came back anyway). "I didn't say hummus" or "not hummus" rules out any food with that word,
 * unless the name asked for it. A plain correction ("no, it was the Greek yogurt") rules nothing out: my usual is still
 * my usual next time.
 */
const refusedWords = new Set<string>()

const NOT_FOODS = new Set(['the', 'that', 'this', 'those', 'these', 'any', 'its', 'one', 'much', 'many', 'sure', 'right', 'what', 'quite', 'really', 'very', 'too', 'enough', 'all', 'just', 'like', 'and', 'but', 'was', 'were', 'have', 'had', 'want', 'mean', 'need', 'log', 'logged', 'correct'])

/** "I didn't say hummus", "it's not hummus", "no hummus": the words for foods the person says are wrong. */
export function wordsTurnedDown(message: string): string[] {
  const out: string[] = []
  const re = /\b(?:didn't say|did not say|never said|didn't have|did not have|didn't eat|did not eat|not|isn't|wasn't|no)\s+(?:a |an |the |any |some )?([a-z]+)/g
  for (const m of message.toLowerCase().replace(/[’`]/g, "'").replace(/\b(didn|isn|wasn)t\b/g, "$1't").matchAll(re)) {
    const w = m[1]
    if (w.length >= 3 && !NOT_FOODS.has(w)) out.push(w)
  }
  return out
}

const hasWord = (text: string, word: string): boolean => new RegExp(`\\b${word}(e?s)?\\b`, 'i').test(text)

/** True for a food (by its label) the person turned down, unless this name asks for it. */
const turnedDownFor = (name: string, label: string): boolean => [...refusedWords].some((w) => hasWord(label, w) && !hasWord(name, w))
const refused = (name: string, food: Food): boolean => turnedDownFor(name, `${food.name} ${food.brand ?? ''}`)

/**
 * Where a food's numbers come from, in order: a food picked by hand for this name; my own food (a recipe of ours or
 * one I log, with what I have at this time of day first, read fresh each time); the version I log most often ("your
 * usual"); My Foods, then USDA and Open Food Facts; the same with fewer describing words ("light tuna" for "chunk light
 * tuna"); and last an AI estimate, saved as an estimate so it is found next time. Only when all of that fails is a food
 * left without numbers.
 */
async function foodFor(name: string, message = ''): Promise<Found | undefined> {
  const key = name.toLowerCase().trim()
  const hand = picked.get(key)
  if (hand) return hand
  const skip = (f: Food): boolean => refused(name, f)
  // A general food I didn't say the type or brand of ("bread") is my usual brand, shown as an assumption.
  const mine = await usualBrandFood(name, message || undefined).catch(() => undefined)
  if (mine && !skip(mine.food)) return { food: mine.food, usual: true, family: true, brand: mine.brand }
  const personal = await personalFood(name, message, skip).catch(() => undefined)
  if (personal) return { food: personal.food, usual: personal.usual, family: true }
  const usual = await usualFood(withoutPointers(name) || name, skip).catch(() => undefined)
  if (usual) return { food: usual, usual: true, family: familyKeeps(usual) }
  const known = looked.get(key)
  if (known && !skip(known.food)) return known
  // No guess from the AI is passed to the search: My Foods and USDA decide alone.
  const plainName = withoutPointers(name) || name
  const hit: Found | undefined =
    (await matchFoodSimpler(plainName, skip).catch(() => undefined)) ?? (await estimateFood(plainName).then((food) => ({ food })).catch(() => undefined))
  if (hit) looked.set(key, hit)
  return hit
}

const tagsFor = (food: Food): Found => ({ food, usual: (food.useCount ?? 0) > 0, family: familyKeeps(food) })

/**
 * How many of a family food's servings an item means, or undefined when it is a real measure. "Two coffees" is two
 * of MY coffees, even if the AI said "2 cups": cups, grams and the like only count when the words said them, or when
 * the row already had that unit ("more like 3" after "2 cups of rice"). "2 servings" is always two servings.
 * Grams, ounces and calories are never read as a count (nobody's "two coffees" comes back as "2 g"), and with a photo
 * the AI's own judgement of the amount stands, unless it said servings.
 */
function servingsOf(item: ChatItem, food: Food, message: string, before?: DraftRow, photo = false): number | undefined {
  const unit = item.unit.toLowerCase().trim()
  if (/^servings?$/.test(unit)) return item.amount
  if (photo) return undefined
  const kept = !!before && before.unit.toLowerCase() === unit
  if (kindOf(unit) !== 'size') return undefined
  if (isMeasure(unit)) return kept || unitSaid(unit, message) ? undefined : item.amount
  // A size the food has ("2 slices") is a measure too, when it was said.
  const size = exactGrams({ amount: item.amount, unit }, food.per100g, food)
  return size && (kept || unitSaid(unit, message)) ? undefined : item.amount
}

/**
 * An item's row with the numbers from this food. The label, grams and calories always agree, because the grams are
 * worked out here from my saved numbers and the calories from the grams:
 * - no amount said: my usual amount of one of the family's foods;
 * - a count of one of the family's foods ("two coffees", "2 servings", "double it"): that many of my servings;
 * - a measure that was said ("200 g", "2 cups", "300 calories of it"): exactly that;
 * - anything else: the AI's own estimate of the grams.
 */
export function rowWithFood(item: ChatItem, food: Food, tags: { usual?: boolean; family?: boolean; via?: string } = {}, message = '', before?: DraftRow, photo = false): DraftRow {
  const family = !!tags.usual || !!tags.family
  const usualAmount = family && item.amountGiven === false
  const servings = family && !usualAmount ? servingsOf(item, food, message, before, photo) : undefined
  const exact = usualAmount || servings !== undefined ? undefined : exactGrams({ amount: item.amount, unit: item.unit }, food.per100g, food)
  const grams = round1(usualAmount ? usualGrams(food) : servings !== undefined ? servings * usualGrams(food) : (exact?.grams ?? item.grams))
  return {
    ...item,
    ...(usualAmount && { amount: grams, unit: 'g' }),
    ...(servings !== undefined && { amount: servings, unit: 'serving' }),
    grams,
    foodId: food.id,
    food: food.brand ? `${food.name} (${food.brand})` : food.name,
    macros: scale(food.per100g, grams),
    ...(tags.usual && { usual: true }),
    ...(usualAmount && { usualAmount: true }),
    ...(food.source === 'ai' && { estimate: true }),
    ...(food.draft && { unfinished: true }),
    ...(tags.via && { via: tags.via }),
  }
}

/** One AI item with numbers from a known food, or none when no food was found. */
export async function rowFor(item: ChatItem, message = '', before?: DraftRow, photo = false): Promise<DraftRow> {
  const hit = await foodFor(item.name, message)
  if (!hit) return { ...item }
  if (!hit.brand) return rowWithFood(item, hit.food, hit, message, before, photo)
  // My usual brand: with no amount said, my typical amount for it.
  const row = rowWithFood(item, { ...hit.food, usualGrams: hit.brand.grams }, hit, message, before, photo)
  return { ...row, assumed: assumedOf(hit.brand, row.usualAmount ? hit.brand.amount : amountWords(hit.food, row.grams)) }
}

/** A saved meal's foods as draft rows, as saved. */
const mealRows = (meal: SavedMeal): DraftRow[] =>
  meal.items.map((i) => ({ name: i.name, amount: i.grams, unit: 'g', grams: i.grams, foodId: i.foodId, food: i.name, macros: { calories: i.calories, protein: i.protein, carbs: i.carbs, fat: i.fat } }))

/** One AI item as rows: all of a saved meal's foods when it names one of my saved meals, otherwise one row. */
async function rowsFor(item: ChatItem, message: string, before?: DraftRow, photo = false): Promise<DraftRow[]> {
  const meal = await savedMealFor(item.name, message).catch(() => undefined)
  return meal ? mealRows(meal) : [await rowFor(item, message, before, photo)]
}

/**
 * Foods I often log together ("Coffee + Electrolyte Drink" in Your usuals): when the items name both foods of one of
 * these pairs, those two foods are used, by item number.
 */
async function pairFoods(items: ChatItem[], message: string): Promise<Map<number, Food>> {
  const out = new Map<number, Food>()
  const combos = (await suggestions().catch(() => undefined))?.shortcuts.filter((s) => s.foods?.length === 2) ?? []
  for (const combo of combos) {
    const [a, b] = combo.foods!
    const ia = items.findIndex((it, i) => !out.has(i) && fitsName(it.name, message, a))
    const ib = items.findIndex((it, i) => i !== ia && !out.has(i) && fitsName(it.name, message, b))
    if (ia < 0 || ib < 0) continue
    out.set(ia, a).set(ib, b)
  }
  return out
}

/** A food picked by hand for one row of the open draft (tapping the row). Shown as a new draft with that row lit. */
export async function swapDraftFood(messageId: string, index: number, food: Food): Promise<void> {
  const message = await db.chat.get(messageId)
  const draft = message?.draft
  if (!draft || draft.status !== 'open' || !draft.rows[index]) return
  const r = draft.rows[index]
  // Picking the food the row already has changes nothing, so no new draft and no "Changed to" message.
  if (food.id && food.id === r.foodId) return
  const tags = tagsFor(food)
  const row = rowWithFood({ name: r.name, amount: r.amount, unit: r.unit, grams: r.grams }, food, tags, '', r)
  picked.set(r.name.toLowerCase().trim(), tags)
  const rows = draft.rows.map((x, i) => (i === index ? { ...row, changed: true } : { ...x, changed: false }))
  await newDraft(rows, draft.meal, draft.photo, `Changed to ${row.food}.`)
}

const sameItem = (a: { name: string; amount: number; unit: string }, b: { name: string; amount: number; unit: string }): boolean =>
  a.name.toLowerCase() === b.name.toLowerCase() && a.amount === b.amount && a.unit === b.unit

/** Rows new or different from the last draft are marked, to light up in soft yellow. */
export function markChanged(rows: DraftRow[], before?: DraftRow[]): DraftRow[] {
  if (!before) return rows.map((r) => ({ ...r, changed: false }))
  return rows.map((r) => ({ ...r, changed: !before.some((b) => sameItem(b, r) && b.grams === r.grams && b.food === r.food) }))
}

export const draftTotal = (rows: DraftRow[]): Macros => sumMacros(rows.flatMap((r) => (r.macros ? [r.macros] : [])))

/** Make a new draft card. The one before it stops being the one that can be logged. */
async function newDraft(rows: DraftRow[], meal: Meal, photo?: string, text?: string, fresh = false): Promise<ChatMessage> {
  const before = await openDraft()
  if (before?.id) await db.chat.update(before.id, { draft: { ...before.draft!, status: 'replaced' } })
  // A new plate starts clean; only a change to the same plate lights rows up.
  return add({ from: 'app', text, draft: { rows: markChanged(rows, fresh ? undefined : before?.draft?.rows), meal, photo, status: 'open' } })
}

// ---------- Logging and undo ----------

/** Save the draft to the diary. Only the newest draft can be logged. */
export async function logDraft(messageId: string, meal?: Meal): Promise<ChatMessage | undefined> {
  const message = await db.chat.get(messageId)
  const draft = message?.draft
  if (!message || draft?.status !== 'open') return undefined
  const rows = draft.rows.filter((r) => r.macros)
  if (!rows.length) {
    await say("None of these have numbers yet, so there's nothing to log. Tap Edit, or tell me what to change.")
    return undefined
  }
  const when = { date: todayStr(), time: nowTime(), meal: meal ?? draft.meal }
  const now = Date.now()
  const foods = await db.foods.bulkGet(rows.map((r) => r.foodId ?? ''))
  const ids = (await db.entries.bulkAdd(
    rows.map((r, i) => {
      const food = foods[i]
      return { ...when, foodId: r.foodId, name: r.food ?? r.name, grams: r.grams, ...r.macros!, ...(food && extrasFor(food.per100g, r.grams)), createdAt: now + i, ...((draft.photo || r.estimate) && { estimate: true }) }
    }),
    { allKeys: true },
  )) as string[]
  for (const r of rows) if (r.foodId) await markUsed(r.foodId).catch(() => undefined)
  await db.chat.update(messageId, { draft: { ...draft, meal: when.meal, status: 'logged' } })
  const skipped = draft.rows.length - rows.length
  if (skipped) await say(`I left out ${skipped === 1 ? 'one food' : `${skipped} foods`} with no numbers.`)
  return add({ from: 'app', logged: { meal: when.meal, entryIds: ids, count: rows.length, calories: draftTotal(rows).calories } })
}

/** Take back exactly the entries one "Logged" card added. */
export async function undoLogged(messageId: string): Promise<boolean> {
  const message = await db.chat.get(messageId)
  if (!message?.logged || message.logged.undone) return false
  await db.entries.bulkDelete(message.logged.entryIds)
  await db.chat.update(messageId, { logged: { ...message.logged, undone: true } })
  return true
}

/** The newest log today that hasn't been taken back. */
async function lastLogged(): Promise<ChatMessage | undefined> {
  return (await messagesFor(todayStr())).reverse().find((m) => m.logged && !m.logged.undone)
}

async function undoLast(): Promise<void> {
  const last = await lastLogged()
  if (!last?.id) {
    await say("There's nothing to take back today.")
    return
  }
  await undoLogged(last.id)
  await say(`Done. I took back the ${last.logged!.count === 1 ? 'food' : `${last.logged!.count} foods`} logged to ${mealName(last.logged!.meal)} (${num(last.logged!.calories)} cal).`)
}

// ---------- Answers that need no AI ----------

const LOCAL = {
  undo: /^(undo|undo (that|it)|take (that|it) back|oops,? undo)[.!]?$/i,
  log: /^(log it|log this|log that|save it|yes,? log it|yes,? log)[.!]?$/i,
  left: /^(what'?s|what is|how much is)? ?(left|remaining)( today)?\??$|^what'?s left today\??$/i,
  today: /^(show|show me) (today|my day|what i ate( today)?)[.!]?$/i,
}

export const isLocalCommand = (text: string): boolean => Object.values(LOCAL).some((r) => r.test(text.trim()))

/** "Log my usual breakfast": the saved meal for this meal, as a draft, without the AI. */
async function usualDraft(meal: Meal): Promise<boolean> {
  const meals = await db.meals.toArray()
  const usual = meals.find((m) => m.name.toLowerCase().includes(meal)) ?? meals.find((m) => m.meal === meal)
  if (!usual) {
    await say(`You don't have a saved ${meal} yet. Tell me what you had, and once it's logged you can save it as a meal from the three dots on Today.`)
    return true
  }
  const rows = mealRows(usual)
  await newDraft(rows, meal, undefined, `Your usual: ${usual.name}.`, true)
  return true
}

// ---------- Sending a message ----------

/** A small copy of a photo to show in the chat and send again with corrections. */
export async function preparePhoto(file: Blob): Promise<{ upload: UploadImage; preview: string }> {
  const upload = await downscaleImage(file)
  return { upload, preview: `data:${upload.mediaType};base64,${upload.data}` }
}

const fromPreview = (preview?: string): UploadImage | undefined => {
  const m = preview?.match(/^data:(image\/jpeg);base64,(.+)$/)
  return m ? { mediaType: 'image/jpeg', data: m[2] } : undefined
}

/** The open draft as the AI sees it: what it said, and the food and numbers the app worked out for each row. */
const draftForAi = (rows: DraftRow[]) =>
  rows.map(({ name, amount, unit, grams, food, macros }) => ({ name, amount, unit, grams, ...(food && { food }), ...(macros && { calories: macros.calories, protein: macros.protein }) }))

/** How many of the family's foods the AI is told about, most used first. */
const FOODS_FOR_AI = 120

/**
 * The family's foods and recipes, with my serving of each, and the pairs I often log together, so the AI uses my
 * own foods and my servings (asked for Dec 4 2026). Only names and serving sizes: never the diary or anything else.
 */
async function myFoodsForAi(): Promise<{ myFoods: { name: string; serving: string; calories: number }[]; pairs: string[] }> {
  const now = Date.now()
  const foods = (await allFoods().catch(() => [] as Food[]))
    .filter(familyKeeps)
    .sort((a, b) => frecency(b, now) - frecency(a, now) || Number(b.source === 'recipe') - Number(a.source === 'recipe') || a.name.localeCompare(b.name))
    .slice(0, FOODS_FOR_AI)
  const myFoods = foods.map((f) => {
    const g = round1(usualGrams(f))
    return { name: f.brand ? `${f.name} (${f.brand})` : f.name, serving: `${g} g`, calories: scale(f.per100g, g).calories }
  })
  const pairs = ((await suggestions().catch(() => undefined))?.shortcuts ?? []).filter((s) => s.foods?.length === 2).map((s) => s.name)
  return { myFoods, pairs }
}

/**
 * Everything typed or sent goes through here. Quick commands run on the phone; anything else goes to the AI with the
 * open draft and its photo. If the AI can't be reached, a friendly message is shown and the draft stays as it was.
 */
export async function send(text: string, photo?: { upload: UploadImage; preview: string }): Promise<void> {
  const words = text.trim().slice(0, MAX_CHAT_TEXT)
  if (!words && !photo) return
  await add({ from: 'me', text: words || undefined, photo: photo?.preview })
  const draft = await openDraft()

  if (!photo) {
    if (LOCAL.undo.test(words)) return undoLast()
    if (LOCAL.left.test(words)) return void (await say(`You have ${leftWords(await dayLeft())}.`))
    if (LOCAL.today.test(words)) return void (await add({ from: 'app', today: true }))
    if (LOCAL.log.test(words)) {
      if (draft?.id) await logDraft(draft.id)
      else await say("There's no draft to log right now. Tell me what you ate first.")
      return
    }
    const pills = await pillWords(words)
    if (pills) return void (await say(pills))
    const usual = words.match(/^log my usual (breakfast|lunch|dinner|snack)\b/i)
    if (usual) return void (await usualDraft(usual[1].toLowerCase() as Meal))
  }

  // A new photo starts a new plate; otherwise the open draft and its photo go along, to be changed.
  const image = photo?.upload ?? (draft ? fromPreview(draft.draft!.photo) : undefined)
  let answer: ChatAnswer
  try {
    const mine = await myFoodsForAi()
    answer = await workerFetch<ChatAnswer>('/ai/chat', { message: words, draft: photo || !draft ? [] : draftForAi(draft.draft!.rows), ...mine, ...(image && { image }) })
  } catch (e) {
    const { title, detail } = explainProblem(e)
    await say(`${title}. ${detail}${draft ? ' Your draft is still here.' : ''}`)
    return
  }
  if (answer.intent === 'undo') return undoLast()
  if (answer.intent === 'log') {
    if (draft?.id) await logDraft(draft.id)
    else await say("There's no draft to log right now.")
    return
  }
  if (answer.intent !== 'draft' || !answer.items?.length) {
    if (answer.intent === 'draft' && draft) {
      // Everything was removed.
      await newDraft([], draft.draft!.meal, draft.draft!.photo, answer.reply || 'The draft is empty now.')
      return
    }
    await say(answer.reply || "I didn't catch a food in that. Tell me what you ate, or send a photo.")
    return
  }
  // Rows the AI sent back unchanged stay exactly as they were; only new or changed ones are worked out again.
  const beforeRows = photo ? [] : (draft?.draft!.rows ?? [])
  for (const w of wordsTurnedDown(words)) refusedWords.add(w)
  const pairs = await pairFoods(answer.items, words)
  // A row with a food the person just turned down is worked out again, even when the AI sent it back unchanged.
  const keeps = (b: DraftRow): boolean => !turnedDownFor(b.name, b.food ?? b.name)
  const rows = (
    await Promise.all(
      answer.items.map(async (item, i): Promise<DraftRow[]> => {
        const same = beforeRows.find((b) => sameItem(b, item))
        if (same && keeps(same)) return [{ ...same }]
        const before = beforeRows.find((b) => b.name.toLowerCase() === item.name.toLowerCase())
        const pair = pairs.get(i)
        // A usual brand I saved wins over a guess from what I often eat together.
        const brand = pair && (await usualBrandFood(item.name, words || undefined).catch(() => undefined))
        if (pair && !brand && !refused(item.name, pair)) return [rowWithFood(item, pair, tagsFor(pair), words, before, !!photo)]
        return rowsFor(item, words, before, !!photo)
      }),
    )
  ).flat()
  const missing = rows.filter((r) => !r.macros).map((r) => r.name)
  const estimated = rows.filter((r) => r.estimate).map((r) => r.name)
  const note =
    (estimated.length ? ` ${estimated.join(', ')} ${estimated.length === 1 ? 'is' : 'are'} an AI estimate.` : '') +
    (missing.length ? ` I couldn't get numbers for ${missing.join(', ')} yet. Tap ${missing.length === 1 ? 'it' : 'each one'} to pick a food or type the numbers.` : '')
  const fresh = !!photo || !draft
  await newDraft(rows, fresh ? mealForNow() : draft.draft!.meal, photo?.preview ?? draft?.draft!.photo, `${answer.reply || 'Here is your draft.'}${note}`, fresh)
}

// ---------- Scans from the + menu ----------

/** A barcode or label food, as a draft at its usual amount: checked and logged like a typed food. */
export async function scannedDraft(food: Food, how: 'barcode' | 'label'): Promise<void> {
  await add({ from: 'me', text: how === 'barcode' ? 'Scanned a barcode' : 'Scanned a label' })
  const grams = round1(usualGrams(food))
  const row = rowWithFood({ name: food.name, amount: grams, unit: 'g', grams }, food)
  await newDraft([row], mealForNow(), undefined, `Found ${row.food}. Check the amount, then log it.`, true)
}

/** A barcode that isn't in the databases, or a label that couldn't be read: said in the chat, with other ways to try. */
export async function scanMissed(how: 'barcode' | 'label', barcode?: string): Promise<void> {
  if (how === 'barcode') await add({ from: 'app', text: `I couldn't find barcode ${barcode} in the food databases. Want to try a photo of the food instead, or scan its label?`, offer: { photo: true, label: true, barcode } })
  else await add({ from: 'app', text: "I couldn't read that label. Want to try a photo of the food instead?", offer: { photo: true } })
}

/** Change the draft by hand (Edit): new amounts in grams, or foods taken off. Shown as a new draft. */
export async function editDraft(messageId: string, grams: (number | null)[], meal: Meal): Promise<void> {
  const message = await db.chat.get(messageId)
  const draft = message?.draft
  if (!draft || draft.status !== 'open') return
  const foods = await db.foods.bulkGet(draft.rows.map((r) => r.foodId ?? ''))
  const rows = draft.rows.flatMap((r, i): DraftRow[] => {
    const g = grams[i]
    if (g === null) return []
    if (g === undefined || g === r.grams) return [r]
    const food = foods[i]
    const per100g = food?.per100g ?? (r.macros && r.grams > 0 ? { calories: (r.macros.calories * 100) / r.grams, protein: (r.macros.protein * 100) / r.grams, carbs: (r.macros.carbs * 100) / r.grams, fat: (r.macros.fat * 100) / r.grams } : undefined)
    return [{ ...r, amount: g, unit: 'g', grams: g, ...(per100g && { macros: scale(per100g, g) }) }]
  })
  await newDraft(rows, meal, draft.photo, 'Changed it.')
}

export type { ChatDraft }

/** Which meal the draft goes to, changed on its card. */
export async function setDraftMeal(messageId: string, meal: Meal): Promise<void> {
  const message = await db.chat.get(messageId)
  if (message?.draft?.status === 'open') await db.chat.update(messageId, { draft: { ...message.draft, meal } })
}

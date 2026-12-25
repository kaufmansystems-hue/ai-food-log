import type { FoodItem, FrontData, IngredientItem, LabelData } from './validate.ts'
import type { UsdaFood } from './routes/usda.ts'

interface MockFood {
  name: string
  /** grams of one typical unit */
  unit: number
  per100g: [kcal: number, protein: number, carbs: number, fat: number]
  micros?: UsdaFood['per100g']['micros']
  /** The name the pretend chat AI uses, when it isn't the database name (the real AI words things its own way). */
  said?: string
}

const FOODS: Record<string, MockFood> = {
  egg: { name: 'Egg, whole, cooked', unit: 50, per100g: [155, 13, 1.1, 11] },
  toast: { name: 'Toast, white bread', unit: 30, per100g: [265, 9, 49, 3.2] },
  bread: { name: 'Bread, whole wheat', unit: 35, per100g: [252, 12.5, 43, 3.5] },
  butter: { name: 'Butter', unit: 10, per100g: [717, 0.9, 0.1, 81] },
  coffee: { name: 'Coffee, black', unit: 240, per100g: [1, 0.1, 0, 0] },
  chicken: { name: 'Chicken breast, cooked', unit: 120, per100g: [165, 31, 0, 3.6] },
  rice: { name: 'White rice, cooked', unit: 160, per100g: [130, 2.7, 28, 0.3] },
  banana: { name: 'Banana', unit: 118, per100g: [89, 1.1, 23, 0.3], micros: { magnesium: 27, potassium: 358, calcium: 5, iron: 0.26, zinc: 0.15, folate: 20, vitaminA: 3, vitaminB12: 0, vitaminC: 8.7, vitaminD: 0, vitaminE: 0.1, vitaminK: 0.5 } },
  apple: { name: 'Apple', unit: 180, per100g: [52, 0.3, 14, 0.2] },
  yogurt: { name: 'Greek yogurt, plain', unit: 170, per100g: [59, 10, 3.6, 0.4] },
  oatmeal: { name: 'Oatmeal, cooked', unit: 234, per100g: [71, 2.5, 12, 1.5] },
  milk: { name: 'Milk, 2%', unit: 244, per100g: [50, 3.4, 4.8, 2] },
  salad: { name: 'Mixed green salad', unit: 100, per100g: [20, 1.5, 3.5, 0.3] },
  coleslaw: { name: 'Coleslaw', unit: 100, per100g: [150, 1, 13, 10] },
  pizza: { name: 'Pizza slice, cheese', unit: 107, per100g: [266, 11, 33, 10] },
  chili: { name: 'Beef chili', unit: 250, per100g: [110, 8, 9, 5] },
  granola: { name: 'Granola', unit: 60, per100g: [450, 10, 64, 18] },
  salmon: { name: 'Salmon, cooked', unit: 150, per100g: [206, 22, 0, 12] },
  whey: { name: 'Whey protein powder', unit: 30, per100g: [400, 80, 8, 6] },
  'peanut butter': { name: 'Peanut butter', unit: 32, per100g: [588, 25, 20, 50] },
  ketchup: { name: 'Ketchup', unit: 17, per100g: [101, 1, 27, 0.1] },
  tuna: { name: 'Fish, tuna, light, canned in water, drained solids', unit: 142, per100g: [86, 19.4, 0, 0.96], said: 'Chunk light tuna, canned in water' },
}

/** An amount as typed: "200 g", "6 oz", "half a pound", "200 calories", "30 g protein", "2 cups", "a small", "3". */
function typedAmount(seg: string): { amount: number; unit: string } | undefined {
  const m = seg.match(/^(\d+(?:\.\d+)?|half an?|an?|one|two|three|four|five|six)\s*(g protein|grams? of protein|g of protein|grams?|g|kg|oz|ounces?|lbs?|pounds?|kcal|cals?|calories|ml|cups?|tbsp|tsp|fl oz|small|medium|large|slices?|eggs?|scoops?)?\b/)
  if (!m) return undefined
  const word = m[1]
  const amount = /^half/.test(word) ? 0.5 : NUMBER_WORDS[word] ?? Number(word)
  const raw = m[2] ?? ''
  const unit = /protein/.test(raw) ? 'protein' : /^(kcal|cals?|calories)$/.test(raw) ? 'kcal' : /^grams?$/.test(raw) ? 'g' : /^(ounces?)$/.test(raw) ? 'oz' : /^(lbs?|pounds?)$/.test(raw) ? 'lb' : raw.replace(/s$/, '')
  return unit ? { amount, unit } : undefined
}

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5 }

function toItem(food: MockFood, qty: number): FoodItem {
  const grams = Math.round(food.unit * qty)
  const [kcal, p, c, f] = food.per100g
  const k = grams / 100
  return {
    name: food.name,
    grams,
    calories: Math.round(kcal * k),
    protein: Math.round(p * k * 10) / 10,
    carbs: Math.round(c * k * 10) / 10,
    fat: Math.round(f * k * 10) / 10,
  }
}

export const MOCK_LABEL: LabelData = {
  name: 'Crunchy Granola Bar',
  servingGrams: 40,
  calories: 180,
  protein: 4,
  carbs: 27,
  fat: 7,
  fiber: 2,
  sugar: 10,
  sodium: 95,
  calcium: 20,
  iron: 1.2,
  potassium: 110,
}

export const MOCK_FRONT: FrontData = { name: 'Crunchy Granola Bar', brand: 'Mock Foods' }

export const MOCK_RECIPE: { name: string; servings: number; ingredients: IngredientItem[] } = {
  name: 'Slow Cooker Beef Chili',
  servings: 6,
  ingredients: [
    { text: '1 lb ground beef', name: 'Ground beef, 85% lean', grams: 454, calories: 976, protein: 84.4, carbs: 0, fat: 68.1 },
    { text: '1 can (15 oz) kidney beans', name: 'Kidney beans, canned', grams: 425, calories: 357, protein: 22.1, carbs: 63.8, fat: 1.3 },
    { text: '1 can (14.5 oz) diced tomatoes', name: 'Tomatoes, diced, canned', grams: 411, calories: 82, protein: 3.7, carbs: 17.7, fat: 0.4 },
    { text: '1 large onion, chopped', name: 'Onion', grams: 150, calories: 60, protein: 1.7, carbs: 14, fat: 0.2 },
    { text: '2 tbsp chili powder', name: 'Chili powder', grams: 15, calories: 42, protein: 2, carbs: 7.5, fat: 2.1 },
    { text: '1 tbsp olive oil', name: 'Olive oil', grams: 14, calories: 124, protein: 0, carbs: 0, fat: 14 },
  ],
}

/** Fake USDA search: any mock food whose name or key appears in the query. */
export function mockSearch(query: string): UsdaFood[] {
  const q = query.toLowerCase()
  return Object.entries(FOODS)
    .filter(([key, f]) => q.includes(key) || f.name.toLowerCase().includes(q))
    .map(([key, f], i) => ({
      fdcId: 900000 + i,
      name: f.name,
      servingGrams: f.unit,
      per100g: { calories: f.per100g[0], protein: f.per100g[1], carbs: f.per100g[2], fat: f.per100g[3], ...(f.micros && { micros: f.micros }) },
      ...(key === 'banana' && { gtin: '0000000000017' }),
    }))
}

/** Deterministic fake parser: finds known foods in each comma/"and"-separated segment. */
export function mockParseFood(text: string): FoodItem[] {
  const segments = text.toLowerCase().split(/,|\band\b|\bwith\b|\+|\n/).map((s) => s.trim()).filter(Boolean)
  return segments.map((seg) => {
    const words = seg.split(/\s+/)
    const first = words[0] ?? ''
    const qty = NUMBER_WORDS[first] ?? (Number(first) > 0 && Number(first) < 50 ? Number(first) : 1)
    // The longest name wins, so "peanut butter" isn't read as butter.
    const key = Object.keys(FOODS).sort((a, b) => b.length - a.length).find((k) => seg.includes(k))
    const typed = typedAmount(seg)
    if (key) return { ...toItem(FOODS[key], typed && ['g', 'kg', 'oz', 'lb', 'kcal', 'protein'].includes(typed.unit) ? 1 : qty), ...typed }
    const label = seg.replace(/^\S+\s+/, '') || seg
    return {
      name: label.charAt(0).toUpperCase() + label.slice(1),
      grams: 150,
      calories: 220,
      protein: 9,
      carbs: 25,
      fat: 9,
    }
  })
}

// ---------- Chat: names and amounts only, never calories ----------

export interface ChatItem {
  name: string
  amount: number
  unit: string
  grams: number
  amountGiven?: boolean
}

/** One of the family's foods, as the app tells the AI: its name, the person's serving ("511 g") and its calories. */
export interface MyFood {
  name: string
  serving: string
  calories?: number
}

export interface ChatReply {
  intent: 'draft' | 'log' | 'undo' | 'none'
  items: ChatItem[]
  reply: string
}

const keyFor = (text: string): string | undefined => Object.keys(FOODS).sort((a, b) => b.length - a.length).find((k) => text.includes(k))

const wordsOf = (s: string): string[] => s.toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z']+/).filter(Boolean)

/**
 * One of their own foods named in the words ("two coffees", "electrolyte drink"), by its exact name from their list.
 * Like the real AI once did, the pretend AI turns a count of coffee into cups ("two coffees" as 2 cups, 473 g), and
 * gives a drink a generic 355 g, so the tests prove the app itself uses the person's own servings.
 */
function mineItem(seg: string, mine: MyFood[]): ChatItem | undefined {
  const said = wordsOf(seg)
  const has = (w: string): boolean => said.some((x) => x === w || x === `${w}s` || x === `${w}es`)
  const food = mine.find((f) => !f.name.includes('(') && wordsOf(f.name).every(has))
  if (!food) return undefined
  const first = said.find((w) => !/^(also|and|plus|add|i|had)$/.test(w)) ?? ''
  const count = NUMBER_WORDS[first] ?? (Number(first) > 0 ? Number(first) : undefined)
  const serving = Number(food.serving.replace(/[^\d.]/g, '')) || 100
  if (/coffee/i.test(food.name) && count) return { name: food.name, amount: count, unit: 'cup', grams: Math.round(count * 236.6) }
  return { name: food.name, amount: count ?? 1, unit: 'serving', grams: /drink/i.test(food.name) ? 355 : Math.round((count ?? 1) * serving), ...(!count && { amountGiven: false }) }
}

/** "2 eggs", "half a cup of rice", "three pieces of bread" as a chat item, or undefined when no known food is in it. */
function chatItem(seg: string, mine: MyFood[] = []): ChatItem | undefined {
  // "2 cups of coffee" says cups, so it isn't a count of their coffee.
  if (!/\bcups?\b/.test(seg)) {
    const own = mineItem(seg, mine)
    if (own) return own
  }
  // A food no database has: the app has to fall back to an AI estimate.
  if (/mystery stew/.test(seg)) return { name: 'Mystery stew', amount: 1, unit: 'serving', grams: 300 }
  // Their own dish ("my chili", "a bowl of the turkey chili"): their words are kept, without "my" or "the".
  const own = seg.replace(/^(also |and |plus |add |i had |had )+/, '').match(/^(?:(a|one|two|\d+) )?(?:(?:bowl|plate|cup|serving|piece)s? of )?(?:my|our|the) ([a-z' ]+)$/)
  if (own) {
    const count = own[1] ? (NUMBER_WORDS[own[1]] ?? Number(own[1])) : 1
    return { name: own[2].trim(), amount: count, unit: 'serving', grams: 250 * count, ...(!own[1] && { amountGiven: false }) }
  }
  const key = keyFor(seg)
  if (!key) return undefined
  const food = { ...FOODS[key], name: FOODS[key].said ?? FOODS[key].name }
  const typed = typedAmount(seg.replace(/^(also |and |plus |add )+/, ''))
  const first = seg.replace(/^(also |and |plus |add )+/, '').split(/\s+/)[0] ?? ''
  const count = NUMBER_WORDS[first] ?? (Number(first) > 0 && Number(first) < 50 ? Number(first) : 1)
  if (typed && ['g', 'kg', 'oz', 'lb'].includes(typed.unit)) return { name: food.name, amount: typed.amount, unit: typed.unit, grams: Math.round(typed.amount * ({ g: 1, kg: 1000, oz: 28.35, lb: 453.6 } as Record<string, number>)[typed.unit]) }
  if (typed?.unit === 'cup') return { name: food.name, amount: typed.amount, unit: 'cup', grams: Math.round(typed.amount * 160) }
  // "ketchup" alone says no amount; "a", "one" or a number does.
  const said = first in NUMBER_WORDS || Number(first) > 0
  return { name: food.name, amount: count, unit: /piece/.test(seg) ? 'piece' : 'serving', grams: Math.round(food.unit * count), ...(!said && { amountGiven: false }) }
}

/** What a photo of a plate shows, in the pretend AI: always the same plate. */
const PHOTO: ChatItem[] = [
  { name: 'Chicken breast, cooked', amount: 150, unit: 'g', grams: 150 },
  { name: 'White rice, cooked', amount: 1, unit: 'cup', grams: 160 },
  { name: 'Mixed green salad', amount: 1, unit: 'serving', grams: 100 },
  { name: 'Coffee, black', amount: 1, unit: 'serving', grams: 240 },
]

/** The pretend AI for chat: understands the kinds of message the app's tests send. */
export function mockChat(message: string, draft: ChatItem[], photo: boolean, mine: MyFood[] = []): ChatReply {
  const m = message.toLowerCase().trim()
  if (/^(log it|save it|log this|yes,? log it)\b/.test(m)) return { intent: 'log', items: draft, reply: 'Logging it.' }
  if (/\b(undo|take (that|it) back)\b/.test(m)) return { intent: 'undo', items: draft, reply: 'Taking that back.' }
  if (draft.length) {
    let items = draft.map((i) => ({ ...i }))
    const remove = m.match(/\bremove (?:the )?([a-z ]+?)\s*$/)
    if (remove) {
      const word = remove[1].trim()
      return { intent: 'draft', items: items.filter((i) => !i.name.toLowerCase().includes(word)), reply: `Removed the ${word}.` }
    }
    const swap = m.match(/(?:that'?s|it'?s|thats|its) not (?:an? )?([a-z ]+?),? (?:it'?s|its) (?:an? )?([a-z ]+)$/)
    if (swap) {
      const [, was, now] = swap
      const food = FOODS[keyFor(now) ?? '']
      items = items.map((i) => (i.name.toLowerCase().includes(was.trim()) ? { ...i, name: food?.name ?? now.trim().replace(/^./, (c) => c.toUpperCase()) } : i))
      return { intent: 'draft', items, reply: `Got it, ${now.trim()}.` }
    }
    // "no, it was the Greek yogurt": the item for that food takes the words they said.
    const was = m.match(/^no,? (?:it was|it's|its|i had) (?:the |my )?([a-z' ]+)$/)
    if (was) {
      const words = was[1].trim()
      const key = keyFor(words)
      const i = items.findIndex((x) => key && x.name.toLowerCase().includes(key))
      if (i >= 0) return { intent: 'draft', items: items.map((x, k) => (k === i ? { ...x, name: words.replace(/^./, (c) => c.toUpperCase()) } : x)), reply: `Got it, ${words}.` }
    }
    // "I didn't say hummus": like the real AI once did, it says sorry and sends the draft back unchanged.
    if (/\bi didn'?t say\b|\bit still shows\b/.test(m)) return { intent: 'draft', items, reply: "Sorry about that, I've fixed it." }
    if (/(doesn'?t|does not) look right|look again|check (the|that) photo/.test(m)) {
      // Looking at the photo again: the salad turns out to be coleslaw.
      return { intent: 'draft', items: photo ? items.map((i) => (/salad/i.test(i.name) ? { ...i, name: 'Coleslaw' } : i)) : items, reply: 'I looked again.' }
    }
    // "coffee, two servings": a new count for one item. Like the real AI did, the grams are left as they were.
    const servings = m.match(/^([a-z ]+?),? (a|one|two|three|four|\d+) servings?$/)
    if (servings) {
      const word = servings[1].trim()
      const n = NUMBER_WORDS[servings[2]] ?? Number(servings[2])
      return { intent: 'draft', items: items.map((i) => (i.name.toLowerCase().includes(word) ? { ...i, amount: n, unit: 'serving' } : i)), reply: `Changed it to ${servings[2]} servings.` }
    }
    // "double the coffee", "multiply it by 2", "I had 2 of those": the amount times that, the unit kept.
    const times = m.match(/^double (?:it|that|the ([a-z ]+))$|multiply (?:it |that |the ([a-z ]+?) )?by (\d+)|i had (two|three|\d+) of (?:those|them|that)/)
    if (times) {
      const factor = times[3] ? Number(times[3]) : times[4] ? (NUMBER_WORDS[times[4]] ?? Number(times[4])) : 2
      const word = (times[1] ?? times[2] ?? '').trim()
      const target = word ? items.findIndex((i) => i.name.toLowerCase().includes(word)) : 0
      return { intent: 'draft', items: items.map((i, k) => (k === target ? { ...i, amount: i.amount * factor, grams: i.grams * factor } : i)), reply: 'Done, I multiplied it.' }
    }
    const more = m.match(/^(?:the )?([a-z ]+?) (?:is|was) more like (.+)$/)
    if (more) {
      const word = more[1].trim()
      const changed = chatItem(`${more[2]} ${word}`)
      items = items.map((i) => (i.name.toLowerCase().includes(word) && changed ? { ...i, amount: changed.amount, unit: changed.unit, grams: changed.grams } : i))
      return { intent: 'draft', items, reply: 'Changed it.' }
    }
    const added = m.split(/,|\band\b|\bwith\b/).map((x) => chatItem(x.trim(), mine)).filter((x): x is ChatItem => !!x)
    if (added.length) return { intent: 'draft', items: [...items, ...added], reply: 'Added.' }
    return { intent: 'none', items: draft, reply: "I'm not sure what to change. Try \"remove the coffee\" or \"the rice is more like half a cup\"." }
  }
  if (photo && !m) return { intent: 'draft', items: PHOTO.map((i) => ({ ...i })), reply: 'Here is what I see.' }
  const items = m.split(/,|\band\b|\bwith\b|\+/).map((x) => chatItem(x.trim(), mine)).filter((x): x is ChatItem => !!x)
  if (photo && !items.length) return { intent: 'draft', items: PHOTO.map((i) => ({ ...i })), reply: 'Here is what I see.' }
  if (items.length) return { intent: 'draft', items, reply: 'Here is your draft.' }
  return { intent: 'none', items: [], reply: 'Tell me what you ate, or send a photo of your plate.' }
}


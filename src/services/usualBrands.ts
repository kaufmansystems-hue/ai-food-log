/**
 * Usual brands: the food I normally mean by a general word. "Bread" is my usual whole wheat bread, "eggs" are large
 * eggs. Learned only when I ask (the Settings button, or Review on the monthly card), never in the background.
 *
 * Learning counts and groups my last month of food in the app's own code. Only a short summary (the general words
 * and the names of the foods under each, with how often) goes to the AI, to tidy the names and join groups that are
 * the same food ("PB" and "peanut butter"). If the AI can't be reached, the app's own grouping is used.
 *
 * Each person has their own, kept with their private settings, so they sync only to their own devices.
 */
import { db, getSettings, saveSettings, type AssumedUsual, type Entry, type Food, type UsualBrand } from './db.ts'
import { workerFetch } from './ai.ts'
import { foodById } from './myFoods.ts'
import { sizeCount, sizesOf } from './sizes.ts'

const DAY = 86_400_000
/** What "the last month" means for learning. */
export const LEARN_DAYS = 31
/** Eaten at least this often to count as usual. */
const MIN_TIMES = 3
/** Two foods picked about equally: the second is at least this share of the first. */
const ABOUT_EQUAL = 0.75

/** General foods, longest first so "peanut butter" wins over "butter". Plurals are handled when matching. */
const GENERAL = [
  'peanut butter', 'almond butter', 'cream cheese', 'cottage cheese', 'sour cream', 'ice cream', 'english muffin', 'protein bar',
  'protein shake', 'protein powder', 'hot dog', 'orange juice', 'apple juice', 'sparkling water', 'hot sauce', 'olive oil',
  'bread', 'bagel', 'tortilla', 'wrap', 'pita', 'roll', 'bun', 'croissant', 'muffin', 'waffle', 'pancake', 'cracker', 'chip', 'pretzel',
  'yogurt', 'yoghurt', 'kefir', 'egg', 'milk', 'creamer', 'cheese', 'butter', 'cereal', 'granola', 'oatmeal', 'oat',
  'coffee', 'tea', 'juice', 'soda', 'pizza', 'pasta', 'noodle', 'rice', 'chicken', 'turkey', 'ham', 'bacon', 'sausage',
  'tuna', 'salmon', 'beef', 'burger', 'apple', 'banana', 'orange', 'berry', 'strawberry', 'blueberry', 'grape', 'hummus', 'jam', 'jelly', 'honey',
  'ketchup', 'mayo', 'mayonnaise', 'mustard', 'dressing', 'salsa', 'soup', 'chocolate', 'cookie', 'almond', 'peanut', 'cashew', 'walnut',
  'whey', 'pb', 'bar', 'salad', 'water',
]

/** Words, lower case, without plural endings, so "Eggs" and "egg" match. */
export function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/'s$/, ''))
    .map((w) => (/(ies)$/.test(w) && w.length > 4 ? `${w.slice(0, -3)}y` : /(ches|shes|oes)$/.test(w) ? w.slice(0, -2) : w.length > 3 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w))
}

const has = (all: string[], part: string[]): number => {
  for (let i = 0; i + part.length <= all.length; i++) if (part.every((p, k) => all[i + k] === p)) return i
  return -1
}

/** The general food a name is, such as "bread" for "Bread, whole wheat" or "Dave's Killer Bread". */
export function generalKey(name: string): string | undefined {
  const w = words(name.split(',')[0] ?? name)
  const all = words(name)
  return GENERAL.find((g) => has(w, words(g)) >= 0) ?? GENERAL.find((g) => has(all, words(g)) >= 0)
}

/** "2 slices", "2 large eggs", "1 cup", or "64 g" when no size fits. */
export function amountWords(food: Pick<Food, 'name' | 'servings'>, grams: number): string {
  for (const s of sizesOf(food)) {
    const c = sizeCount(s.label)
    const one = s.grams / c
    const n = grams / one
    const whole = Math.round(n * 2) / 2
    if (whole >= 0.5 && whole <= 8 && Math.abs(n - whole) / whole < 0.08) {
      const rest = s.label.replace(/^(\d+(?:\.\d+)?|\d+\/\d+|½|¼|¾)\s*/, '')
      const plural = whole > 1 && !/s$/.test(rest) && !/^(tbsp|tsp|oz|fl oz|g|kg|ml|l|lb)\b/i.test(rest) ? rest.replace(/^(.*?)(\b\w+)(,.*)?$/, (_, a, b, c = '') => `${a}${b}s${c}`) : rest
      return `${whole === 0.5 ? '½' : whole} ${plural}`.trim()
    }
  }
  return `${Math.round(grams)} g`
}

const foodName = (f: Pick<Food, 'name' | 'brand'>): string => (f.brand ? `${f.name} (${f.brand})` : f.name)
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

interface Tally {
  id: string
  name: string
  count: number
  lastAt: number
  grams: number[]
}

/** What one refresh found: usuals that would change (or are new), and those that stay the same. */
export interface Proposal {
  changed: { next: UsualBrand; was?: UsualBrand }[]
  same: UsualBrand[]
}

/** The AI's tidy-up: a nicer name for each group, and groups that are the same food joined. */
async function tidy(groups: Map<string, Map<string, Tally>>): Promise<{ label: string; keys: string[] }[]> {
  const summary = [...groups].map(([key, foods]) => ({
    key,
    foods: [...foods.values()].sort((a, b) => b.count - a.count).slice(0, 5).map((f) => ({ name: f.name, count: f.count })),
  }))
  if (!summary.length) return []
  try {
    return (await workerFetch<{ groups: { label: string; keys: string[] }[] }>('/ai/usual-brands', { groups: summary })).groups
  } catch {
    return summary.map((g) => ({ label: g.key.charAt(0).toUpperCase() + g.key.slice(1), keys: [g.key] }))
  }
}

/** Looks back through my last month of food and works out my usual brands. Nothing is saved until I review it. */
export async function learnUsualBrands(now = Date.now()): Promise<Proposal> {
  const from = new Date(now - LEARN_DAYS * DAY).toLocaleDateString('en-CA')
  const entries: Entry[] = (await db.entries.where('date').aboveOrEqual(from).toArray()).filter((e) => !e.pending && e.grams > 0)
  const groups = new Map<string, Map<string, Tally>>()
  for (const e of entries) {
    const key = generalKey(e.name)
    if (!key) continue
    const id = e.foodId ?? `name:${e.name.toLowerCase()}`
    const g = groups.get(key) ?? new Map<string, Tally>()
    const t = g.get(id) ?? { id, name: e.name, count: 0, lastAt: 0, grams: [] }
    t.count++
    t.lastAt = Math.max(t.lastAt, e.createdAt)
    t.grams.push(e.grams)
    g.set(id, t)
    groups.set(key, g)
  }
  // Only groups eaten more than once are worth sending (two small groups may join into one), and only a few foods of each.
  for (const [key, g] of groups) if ([...g.values()].reduce((n, t) => n + t.count, 0) < 2) groups.delete(key)
  // The longest list goes no further than the Worker accepts.
  for (const key of [...groups.keys()].slice(60)) groups.delete(key)

  const learned: UsualBrand[] = []
  for (const { label, keys } of await tidy(groups)) {
    const merged = new Map<string, Tally>()
    for (const k of keys)
      for (const t of groups.get(k)?.values() ?? []) {
        const m = merged.get(t.id)
        merged.set(t.id, m ? { ...m, count: m.count + t.count, lastAt: Math.max(m.lastAt, t.lastAt), grams: [...m.grams, ...t.grams] } : { ...t })
      }
    // Only real foods can be assumed: ones with a saved food behind them.
    const ranked = [...merged.values()].filter((t) => !t.id.startsWith('name:')).sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
    let [usual, other] = ranked
    if (!usual || usual.count < MIN_TIMES) continue
    const tie = other && other.count >= MIN_TIMES && other.count >= usual.count * ABOUT_EQUAL
    if (tie && other.lastAt > usual.lastAt) [usual, other] = [other, usual]
    const food = await foodById(usual.id)
    if (!food) continue
    const grams = Math.round(median(usual.grams) * 10) / 10
    const second = tie ? await foodById(other.id) : undefined
    learned.push({
      key: keys[0],
      label,
      ...(keys.length > 1 && { aliases: keys.slice(1) }),
      foodId: usual.id,
      food: foodName(food),
      grams,
      amount: amountWords(food, grams),
      ...(second?.id && { second: { foodId: second.id, food: foodName(second) } }),
      count: usual.count,
    })
  }
  return compare((await getSettings()).usualBrands ?? [], learned)
}

const keysOf = (b: UsualBrand): string[] => [b.key, ...(b.aliases ?? [])]
const sameFood = (a: UsualBrand, b: UsualBrand): boolean => keysOf(a).some((k) => keysOf(b).includes(k))

/** What changed from the usuals I have: new ones and different foods are "changed"; everything else stays. */
export function compare(mine: UsualBrand[], learned: UsualBrand[]): Proposal {
  const changed: Proposal['changed'] = []
  const same: UsualBrand[] = []
  for (const next of learned) {
    const was = mine.find((m) => sameFood(m, next))
    if (!was) changed.push({ next })
    else if (was.foodId !== next.foodId) changed.push({ next, was })
    // Same food: a typical amount I set by hand stays; otherwise the new starting guess is used.
    else same.push(was.byHand ? { ...was, second: next.second ?? was.second } : { ...next, label: was.label, aliases: was.aliases })
  }
  for (const m of mine) if (!learned.some((l) => sameFood(l, m))) same.push(m)
  return { changed, same }
}

/** A change from a review starts accepted, unless it would replace one I set by hand. */
export const startsAccepted = (c: Proposal['changed'][number]): boolean => !c.was?.byHand

/** Saves a review: the accepted changes, everything that stayed, and the old one wherever a change was undone. */
export async function saveReview(p: Proposal, accepted: boolean[], now = Date.now()): Promise<void> {
  const kept = p.changed.flatMap((c, i) => (accepted[i] ? [c.next] : c.was ? [c.was] : []))
  await saveSettings({ usualBrands: [...kept, ...p.same], usualBrandsReviewedAt: now, usualBrandsLater: undefined })
}

/** Saves my list as edited by hand. */
export const saveUsualBrands = (list: UsualBrand[]): Promise<void> => saveSettings({ usualBrands: list })

// ---------- Using them ----------

/** Words that don't make a food more specific. */
const COUNT = /^(\d+(\.\d+)?|½|¼|¾|one|two|three|four|five|six|half|couple|few|more|another|extra|no|it|wa|was|ate|eat|just|also|add|plus|then|for|at|on|in|to|large|big|small|medium|bowl|cup|glass|slice|piece|serving|container|tub|scoop)$/
const FILLER = new Set(['a', 'an', 'the', 'some', 'my', 'of', 'piece', 'slice', 'serving', 'bowl', 'cup', 'glass', 'plain', 'regular', 'usual', 'and', 'with', 'i', 'had'])

/**
 * The usual brand a food name means, when it's vague. "Bread" is vague. "Rye bread" is not, because I said "rye".
 * The AI sometimes adds its own words ("Bread, whole wheat" for "bread"): words I never said don't count as specific.
 */
export function usualFor(name: string, said: string | undefined, list: UsualBrand[]): UsualBrand | undefined {
  const n = words(name)
  const spoken = said === undefined ? undefined : new Set(words(said))
  for (const b of list) {
    for (const k of keysOf(b)) {
      const kw = words(k)
      const at = has(n, kw)
      if (at < 0) continue
      if (spoken && !kw.every((w) => spoken.has(w))) continue
      // "Rye bread" is specific even if the AI left "rye" out of its name: look at the word I said just before it.
      if (said !== undefined) {
        const sw = words(said)
        const at2 = has(sw, kw)
        const before = at2 > 0 ? sw[at2 - 1] : undefined
        if (before && !FILLER.has(before) && !COUNT.test(before)) continue
      }
      const rest = n.filter((w, i) => (i < at || i >= at + kw.length) && !FILLER.has(w))
      const specific = spoken ? rest.some((w) => spoken.has(w)) : rest.length > 0
      if (!specific) return b
    }
  }
  return undefined
}

/** My usual brand for a vague name, with its food, when Usual brands is on. */
export async function usualBrandFood(name: string, said?: string): Promise<{ brand: UsualBrand; food: Food } | undefined> {
  const s = await getSettings()
  if (s.usualBrandsOff || !s.usualBrands?.length) return undefined
  const brand = usualFor(name, said, s.usualBrands)
  const food = brand && (await foodById(brand.foodId))
  return brand && food ? { brand, food } : undefined
}

export const assumedOf = (b: UsualBrand, amount = b.amount): AssumedUsual => ({ label: b.label, food: b.food, amount, ...(b.second && { second: b.second }) })

/** "Assumed your usual: Whole wheat bread (Dave's), 2 slices" */
export const assumedWords = (a: AssumedUsual): string => `Assumed your usual: ${a.food}, ${a.amount}`

// ---------- The monthly card ----------

/** When the card on Today should show: a month after my last review (or a month after I started logging). */
export async function usualBrandsDue(now = Date.now()): Promise<boolean> {
  const s = await getSettings()
  if (s.usualBrandsOff) return false
  if (s.usualBrandsLater && now < s.usualBrandsLater.until) return false
  const since = s.usualBrandsReviewedAt ?? (await db.entries.orderBy('createdAt').first())?.createdAt
  return since !== undefined && now - since >= 30 * DAY
}

/** Later: back in about 3 days; after the third Later in a row, not until next month. */
export async function usualBrandsLater(now = Date.now()): Promise<void> {
  const count = ((await getSettings()).usualBrandsLater?.count ?? 0) + 1
  const d = new Date(now)
  const nextMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()
  await saveSettings({ usualBrandsLater: count >= 3 ? { until: nextMonth, count: 0 } : { until: now + 3 * DAY, count } })
}

const tokens = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s,]/g, ' ')
    .split(/[\s]+/)
    .map((w) => w.replace(/,/g, ''))
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
    // "potatoes" and "potato", "berries" and "berry" must end up the same word.
    .map((w) => (w.length > 3 && w.endsWith('oe') ? w.slice(0, -1) : w))
    .map((w) => (w.length > 4 && w.endsWith('ie') ? `${w.slice(0, -2)}y` : w))

const head = (s: string): string[] => tokens(s.split(',')[0] ?? s)

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((w) => b.includes(w))

/** 0..1 similarity between two food names. Deliberately strict to avoid wrong matches. */
export function nameScore(a: string, b: string): number {
  const ta = tokens(a)
  const tb = tokens(b)
  if (!ta.length || !tb.length) return 0
  if (same(ta, tb)) return 1
  if (same(head(a), head(b)) || same(head(a), tb) || same(ta, head(b))) return 0.9
  const inter = ta.filter((w) => tb.includes(w)).length
  return inter / (new Set([...ta, ...tb]).size)
}

/** USDA leads some names with a group, like "Fish, salmon" or "Nuts, almonds"; the food is the next part. */
const GROUPS = new Set(['fish', 'nut', 'seed', 'cereal', 'spice', 'crustacean', 'mollusk'])

/** Lower case, without USDA's notes in brackets. "Dry heat" is a way of cooking, not a dry food. */
const plain = (s: string): string =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bdry[- ](heat|roasted)\b/g, ' ')

/**
 * USDA generic names look like "Beans, black, mature seeds, raw": the first part is the food.
 * Matches (0.9) when that food was asked for and every word asked for is somewhere in the name.
 */
export function genericScore(query: string, name: string): number {
  const [first = '', second = ''] = name.split(',')
  const lead = tokens(first)
  const food = lead.every((w) => GROUPS.has(w)) ? tokens(second) : lead
  const tq = tokens(query)
  const all = tokens(plain(name))
  return tq.length > 0 && food.length > 0 && food.every((w) => tq.includes(w)) && tq.every((w) => all.includes(w)) ? 0.9 : 0
}

/*
 * The everyday version of a food. Each rule below pushes a name down unless the words were asked for.
 * Fruit and vegetables are best fresh or raw; only the foods in COOKED_FOODS are normally eaten cooked.
 */
const COOKED_FOODS =
  /(?<!green |snap |string )\bbeans?\b|\b(lentils?|chickpeas?|rice|quinoa|barley|oats?|oatmeal|couscous|bulgur|farro|millet|pasta|spaghetti|macaroni|penne|noodles?|beef|steak|pork|ham|bacon|lamb|veal|chicken|turkey|duck|sausages?|fish|salmon|tuna|cod|tilapia|trout|halibut|shrimp|prawns?|crab|lobster|eggs?|potato(es)?)\b/
const RAW = /\b(raw|uncooked|unprepared|dry|dried)\b/
const COOKED = /\b(cooked|boiled|roasted|baked|grilled|broiled|braised|stewed|steamed|poached|scrambled|fried|microwaved|prepared)\b/

/** A different form of the food. */
const FORMS = [
  /\b(dried|dehydrated|dry)\b/,
  /\bpowder(ed)?\b/,
  /\bjuices?\b/,
  /\b(canned|can|tinned|jarred)\b/,
  /\bfrozen\b/,
  /\b(concentrates?|concentrated)\b/,
  /\b(syrup|sweetened|candied|crystallized)\b/,
  /\b(pickled|fermented)\b/,
  /\b(jam|jelly|preserves|puree|pureed|sauce|nectar)\b/,
  /\b(chips|crisps|flour|puffed|mix|flakes)\b/,
  /\b(babyfood|toddler|strained)\b/,
  // A dip made from the food is not the food: hummus with roasted red pepper is not roasted red peppers.
  /\b(hummus|dips?)\b/,
]

/** Still the food, but not the plain way most people mean it. */
const EXTRAS = [
  /\bfried\b/,
  /\b(breaded|battered|batter|breading)\b/,
  /\b(deli|sliced|lunchmeat|prepackaged|roll)\b/,
  /\b(rotisserie|bbq|barbecue|seasoned|flavou?r|marinated|smoked|cured)\b/,
  /\b(fat-free|low[- ]fat|low sodium|reduced)\b/,
  /\b(tenders|nuggets|stuffed)\b/,
  /\b(restaurant|fast foods?)\b/,
  /\bwith added\b/,
  /\bwith salt\b|\bsalted\b/,
  /\bwithout skin\b|\bpeeled\b/,
  /\b(stewed|braised)\b/,
  /\b(omelet|scrambled|poached)\b/,
  /\b(french fried|fries|mashed|hash|au gratin|scalloped)\b/,
  /\b(overripe|baby)\b/,
]

/** Saying only "rice" or "egg" means the ordinary kind. */
const ORDINARY = [
  { food: /\brice\b/, not: /\b(brown|wild|black|red|glutinous|parboiled|sticky|instant)\b/ },
  { food: /\beggs?\b/, not: /\b(white|yolk|substitute|duck|goose|quail|turkey)\b/ },
  { food: /\bchicken\b/, not: /\bskin\b/ },
  { food: /\bpotato(es)?\b/, not: /, skin\b/ },
]

/** Lower is closer to the everyday version of what was asked for; 0 or 1 is a good fit. */
export function formPenalty(query: string, name: string): number {
  const q = plain(query)
  const n = plain(name)
  const unasked = (word: RegExp): boolean => word.test(n) && !word.test(q)
  let penalty = 10 * FORMS.filter(unasked).length + 2 * EXTRAS.filter(unasked).length
  if (!COOKED_FOODS.test(q)) penalty += unasked(COOKED) ? 5 : 0
  else if (unasked(RAW)) penalty += 10
  else if (!COOKED.test(n)) penalty += 1
  for (const { food, not } of ORDINARY) if (food.test(q) && unasked(not)) penalty += 5
  return penalty
}

export const GOOD_FIT = 1

/** A dish made from the food, not the food itself: hummus with roasted red pepper is never "roasted red peppers". */
export const notTheFood = (query: string, name: string): boolean => /\b(hummus|dips?)\b/i.test(name) && !/\b(hummus|dips?)\b/i.test(query)

/** Fewer words usually means the plain version: "Bananas, raw" over "Bananas, ripe and slightly ripe, raw". */
export const nameLength = (name: string): number => tokens(plain(name)).length

/**
 * The food database ranks "rice" crackers above plain rice, so also ask for the everyday version by name.
 * Nothing extra to ask when the form was already named.
 */
export function everydayQuery(query: string): string | undefined {
  const q = plain(query)
  if ([...FORMS, RAW, COOKED].some((word) => word.test(q))) return undefined
  return `${query.split(',')[0].trim()} ${COOKED_FOODS.test(q) ? 'cooked' : 'raw'}`
}

/** Ignore tiny differences: a few calories either way on black coffee is not a wrong food. */
const SMALL_GAP = 30

/** False when a food's calories are more than double, or under half, the AI's own estimate for that amount. */
export function closeToGuess(caloriesPer100g: number, guess?: { grams: number; calories: number }): boolean {
  if (!guess || guess.grams <= 0 || guess.calories <= 0) return true
  const calories = (caloriesPer100g * guess.grams) / 100
  if (Math.abs(calories - guess.calories) < SMALL_GAP) return true
  return calories <= guess.calories * 2 && calories >= guess.calories / 2
}

export const MATCH_THRESHOLD = 0.6

/** True when every word of the brand appears in what the user typed. */
export function brandNamed(query: string, brand?: string): boolean {
  const tb = brand ? tokens(brand) : []
  const tq = tokens(query)
  return tb.length > 0 && tb.every((w) => tq.includes(w))
}

/**
 * Lower is better. With no brand named: plain USDA foods, then other plain foods,
 * then USDA branded, then Open Food Facts branded (often from other countries).
 */
export function remoteRank(query: string, food: { brand?: string; source: string }): number {
  const usda = food.source === 'usda'
  if (!food.brand || brandNamed(query, food.brand)) return usda ? 0 : 1
  return usda ? 2 : 3
}

// ---- Search that forgives small typos

/** How many letters apart two words are (insert, remove or change one letter, or swap two side by side). */
export function typoDistance(a: string, b: string): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 2) return 3
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  return d[a.length][b.length]
}

/** A small typo is allowed in longer words: one letter from 4 letters, two from 8. Short words must be exact. */
const typosAllowed = (w: string): number => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0)

/** A typed word matches a word in a name: the same, the start of it (while still typing), or one small typo away. */
export function wordMatches(typed: string, word: string): boolean {
  if (typed === word) return true
  if (typed.length >= 3 && word.startsWith(typed)) return true
  return typoDistance(typed, word) <= typosAllowed(typed)
}

/** The words of a name, as matching sees them ("Potatoes" and "potato" are the same word). */
export const nameWords = (name: string): string[] => tokens(plain(name))

/** What a name is a kind of: the last word before any comma. "Turkey chili" is a chili; "Rice pudding" is a pudding. */
export function mainWord(name: string): string | undefined {
  return tokens(plain(name.split(',')[0] ?? name)).at(-1)
}

/** True when every word I typed is in the food's name or brand, allowing a small typo in each. */
export function allWordsIn(query: string, name: string, brand?: string): boolean {
  const typed = tokens(query)
  const have = tokens(`${name} ${brand ?? ''}`)
  return typed.length > 0 && typed.every((t) => have.some((w) => wordMatches(t, w)))
}

/** Everyday food words, so a misspelling can be put right before asking the food databases, which don't forgive typos. */
const FOOD_WORDS = (
  'apple apricot avocado bagel banana bean beef berry blueberry bread broccoli butter cabbage cake carrot cauliflower celery cereal cheese cherry chicken chickpea chocolate ' +
  'coffee cookie corn cracker cream cucumber date egg eggplant fish flour garlic granola grape grapefruit hummus honey jam juice kale ketchup lamb lemon lentil lettuce lime ' +
  'mango melon milk mushroom noodle nut oat oatmeal olive onion orange pancake pasta peach peanut pear pea pepper pickle pineapple pita pizza plum popcorn pork potato ' +
  'pretzel pumpkin quinoa raisin raspberry rice salad salmon salsa sandwich sardine sauce sausage soup spinach squash steak strawberry sugar tahini tea tofu tomato tortilla ' +
  'tuna turkey vanilla vegetable waffle walnut watermelon wheat yogurt zucchini almond cashew pistachio chips schnitzel challah matzo cholent kugel shakshuka falafel ' +
  'couscous bamba bissli'
).split(' ')

/**
 * The same words with likely typos put right, using everyday food words and the names of foods already here.
 * Undefined when nothing needed changing.
 */
export function correctTypos(query: string, known: string[] = []): string | undefined {
  const vocab = [...new Set([...FOOD_WORDS, ...known.flatMap((n) => tokens(n)).filter((w) => w.length >= 4)])]
  let changed = false
  const out = tokens(query).map((w) => {
    if (w.length < 4 || vocab.includes(w)) return w
    const best = vocab.map((v) => ({ v, d: typoDistance(w, v) })).filter((x) => x.d <= typosAllowed(w)).sort((a, b) => a.d - b.d)[0]
    if (!best) return w
    changed = true
    return best.v
  })
  return changed ? out.join(' ') : undefined
}

/**
 * Shorter ways to say a food, for when the full name finds nothing: "chunk light tuna, canned in water" becomes
 * "light tuna, canned in water", then "tuna, canned in water". Words are only taken off the front, where the
 * extra describing words usually are, and at least one word is always left. At most three are tried.
 */
export function simplerNames(name: string): string[] {
  const words = name.trim().split(/\s+/)
  const out: string[] = []
  const add = (ws: string[]): void => {
    const s = ws.join(' ').replace(/^[,\s]+/, '').trim()
    if (/[a-z]{3}/i.test(s) && s.toLowerCase() !== name.trim().toLowerCase() && !out.includes(s)) out.push(s)
  }
  for (let k = 1; k <= 2 && k < words.length; k++) add(words.slice(k))
  const head = name.split(',')[0].trim().split(/\s+/)
  if (name.includes(',') && head.length > 1) add(head.slice(1))
  return out.slice(0, 3)
}

/**
 * The only words a shorter name may leave out: a brand ("Klein's", "Trader Joe's") or a word that doesn't change the
 * food's numbers ("fresh", "organic", "chunk"). Any other word ("honey glazed", "chocolate covered", "fried") can
 * change the food, so the shorter name isn't used and the AI estimates the whole name instead (the owner, Dec 16 2026:
 * "honey glazed peanuts" became plain raw peanuts).
 */
const HARMLESS =
  /^(fresh|organic|natural|all|plain|regular|original|classic|homemade|home|made|store|bought|brand|premium|select|choice|fancy|chunk|chunks|large|small|medium|big|jumbo|mini|sliced|chopped|diced|cubed|shredded|grated|minced|halved|pieces|piece|a|an|the|of|my|some|bowl|plate|cup|serving|kosher|grade|local|farm|style|type|bag|box|can|pack|package)$/

/** A brand word, as the AI writes them: a possessive such as "Klein's". */
const isBrandWord = (word: string): boolean => /'s$/.test(word)

/** The words a shorter name left out, in lower case. */
const droppedWords = (name: string, shorter: string): string[] => {
  const kept = new Set(shorter.toLowerCase().split(/[^a-z']+/))
  return name.toLowerCase().split(/[^a-z']+/).filter((w) => w && !kept.has(w))
}

/** A shorter name is only tried when every word it leaves out is a brand or harmless. */
export const safeShorterNames = (name: string): string[] =>
  simplerNames(name).filter((s) => droppedWords(name, s).every((w) => HARMLESS.test(w) || isBrandWord(w)))

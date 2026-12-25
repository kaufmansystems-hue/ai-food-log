/*
 * The fasting guide's words, as data, so the screens, the search and the tests all read the same text.
 * Written in our own words, based on The Fasting Method. Nothing here is copied from the guides themselves.
 */

export type GuidePageId = 'start' | 'prepare' | 'during' | 'break' | 'fat' | 'eating'

export interface GuideRow {
  id: GuidePageId
  title: string
  detail: string
}

/** The six rows on the Guide list, in order. "During" opens Electrolytes. */
export const GUIDE_ROWS: GuideRow[] = [
  { id: 'start', title: 'Start here', detail: 'New to fasting? Begin with 12–14 hour nights' },
  { id: 'prepare', title: 'Prepare', detail: 'A checklist for the day before' },
  { id: 'during', title: 'During', detail: 'Electrolytes, hunger waves, what each hour does' },
  { id: 'break', title: 'Break your fast', detail: 'Five gentle steps after 24 hours or more' },
  { id: 'fat', title: 'Fat fasting', detail: 'Eat, but keep 80–90% of calories from fat' },
  { id: 'eating', title: 'Eating', detail: 'Plate builder and what to eat, go easy on, skip' },
]

export const GUIDE_TIP = 'Hunger comes in waves and passes. Sip a hot tea or coffee slowly and let it go by.'
export const GUIDE_FOOTER = 'Based on The Fasting Method'
export const GUIDE_SEARCH_HINT = 'Search the guide: salt, coffee, hunger…'

// ---------- Start here ----------

export const START = {
  title: 'Start here',
  intro: 'The easiest way in: a longer break overnight, every night.',
  steps: [
    { title: 'Stop eating after dinner', text: 'The kitchen closes when dinner ends.' },
    { title: 'Go 12–14 hours overnight', text: 'Dinner done at 7 pm means breakfast at 7–9 am.' },
    { title: 'No snacking', text: 'Eat at meals only. Nothing in between.' },
  ],
  drinksTitle: 'What you can drink while fasting',
  drinks: ['Water', 'Sparkling water', 'Water with lemon or cucumber', 'Tea', 'Coffee, a little cream or milk', 'Broth (longer fasts)'],
  hunger: { title: 'When hunger hits', text: 'It comes in waves and passes. Sip a hot tea or coffee slowly.' },
  next: { title: 'When it feels easy', text: 'Move up to a 24-hour fast a few times a week. Plans has them ready.' },
  plansLink: 'See plans ›',
  starter: 'Use the 12:12 starter plan',
}

// ---------- Prepare ----------

export const PREPARE = {
  title: 'Prepare',
  intro: 'A little planning makes the fast much easier. Tick these off the day before.',
  items: [
    { id: 'plan', title: 'Pick your plan', text: 'Set the start and end on the week view' },
    { id: 'busy', title: 'Fast on busy days', text: 'Staying busy makes the hours go faster' },
    { id: 'drinks', title: 'Stock your drinks', text: 'Water, sparkling water, tea, coffee, broth' },
    { id: 'salt', title: 'Have salt and magnesium ready', text: 'For fasts of 24 hours or more' },
    { id: 'lowcarb', title: 'Eat low carb the day before', text: 'The first hours feel easier' },
    { id: 'family', title: 'Tell the family', text: 'So meals and plans fit around it' },
    { id: 'breakmeal', title: 'Plan your break-fast meal', text: 'Buy what the 5 steps need' },
  ],
  breakLink: 'See the break-fast steps',
  remind: 'Remind me the evening before',
  remindLater: 'Reminders arrive with the next app update',
}

// ---------- During: electrolytes ----------

export const DURING = {
  eyebrow: 'During',
  title: 'Electrolytes',
  intro: 'Headache, dizziness, tiredness or cramps in the first week or two usually mean you need more salt.',
  sodium: { title: 'Sodium', tag: 'Main one · 24 h+', text: 'Take some a few times a day on longer fasts.', note: 'Bone or vegetable broth · pinch of salt in water' },
  magnesium: { title: 'Magnesium', kind: 'Citrate or glycinate', notOxide: 'Not oxide: the body absorbs little of it', soak: 'Or an Epsom salt bath or foot soak, about 30 minutes', button: 'Log magnesium' },
  potassium: { title: 'Potassium', text: "Get it from food on eating days. Pills usually aren't needed.", foods: ['Avocado', 'Spinach', 'Mushrooms', 'Salmon', 'Zucchini', 'Cucumber', 'Eggplant', 'Sweet potato'] },
  back: 'Back to my fast',
}

export const FINE_TO_DRINK = 'Fine to drink: water, sparkling water, tea, coffee, broth.'

// ---------- Break your fast ----------

export const BREAK = {
  title: 'Break your fast',
  intro: 'After 24 hours or more, ease back in. Small amounts, in this order, slowly.',
  steps: [
    { id: 'psyllium', title: 'Psyllium husk in water', text: 'Gets the gut moving gently', foods: [{ search: 'psyllium husk', grams: 5 }] },
    { id: 'salad', title: 'Small tomato and cucumber salad', text: 'With olive oil', foods: [{ search: 'tomato', grams: 60 }, { search: 'cucumber', grams: 60 }, { search: 'olive oil', grams: 5 }] },
    { id: 'protein', title: 'Palm-size chicken, turkey or fish', text: '', foods: [{ search: 'chicken breast', grams: 90 }] },
    { id: 'veg', title: 'Cooked vegetables', text: '', foods: [{ search: 'broccoli', grams: 80 }] },
    { id: 'avocado', title: 'Avocado', text: '', foods: [{ search: 'avocado', grams: 50 }] },
  ],
  leaveOutTitle: 'Leave out of the first meal',
  leaveOut: ['Eggs', 'Dairy', 'Nuts', 'Red meat'],
  logNote: 'Logged steps go into your diary as one meal: "Break-fast".',
  mealName: 'Break-fast',
  endAndLog: 'End fast and log this meal',
}

/** Foods the guide says to leave out of the first meal, so they are never suggested for breaking a fast. */
export const NOT_FOR_BREAKING = /\b(eggs?|yog(h)?urts?|greek yog(h)?urt)\b/i

// ---------- Fat fasting ----------

export const FAT = {
  title: 'Fat fasting',
  intro: 'You eat, but almost all of it is fat. A step between normal eating and a full fast.',
  on: 'Fat fast mode is on',
  off: 'Fat fast mode is off',
  onDetail: 'Food dots now use the strict list',
  offDetail: 'Turn it on to use the strict list',
  shareTitle: 'Calories from fat today',
  creamTitle: 'Cream in coffee or tea',
  creamNote: 'The only dairy allowed on a fat fast',
  rulesTitle: 'The rules',
  rules: ['Most of each meal is fat, with a little protein', 'No dairy, apart from the cream above', 'No nuts'],
  footnote: 'The % above is worked out from what you log in your diary today. It shows on Today too while this mode is on.',
}

// ---------- Eating ----------

export type DotKind = 'eat' | 'easy' | 'skip'
export const DOT_WORDS: Record<DotKind, string> = { eat: 'Eat', easy: 'Go easy', skip: 'Skip' }

export interface EatingGroup {
  kind: DotKind
  name: string
  foods: string
}

export const EATING = {
  title: 'Eating',
  plateTitle: 'Build your plate',
  plateVeg: 'Half: vegetables that grow above ground',
  plateProtein: 'Half: protein and natural fat',
  plateButton: 'Pick foods and log this plate',
  dotsTitle: 'Food dots in search',
  dotsDetail: 'Green, amber or red next to each food',
  normal: {
    title: 'Everyday list',
    groups: [
      { kind: 'eat', name: 'Eat', foods: 'Leafy greens and above-ground vegetables · meat, poultry, fish, eggs · olive oil, avocado' },
      { kind: 'easy', name: 'Go easy', foods: 'Full-fat dairy · nuts · berries' },
      { kind: 'skip', name: 'Skip', foods: 'Sugar and sweet drinks · bread, pasta, rice, potatoes · packaged snacks · juice' },
    ] as EatingGroup[],
    footnote: 'The low-carb guides allow dairy and nuts freely; the Quickstart says go easy, so they sit in the middle.',
  },
  fat: {
    title: 'Fat fast list',
    groups: [
      { kind: 'eat', name: 'Eat', foods: 'Avocado, olive oil, coconut oil, olives, fatty fish, a little meat or poultry with its fat' },
      { kind: 'easy', name: 'Go easy', foods: 'Cream, up to 3 tbsp a day · leafy greens and other low-carb vegetables' },
      { kind: 'skip', name: 'Skip for now', foods: 'All other dairy (milk, cheese, yogurt, butter) · all nuts · sugar, bread, pasta, rice, potatoes, fruit' },
    ] as EatingGroup[],
    footnote: 'Strict list from the Fat Fasting guide.',
  },
}

/** The plate builder's choices: a vegetable that grows above ground, and a protein. */
export const PLATE = {
  vegetables: ['Broccoli', 'Spinach', 'Zucchini', 'Cauliflower', 'Green beans', 'Asparagus', 'Mushrooms', 'Salad greens'],
  proteins: ['Chicken breast', 'Salmon', 'Beef steak', 'Turkey', 'Eggs', 'Pork chop'],
  vegGrams: 150,
  proteinGrams: 120,
  mealName: 'Plate',
}

// ---------- Food dots ----------

/**
 * Simple keywords for each list. A food's name is matched word by word (plurals too).
 * The longest matching keyword wins, so "cauliflower rice" beats "rice"; on a tie Skip, then Go easy, then Eat.
 * No match means no dot.
 */
const KEYWORDS: Record<'normal' | 'fat', Record<DotKind, string[]>> = {
  normal: {
    skip: ['sugar', 'soda', 'cola', 'candy', 'cookie', 'cake', 'donut', 'doughnut', 'muffin', 'pastry', 'ice cream', 'bread', 'toast', 'bagel', 'bun', 'roll', 'pasta', 'spaghetti', 'noodle', 'macaroni', 'rice', 'potato', 'sweet potato', 'fries', 'chips', 'crisps', 'cracker', 'pretzel', 'cereal', 'granola', 'juice', 'lemonade', 'sweet tea', 'syrup', 'jam', 'honey', 'chocolate bar', 'snack bar'],
    easy: ['cheese', 'milk', 'yogurt', 'yoghurt', 'cream', 'butter', 'kefir', 'nut', 'almond', 'walnut', 'cashew', 'pecan', 'pistachio', 'peanut', 'hazelnut', 'macadamia', 'berry', 'strawberry', 'blueberry', 'raspberry', 'blackberry'],
    eat: ['spinach', 'lettuce', 'kale', 'arugula', 'salad', 'greens', 'broccoli', 'cauliflower', 'zucchini', 'cucumber', 'tomato', 'bell pepper', 'mushroom', 'asparagus', 'cabbage', 'celery', 'green bean', 'eggplant', 'brussels sprout', 'cauliflower rice', 'zucchini noodle', 'beef', 'steak', 'chicken', 'turkey', 'pork', 'lamb', 'veal', 'fish', 'salmon', 'tuna', 'sardine', 'mackerel', 'cod', 'trout', 'shrimp', 'egg', 'olive oil', 'olive', 'avocado'],
  },
  fat: {
    skip: ['milk', 'cheese', 'yogurt', 'yoghurt', 'butter', 'kefir', 'ice cream', 'nut', 'almond', 'walnut', 'cashew', 'pecan', 'pistachio', 'peanut', 'hazelnut', 'macadamia', 'sugar', 'soda', 'cola', 'candy', 'cookie', 'cake', 'donut', 'muffin', 'bread', 'toast', 'bagel', 'bun', 'pasta', 'spaghetti', 'noodle', 'rice', 'potato', 'fries', 'chips', 'cracker', 'cereal', 'granola', 'juice', 'fruit', 'apple', 'banana', 'orange', 'grape', 'pear', 'peach', 'mango', 'pineapple', 'melon', 'berry', 'strawberry', 'blueberry', 'raspberry', 'honey', 'jam', 'syrup'],
    easy: ['cream', 'spinach', 'lettuce', 'kale', 'arugula', 'salad', 'greens', 'broccoli', 'cauliflower', 'zucchini', 'cucumber', 'asparagus', 'cabbage', 'celery', 'green bean', 'mushroom', 'bell pepper', 'tomato', 'eggplant', 'cauliflower rice', 'zucchini noodle'],
    eat: ['avocado', 'olive oil', 'coconut oil', 'olive', 'salmon', 'sardine', 'mackerel', 'herring', 'anchovy', 'trout', 'fish', 'beef', 'steak', 'pork', 'lamb', 'chicken', 'turkey', 'duck', 'bacon'],
  },
}

const nameWords = (s: string): string[] =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z]+/)
    .filter(Boolean)

/** "eggs" is "egg", "berries" is "berry", "tomatoes" is "tomato". */
const sameWord = (word: string, key: string): boolean =>
  word === key || word === `${key}s` || word === `${key}es` || (key.endsWith('y') && word === `${key.slice(0, -1)}ies`)

function hasKeyword(words: string[], key: string): boolean {
  const k = key.split(' ')
  for (let i = 0; i + k.length <= words.length; i++) if (k.every((part, j) => sameWord(words[i + j], part))) return true
  return false
}

/** The dot for a food in this mode, or null when the name matches nothing. Never a guess. */
export function dotFor(name: string, fatMode: boolean): DotKind | null {
  const words = nameWords(name)
  if (!words.length) return null
  const lists = KEYWORDS[fatMode ? 'fat' : 'normal']
  let best: { kind: DotKind; length: number } | null = null
  for (const kind of ['skip', 'easy', 'eat'] as DotKind[])
    for (const k of lists[kind]) {
      const length = k.split(' ').length
      if (hasKeyword(words, k) && (!best || length > best.length)) best = { kind, length }
    }
  return best?.kind ?? null
}

// ---------- Search ----------

export interface GuideHit {
  id: GuidePageId
  title: string
  /** a few words around the match */
  snippet: string
}

/** Extra words people may search for, so the right page comes first. */
const PAGE_KEYWORDS: Record<GuidePageId, string[]> = {
  start: ['start', 'beginner', 'new', 'overnight', 'snack', 'snacking', '12:12', 'coffee', 'tea', 'hunger', 'drink'],
  prepare: ['prepare', 'checklist', 'day before', 'plan', 'remind', 'reminder', 'busy', 'family'],
  during: ['salt', 'sodium', 'electrolytes', 'magnesium', 'potassium', 'headache', 'cramps', 'dizzy', 'dizziness', 'tired', 'broth', 'pickle', 'epsom'],
  break: ['break', 'breaking', 'refeed', 'first meal', 'psyllium', 'salad', 'eggs', 'dairy', 'nuts', 'red meat'],
  fat: ['fat fast', 'fat fasting', 'cream', 'percent', 'fat'],
  eating: ['eat', 'eating', 'plate', 'vegetables', 'protein', 'dots', 'list', 'skip', 'go easy', 'sugar', 'bread'],
}

/** All the words on each guide page, for searching. */
export function pageText(id: GuidePageId): string {
  const row = GUIDE_ROWS.find((r) => r.id === id)!
  const parts: string[] = [row.title, row.detail]
  if (id === 'start') parts.push(START.intro, ...START.steps.flatMap((s) => [s.title, s.text]), START.drinksTitle, ...START.drinks, START.hunger.title, START.hunger.text, START.next.title, START.next.text)
  if (id === 'prepare') parts.push(PREPARE.intro, ...PREPARE.items.flatMap((i) => [i.title, i.text]))
  if (id === 'during')
    parts.push(DURING.title, DURING.intro, ...Object.values(DURING.sodium), ...Object.values(DURING.magnesium), DURING.potassium.title, DURING.potassium.text, ...DURING.potassium.foods, FINE_TO_DRINK, GUIDE_TIP)
  if (id === 'break') parts.push(BREAK.intro, ...BREAK.steps.flatMap((s) => [s.title, s.text]), BREAK.leaveOutTitle, ...BREAK.leaveOut, BREAK.logNote)
  if (id === 'fat') parts.push(FAT.intro, FAT.shareTitle, FAT.creamTitle, FAT.creamNote, ...FAT.rules, FAT.footnote)
  if (id === 'eating') parts.push(EATING.plateTitle, EATING.plateVeg, EATING.plateProtein, ...[EATING.normal, EATING.fat].flatMap((l) => [l.title, ...l.groups.flatMap((g) => [g.name, g.foods]), l.footnote]), EATING.dotsTitle, EATING.dotsDetail)
  return parts.filter(Boolean).join(' · ')
}

/** Guide pages that match the words, best first. "salt" finds Electrolytes. */
export function searchGuide(query: string): GuideHit[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const words = q.split(/\s+/).filter(Boolean)
  const hits: (GuideHit & { score: number })[] = []
  for (const row of GUIDE_ROWS) {
    const text = pageText(row.id)
    const lower = text.toLowerCase()
    if (!words.every((w) => lower.includes(w) || PAGE_KEYWORDS[row.id].some((k) => k.includes(w)))) continue
    let score = 0
    for (const w of words) {
      if (PAGE_KEYWORDS[row.id].some((k) => k === w || k.split(' ').includes(w))) score += 10
      if (row.title.toLowerCase().includes(w)) score += 5
      score += lower.split(w).length - 1
    }
    const at = lower.indexOf(words[0])
    const snippet = at < 0 ? row.detail : `${at > 30 ? '…' : ''}${text.slice(Math.max(0, at - 30), at + 60).trim()}${at + 60 < text.length ? '…' : ''}`
    hits.push({ id: row.id, title: row.id === 'during' ? 'Electrolytes' : row.title, snippet, score })
  }
  return hits.sort((a, b) => b.score - a.score).map(({ score: _s, ...h }) => h)
}

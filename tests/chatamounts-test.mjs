// Chat amounts (Dec 4 2026): "two coffees" means two of MY coffees, not 2 cups. Changing servings changes the grams
// and calories with it. "Double it" works. My foods and the pairs I log together come before any database. Picking
// the food a row already has makes no "Changed to" message. "Recipe not finished" is explained and changes no numbers.
// Made-up data and a pretend AI only. The pretend AI still says "2 cups" for "two coffees", as the real one did, so
// these checks prove the app itself gets it right.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'
import { startWorker, SECRET } from './mf.mjs'

const w = await startWorker(8799)
const { send, ev, shot, click, byAria, check, finish } = await openChrome(9435, S + '/shots-chatamounts')

await send('Network.enable')
await send('Network.setBlockedURLs', { urls: ['*openfoodfacts*'] })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__ai=[];const f=window.fetch;window.fetch=(u,o)=>{if(String(u).includes('/ai/'))window.__ai.push(JSON.parse(o?.body||'{}'));return f(u,o)}` })
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.navigate', { url: 'http://localhost:4179/?chat' }); await wait(1500)

const put = (dbName, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const now = Date.now()
await put('food-log-shared', 'device', [{ id: 'main', workerUrl: w.url, appSecret: SECRET }])
await put('food-log-shared', 'foods', [
  // My coffee: a recipe that isn't marked finished, 46 kcal for one 511 g serving.
  { id: 'r-coffee', name: 'Coffee', per100g: { calories: (46 / 511) * 100, protein: (0.6 / 511) * 100, carbs: 1, fat: 0.2 }, defaultServingGrams: 511, source: 'recipe', shared: true, draft: true },
  // My electrolyte drink: 15 kcal for one 59 g serving.
  { id: 'f-drink', name: 'Electrolyte Drink', per100g: { calories: (15 / 59) * 100, protein: 0, carbs: 6, fat: 0 }, defaultServingGrams: 59, source: 'user', shared: true },
  // Another electrolyte drink with the same name, logged more often at every meal, but never with coffee.
  { id: 'f-hydra', name: 'Electrolyte Drink', brand: 'Hydra', per100g: { calories: 40, protein: 0, carbs: 10, fat: 0 }, defaultServingGrams: 355, source: 'user', shared: true },
])
await put('food-log-profile-test', 'habits', [
  { foodId: 'r-coffee', lastUsedAt: now - 864e5, useCount: 12 },
  { foodId: 'f-drink', lastUsedAt: now - 864e5, useCount: 12 },
  { foodId: 'f-hydra', lastUsedAt: now - 6 * 864e5, useCount: 20 },
])
await put('food-log-profile-test', 'settings', [{ id: 'main', calories: 2000, protein: 150, carbs: 200, fat: 60 }])
// Coffee and my drink logged together at every meal on days 1-3 (so "Coffee + Electrolyte Drink" is a pair at any
// time of day); the Hydra drink alone, more often, on days 6-10.
const day = (n) => new Date(now - n * 864e5).toISOString().slice(0, 10)
const meals = ['breakfast', 'lunch', 'dinner', 'snack']
const entry = (id, n, meal, foodId, name, grams, calories) => ({ id, date: day(n), meal, foodId, name, grams, calories, protein: 0, carbs: 0, fat: 0, createdAt: now - n * 864e5 })
await put('food-log-profile-test', 'entries', [
  ...[1, 2, 3].flatMap((n) => meals.flatMap((m) => [entry(`e-c-${n}-${m}`, n, m, 'r-coffee', 'Coffee', 511, 46), entry(`e-d-${n}-${m}`, n, m, 'f-drink', 'Electrolyte Drink', 59, 15)])),
  ...[6, 7, 8, 9, 10].flatMap((n) => meals.map((m) => entry(`e-h-${n}-${m}`, n, m, 'f-hydra', 'Electrolyte Drink', 355, 142))),
])
await send('Page.reload'); await wait(1800)

const say = async (words, ms = 2500) => { await byAria('Message', words); await click('Send'); await wait(ms) }
const lastDraft = () => ev(`(()=>{const s=[...document.querySelectorAll('section[aria-label="Draft"]')].at(-1);if(!s)return null;const rows=[...s.querySelectorAll('li')].map(r=>[...r.children].map(c=>c.innerText.trim()));return {text:s.innerText,rows,total:s.innerText.match(/Total\\s+([\\d,]+) calories/)?.[1]}})()`)
const rowOf = (d, name) => d?.rows.find((r) => r[0].startsWith(name))
const drafts = () => ev(`document.querySelectorAll('section[aria-label="Draft"]').length`)
const logAndUndo = async () => { await say('log it', 1200); await say('take that back', 1200) }

// ---- "Two coffees and electrolyte drink": two of my coffees, my drink, the pair I log together
await say('Two coffees and electrolyte drink')
let d = await lastDraft()
let coffee = rowOf(d, 'Coffee')
let drink = rowOf(d, 'Electrolyte Drink')
check('"two coffees" is 2 of my servings: 1,022 g and 92 kcal, not 2 cups', /2 servings, 1,022 g/.test(coffee?.[0]) && coffee?.[1] === '92' && !/cup/.test(coffee?.[0]), JSON.stringify(coffee))
check('"electrolyte drink" is my usual drink, 59 g and 15 kcal, not a generic 355 g', /59 g/.test(drink?.[0]) && drink?.[1] === '15', JSON.stringify(drink))
check('the pair I log together wins over a drink with the same name I log more often', !/Hydra/.test(d?.text), d?.text)
check('"two coffees and electrolyte drink" is 107 kcal in all', d?.total === '107', d?.total)
await shot('1-two-coffees')
await logAndUndo()

// ---- Cups only when I say cups; then "coffee, two servings" changes the grams and calories too
await say('2 cups of coffee')
d = await lastDraft()
coffee = rowOf(d, 'Coffee')
check('"2 cups of coffee" said cups, so it is 2 cups: 473 g and 43 kcal', /2 cups, 473 g/.test(coffee?.[0]) && coffee?.[1] === '43', JSON.stringify(coffee))
await say('coffee, two servings')
d = await lastDraft()
coffee = rowOf(d, 'Coffee')
check('"coffee, two servings" is 2 servings, 1,022 g and 92 kcal: the label, grams and calories agree', /2 servings, 1,022 g/.test(coffee?.[0]) && coffee?.[1] === '92' && d?.total === '92', JSON.stringify(coffee))
await shot('2-two-servings')
await logAndUndo()

// ---- "Double the coffee", "multiply by 2", "I had 2 of those"
await say('a coffee')
d = await lastDraft()
coffee = rowOf(d, 'Coffee')
check('"a coffee" is one of my servings: 511 g and 46 kcal, its saved calories (not finished or not)', /1 serving, 511 g/.test(coffee?.[0]) && coffee?.[1] === '46', JSON.stringify(coffee))
check('"Recipe not finished" is explained on the draft, and says it changes no numbers', await ev(`!!document.querySelector('[data-testid="unfinished-note"]') && /saved calories per serving are used/.test(document.querySelector('[data-testid="unfinished-note"]').innerText)`))
await say('double the coffee')
d = await lastDraft()
coffee = rowOf(d, 'Coffee')
check('"double the coffee" is 2 servings: 1,022 g and 92 kcal', /2 servings, 1,022 g/.test(coffee?.[0]) && coffee?.[1] === '92', JSON.stringify(coffee))
await say('multiply by 2')
d = await lastDraft()
coffee = rowOf(d, 'Coffee')
check('"multiply by 2" makes it 4 servings: 2,044 g and 184 kcal', /4 servings, 2,044 g/.test(coffee?.[0]) && coffee?.[1] === '184', JSON.stringify(coffee))
await logAndUndo()
await say('a coffee')
await say('I had 2 of those')
d = await lastDraft()
coffee = rowOf(d, 'Coffee')
check('"I had 2 of those" makes it 2 servings: 92 kcal', /2 servings, 1,022 g/.test(coffee?.[0]) && coffee?.[1] === '92', JSON.stringify(coffee))

// ---- Picking the food a row already has changes nothing: no new draft, no "Changed to Coffee."
const before = await drafts()
await click('Change Coffee'); await wait(800)
await ev(`[...document.querySelectorAll('ul[aria-label="Matching foods"] button')].find(b=>/^Coffee/.test(b.innerText.trim()))?.click()`); await wait(1000)
check('picking the same food again makes no new draft and no "Changed to" message', (await drafts()) === before && !(await ev(`document.body.innerText.includes('Changed to Coffee')`)), String(await drafts()))
await shot('3-same-food')

// ---- What the AI was shown: my foods with my servings, the pair, and the draft's numbers; never my diary
const asks = JSON.parse(await ev('JSON.stringify(window.__ai)'))
const first = asks[0] ?? {}
check('the AI is shown my foods with my serving sizes', (first.myFoods ?? []).some((f) => f.name === 'Coffee' && f.serving === '511 g') && (first.myFoods ?? []).some((f) => f.name === 'Electrolyte Drink' && f.serving === '59 g'), JSON.stringify(first.myFoods))
check('the AI is shown the pair I log together', (first.pairs ?? []).some((p) => /Coffee/.test(p) && /Electrolyte Drink/.test(p)), JSON.stringify(first.pairs))
check('the AI is shown the draft with its numbers', asks.some((a) => (a.draft ?? []).some((r) => r.food === 'Coffee' && typeof r.calories === 'number')), JSON.stringify(asks.map((a) => a.draft)))
check('the AI is never sent my diary', !JSON.stringify(asks).includes('e-c-1') && !JSON.stringify(asks).includes('createdAt'))

await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(500)
check('desktop: nothing runs off the side', await ev('document.documentElement.scrollWidth <= innerWidth'))
await shot('4-desktop')
w.stop()
finish()

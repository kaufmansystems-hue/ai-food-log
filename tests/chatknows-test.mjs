// The chat knows what I most likely mean (the owner asked, Dec 2026): my recipes, the foods I log, my saved meals and what I
// have at this time of day come before any food database. The diary and saved meals are read on the phone only.
// Made-up data and a pretend AI only.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'
import { startWorker, SECRET } from './mf.mjs'
import { mockChat } from '../worker/src/mock.ts'

const w = await startWorker(8799)
const { send, ev, shot, click, byAria, text, check, finish } = await openChrome(9435, S + '/shots-chatknows')

check('the worker side: "my chili" keeps their own words, without "my"', mockChat('my chili', [], false).items[0]?.name === 'chili')

await send('Network.enable')
await send('Network.setBlockedURLs', { urls: ['*openfoodfacts*'] })
// Keep what goes to the AI, to check nothing personal is in it.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__ai=[];const f=window.fetch;window.fetch=(u,o)=>{if(String(u).includes('/ai/'))window.__ai.push(JSON.parse(o?.body||'{}'));return f(u,o)}` })
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.navigate', { url: 'http://localhost:4179/?chat' }); await wait(1500)

const put = (dbName, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const now = Date.now()
await put('food-log-shared', 'device', [{ id: 'main', workerUrl: w.url, appSecret: SECRET }])
await put('food-log-shared', 'foods', [
  // A family recipe nobody has logged yet. The pretend USDA has "Beef chili" too.
  { id: 'r-chili', name: 'Turkey chili', per100g: { calories: 120, protein: 11, carbs: 9, fat: 4 }, defaultServingGrams: 300, source: 'recipe', shared: true },
  // My own oatmeal, logged often, usually 300 g. The pretend USDA has "Oatmeal, cooked".
  { id: 'f-my-oats', name: "Alex's oatmeal", per100g: { calories: 90, protein: 4, carbs: 15, fat: 2 }, defaultServingGrams: 250, source: 'user', shared: true },
  // Two yogurts I log: the Greek one more often overall, the vanilla one at this time of day.
  { id: 'f-greek', name: 'Greek yogurt, plain', per100g: { calories: 59, protein: 10, carbs: 3.6, fat: 0.4 }, defaultServingGrams: 170, source: 'user', shared: true },
  { id: 'f-vanilla', name: 'Vanilla yogurt', per100g: { calories: 95, protein: 4, carbs: 15, fat: 2 }, defaultServingGrams: 150, source: 'user', shared: true },
  // An unfinished recipe (as from Cronometer, with an ingredient not linked), and a family food nobody has logged yet.
  { id: 'r-lentil', name: "Mom's lentil soup", per100g: { calories: 80, protein: 6, carbs: 12, fat: 1 }, defaultServingGrams: 350, source: 'recipe', shared: true, draft: true },
  { id: 'f-cornbread', name: "Grandma's cornbread", per100g: { calories: 290, protein: 8, carbs: 50, fat: 6 }, defaultServingGrams: 60, source: 'user', shared: true },
  // Rice pudding is not rice.
  { id: 'f-pudding', name: 'Rice pudding', per100g: { calories: 130, protein: 3, carbs: 22, fat: 3 }, defaultServingGrams: 150, source: 'user', shared: true },
])
await put('food-log-profile-test', 'habits', [
  { foodId: 'f-my-oats', lastUsedAt: now - 864e5, useCount: 6, usualGrams: 300 },
  { foodId: 'f-greek', lastUsedAt: now - 864e5, useCount: 10 },
  { foodId: 'f-vanilla', lastUsedAt: now - 2 * 864e5, useCount: 3 },
  { foodId: 'f-pudding', lastUsedAt: now - 864e5, useCount: 5 },
])
await put('food-log-profile-test', 'settings', [{ id: 'main', calories: 2000, protein: 150, carbs: 200, fat: 60 }])
await put('food-log-profile-test', 'meals', [
  { id: 'm-protein', name: 'Protein breakfast', meal: 'breakfast', createdAt: now, items: [{ name: 'Eggs, scrambled', grams: 120, calories: 180, protein: 12, carbs: 2, fat: 13 }, { name: 'Cottage cheese', grams: 110, calories: 90, protein: 12, carbs: 4, fat: 2 }] },
])
await send('Page.reload'); await wait(1800)

const say = async (words, ms = 2500) => { await byAria('Message', words); await click('Send'); await wait(ms) }
const lastDraft = () => ev(`(()=>{const s=[...document.querySelectorAll('section[aria-label="Draft"]')].at(-1);return s?{text:s.innerText,rows:s.querySelectorAll('tbody tr').length-1}:null})()`)
const logAndUndo = async () => { await say('log it', 1200); await say('take that back', 1200) }

// ---- A recipe of ours
await say('my chili')
let d = await lastDraft()
check('"my chili" finds our Turkey chili recipe, not the database\'s beef chili', /Turkey chili/.test(d?.text) && !/Beef chili/.test(d?.text), d?.text)
await shot('1-recipe')
// The meal the chat guessed for now, to put the yogurts' history at this time of day.
const slot = (await ev(`[...document.querySelectorAll('section[aria-label="Draft"] select')].at(-1)?.value`)) || 'snack'
const other = slot === 'dinner' ? 'breakfast' : 'dinner'
const day = (n) => new Date(now - n * 864e5).toISOString().slice(0, 10)
await put('food-log-profile-test', 'entries', [
  ...[1, 2, 3].map((n) => ({ id: `e-van-${n}`, date: day(n), meal: slot, foodId: 'f-vanilla', name: 'Vanilla yogurt', grams: 150, calories: 142, protein: 6, carbs: 22, fat: 3, createdAt: now - n * 864e5 })),
  ...[1, 2, 3, 4, 5].map((n) => ({ id: `e-greek-${n}`, date: day(n), meal: other, foodId: 'f-greek', name: 'Greek yogurt, plain', grams: 170, calories: 100, protein: 17, carbs: 6, fat: 1, createdAt: now - n * 864e5 })),
])

// ---- A food I log, with my usual amount
await say('and my oatmeal')
d = await lastDraft()
check('"my oatmeal" finds my own oatmeal, with my usual 300 g', /Alex's oatmeal/.test(d?.text) && /300 g/.test(d?.text) && !/Oatmeal, cooked/.test(d?.text), d?.text)
await logAndUndo()

// ---- What I have at this time of day
await say('my yogurt')
d = await lastDraft()
check('"my yogurt" picks the yogurt I have at this time of day', /Vanilla yogurt/.test(d?.text) && !/Greek/.test(d?.text), d?.text)
await logAndUndo()

// ---- A saved meal by its name
await say('my protein breakfast')
d = await lastDraft()
check('"my protein breakfast" brings in my saved meal\'s foods', d?.rows === 2 && /Eggs, scrambled/.test(d?.text) && /Cottage cheese/.test(d?.text), d?.text)
await shot('2-saved-meal')
await logAndUndo()

// ---- Not too eager
await say('a cup of rice')
d = await lastDraft()
check('plain rice is not my rice pudding', /White rice/.test(d?.text) && !/pudding/i.test(d?.text), d?.text)
await logAndUndo()

// ---- An unfinished recipe, and a family food I have never logged (the owner: "it only knows your usuals")
await say('my lentil soup')
d = await lastDraft()
check('an unfinished recipe is found too, and its row says it is not finished', /Mom's lentil soup/.test(d?.text) && /Recipe not finished/.test(d?.text) && !/AI estimate/.test(d?.text), d?.text)
await shot('2b-unfinished-recipe')
await logAndUndo()
await say('my cornbread')
d = await lastDraft()
check('a family food nobody has logged yet is found, not guessed by the AI', /Grandma's cornbread/.test(d?.text) && !/AI estimate/.test(d?.text), d?.text)
await logAndUndo()

// ---- A food I turn down never comes back (the owner, Dec 15 2026: "I didn't say hummus", and the hummus stayed)
await put('food-log-shared', 'foods', [
  { id: 'f-hummus', name: 'Hummus Roasted Red Pepper', brand: 'Pita Pal', per100g: { calories: 214, protein: 10, carbs: 12, fat: 14 }, defaultServingGrams: 199, source: 'user', shared: true },
  { id: 'f-rrp-soup', name: 'Roasted red pepper soup', per100g: { calories: 60, protein: 1, carbs: 8, fat: 3 }, defaultServingGrams: 250, source: 'user', shared: true },
])
await put('food-log-profile-test', 'habits', [
  { foodId: 'f-hummus', lastUsedAt: now - 864e5, useCount: 4 },
  { foodId: 'f-rrp-soup', lastUsedAt: now - 864e5, useCount: 2 },
])
await send('Page.reload'); await wait(1800)
await say('the roasted red peppers')
d = await lastDraft()
check('roasted red peppers are never the hummus made with them', !/Hummus/i.test(d?.text), d?.text)
const firstPick = /soup/i.test(d?.text)
await say("I didn't say soup")
d = await lastDraft()
check('"I didn\'t say soup" takes the soup away, even when the AI sends the draft back unchanged', firstPick && !/soup/i.test(d?.text) && !/Hummus/i.test(d?.text), d?.text)
await say('it still shows soup')
d = await lastDraft()
check('and it stays away after that', !/soup/i.test(d?.text) && !/Hummus/i.test(d?.text), d?.text)
await shot('2c-turned-down')

// ---- The message box grows as I type (the owner, Dec 15 2026)
const boxHeight = () => ev(`document.querySelector('[aria-label="Message"]').getBoundingClientRect().height`)
const oneLine = await boxHeight()
await byAria('Message', 'two hundred grams of roasted red peppers from the jar, a slice of rye bread with butter, and a big glass of orange juice with ice')
await wait(200)
const grown = await boxHeight()
check('the message box starts one line high and grows with long words', oneLine <= 44 && grown > oneLine + 20, `${oneLine} -> ${grown}`)
await byAria('Message', 'x '.repeat(290))
await wait(200)
check('but stops growing at about five lines', (await boxHeight()) <= 130, String(await boxHeight()))
await shot('2d-message-box')
await byAria('Message', '')
await wait(200)
check('and shrinks back to one line when empty', (await boxHeight()) <= 44, String(await boxHeight()))

// ---- Private stays on the phone
// Since Dec 4 2026 the AI is shown the names and serving sizes of the family's foods (asked for, so "two coffees" means
// two of my coffees). Never the diary, saved meals or history.
const sent = await ev('JSON.stringify(window.__ai)')
const asks = JSON.parse(sent)
// A food with nothing to match is estimated by the AI from its name alone ({text}).
const onlyName = (a) => Object.keys(a).length === 1 && typeof a.text === 'string' && a.text.length < 80
check('only words, the draft, a photo, and food names with servings go to the AI', asks.every((a) => onlyName(a) || Object.keys(a).every((k) => ['message', 'draft', 'image', 'myFoods', 'pairs'].includes(k))), sent.slice(0, 400))
check('the AI is told the family foods by name and serving only', asks.every((a) => (a.myFoods ?? []).every((f) => Object.keys(f).every((k) => ['name', 'serving', 'calories'].includes(k)))))
// What was typed and the draft go to the AI anyway; the food list sent with them must hold nothing else of mine.
const added = JSON.stringify(asks.map(({ myFoods, pairs }) => ({ myFoods, pairs })))
check('nothing from my diary or saved meals went to the AI', !/Protein breakfast|Cottage|Eggs, scrambled|e-van|e-greek|createdAt/i.test(added) && !/createdAt|e-van|e-greek/.test(sent), added.slice(0, 400))

await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(500)
check('desktop: nothing runs off the side', await ev('document.documentElement.scrollWidth <= innerWidth'))
await shot('3-desktop')
w.stop()
finish()

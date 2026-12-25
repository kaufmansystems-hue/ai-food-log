// Changing a family recipe: remove (with Undo), change, swap and add ingredients, servings and cooked weight, finishing a draft,
// who changed it, and logging a recipe changed for this time only. Made-up data on a test profile.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, byAria, text, check, finish } = await openChrome(9415, S + '/shots-recipeedit')
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `const real = window.fetch.bind(window); window.fetch = async (u, o) => { u = String(u); if (/localhost:4179/.test(u)) return real(u, o); return new Response(JSON.stringify({ foods: [], products: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }) }`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)

const get = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;const g=d.transaction(${JSON.stringify(table)}).objectStore(${JSON.stringify(table)}).getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const put = (dbName, table, rows) => ev(`new Promise((res,rej)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;const t=d.transaction(${JSON.stringify(table)},'readwrite');const s=t.objectStore(${JSON.stringify(table)});${JSON.stringify(rows)}.forEach(r=>s.put(r));t.oncomplete=()=>{d.close();res()};t.onerror=()=>rej(t.error)}})`)
const SHARED = 'food-log-shared'
const MINE = 'food-log-profile-test'
const TODAY = await ev(`new Date().toLocaleDateString('en-CA')`)
const now = Date.now()
const food = (id, name, kcal, p, c, f) => ({ id, name, per100g: { calories: kcal, protein: p, carbs: c, fat: f }, defaultServingGrams: 100, source: 'user', shared: true })
await put(SHARED, 'device', [{ id: 'main', people: [{ id: 'test', name: 'Alex', isMain: true }] }])
await put(SHARED, 'foods', [
  food('f-beef', 'Beef', 250, 26, 0, 15), food('f-onion', 'Onion', 40, 1.1, 9, 0.1), food('f-beans', 'Black beans', 132, 8.9, 23.7, 0.5), food('f-tom', 'Tomatoes', 18, 0.9, 3.9, 0.2),
  { id: 'f-chili', name: 'Chili', per100g: { calories: 140, protein: 14, carbs: 1, fat: 8.4 }, defaultServingGrams: 900, source: 'recipe', shared: true, draft: true, imported: 'cronometer' },
])
await put(MINE, 'habits', ['f-beef', 'f-onion', 'f-beans', 'f-tom', 'f-chili'].map((foodId) => ({ foodId, lastUsedAt: now - 864e5, useCount: 2 })))
await put(SHARED, 'recipes', [{ id: 'r-chili', name: 'Chili', servings: 1, foodId: 'f-chili', draft: true, imported: 'cronometer', note: 'A note from the import.', totalGrams: 900, servingGrams: 900, perServing: { calories: 1290, protein: 131.1, carbs: 9, fat: 75.1 },
  ingredients: [{ text: '500 g Beef', name: 'Beef', grams: 500, foodId: 'f-beef' }, { text: '100 g Onion', name: 'Onion', grams: 100, foodId: 'f-onion' }, { text: '300 g Mystery beans', name: 'Mystery beans', grams: 300 }] }])
const earlier = { id: 'e-old', date: TODAY, meal: 'dinner', foodId: 'f-chili', name: 'Chili', grams: 300, calories: 420, protein: 42, carbs: 3, fat: 25.2, createdAt: now - 864e5, time: '18:00' }
await put(MINE, 'entries', [earlier])
await send('Page.reload'); await wait(1300)

const recipe = async () => (await get(SHARED, 'recipes')).find((r) => r.id === 'r-chili')
const chiliFood = async () => (await get(SHARED, 'foods')).find((f) => f.id === 'f-chili')
const entries = () => get(MINE, 'entries')
const amount = (name) => ev(`document.querySelector('input[aria-label="Amount of ${name} in grams"]')?.value`)
const setBox = (sel, v) => ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
const setField = (label, v) => ev(`(()=>{const l=[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}));const i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
/** Click a button in the window on top. */
const clickTop = async (label) => {
  // The window on top sits inside the others, so its buttons have the most windows around them.
  const ok = await ev(`(()=>{const depth=(b)=>{let n=0;for(let e=b;e;e=e.parentElement)if(e.classList?.contains('fixed'))n++;return n};const bs=[...document.querySelectorAll('button')].filter(b=>(b.getAttribute('aria-label')||b.innerText).trim()===${JSON.stringify(label)}).sort((a,b)=>depth(b)-depth(a));const b=bs[0];if(!b||b.disabled)return false;b.click();return true})()`)
  if (!ok) throw new Error('no button on top: ' + label)
  await wait(350)
}
const pickInName = async (search, pick) => {
  await setField('Name', search); await wait(700)
  await ev(`[...document.querySelectorAll('ul[aria-label="Matching foods"] button')].find(b=>b.innerText.includes(${JSON.stringify(pick)}))?.click()`); await wait(300)
}
const totals = () => ev(`document.querySelector('[aria-label="Recipe totals"]')?.innerText`)

// ---- Open the recipe
await click('My Foods'); await byAria('Find your foods, meals, recipes', 'Chili'); await wait(300)
await click('Edit Chili'); await wait(600)
let t = await text()
check('the recipe Edit screen shows every ingredient with its amount', (await amount('Beef')) === '500' && (await amount('Onion')) === '100' && (await amount('Mystery beans')) === '300')
check('a draft says what is missing', t.includes('Draft: pick a food and an amount for every ingredient'))
check('an ingredient with no food is pointed out', t.includes('No food linked'))
check('finishing waits until every ingredient is filled in', await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.includes('Mark this recipe as finished'))?.querySelector('input').disabled`))
check('totals and per-serving show', (await totals())?.includes('Ingredients weigh 900 g') && (await totals()).includes('Per serving (900 g): 1290 kcal'), await totals())

// Remove (with Undo), change, swap, add.
await click('Remove Onion')
check('removing offers Undo', (await text()).includes('Removed Onion') && !(await amount('Onion')))
check('totals follow at once', (await totals())?.includes('Ingredients weigh 800 g'), await totals())
await click('Undo')
check('Undo puts it back', (await amount('Onion')) === '100')
await setBox('input[aria-label="Amount of Beef in grams"]', '400'); await wait(150)
check('changing an amount updates the totals', (await totals())?.includes('Ingredients weigh 800 g') && (await totals()).includes('1040 kcal'), await totals())
await click('Edit Mystery beans'); await wait(400)
await pickInName('Black', 'Black beans')
await clickTop('Save changes')
check('an ingredient can be swapped for a different food', !(await amount('Mystery beans')) && (await amount('Black beans')) === '300')
await click('Add an ingredient'); await wait(400)
await pickInName('Tomat', 'Tomatoes'); await setField('Amount (g)', '200'); await wait(150)
await clickTop('Add ingredient')
check('an ingredient can be added with the same food search', (await amount('Tomatoes')) === '200')
check('totals: weight and whole recipe', (await totals())?.includes('Ingredients weigh 1000 g') && (await totals()).includes('Whole recipe: 1472 kcal'), await totals())

// Servings and cooked weight.
await setField('Servings', '4'); await setField('Cooked weight (g)', '900'); await wait(200)
check('servings and cooked weight set the serving', (await totals())?.includes('cooked 900 g') && (await totals()).includes('Per serving (225 g): 368 kcal'), await totals())
check('now it can be marked finished', !(await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.includes('Mark this recipe as finished'))?.querySelector('input').disabled`)))
await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.includes('Mark this recipe as finished'))?.querySelector('input').click()`); await wait(150)
check('it says recipes are shared and logged food never changes', (await text()).includes('Recipes are shared with the family') && (await text()).includes('Anything already logged keeps its own numbers'))
await shot('01-recipe-phone')
await clickTop('Save changes'); await wait(500)

const r = await recipe()
check('saved: ingredients linked, in grams', r.ingredients.map((i) => `${i.name}:${i.grams}:${i.foodId}`).join() === 'Beef:400:f-beef,Onion:100:f-onion,Black beans:300:f-beans,Tomatoes:200:f-tom', r.ingredients)
check('saved: servings, weights and per serving', r.servings === 4 && r.cookedGrams === 900 && r.totalGrams === 1000 && r.servingGrams === 225 && r.perServing.calories === 368, r)
check('saved: no longer a draft', !r.draft)
check('saved: who changed it', r.updatedBy === 'test' && (await chiliFood()).updatedBy === 'test')
const cf = await chiliFood()
check('the recipe food follows, per 100 g of the cooked dish', cf.per100g.calories === Math.round((1472 / 900) * 1000) / 10 && cf.defaultServingGrams === 225 && !cf.draft, cf)
check('it stays marked as imported', r.imported === 'cronometer' && cf.imported === 'cronometer')
check('nothing already logged changes', JSON.stringify((await entries()).find((e) => e.id === 'e-old')) === JSON.stringify(earlier))

await click('Edit Chili'); await wait(600)
check('it shows who changed it', (await text()).includes('Changed by Alex on'))
await click('Close')

// ---- Logging changed for this time only
const before = JSON.stringify(await recipe())
await ev(`[...document.querySelectorAll('main li')].find(l=>l.innerText.includes('Chili'))?.querySelector('button')?.click()`); await wait(400)
await click('Change ingredients for this time'); await wait(500)
check('the recipe opens for this time only', (await text()).includes("The family's recipe stays the same"))
await click('Remove Tomatoes'); await setField('Servings you ate', '2'); await wait(200)
check('it shows what will be logged', (await ev(`document.querySelector('[aria-label="Total"]')?.innerText`))?.startsWith("You'll log 718 kcal"), await ev(`document.querySelector('[aria-label="Total"]')?.innerText`))
await shot('02-recipe-change-and-log-phone')
await click('Log it'); await wait(500)
const once = (await entries()).find((e) => e.name === 'Chili (changed)')
check('logs the changed recipe', once?.calories === 718 && once.grams === 360 && once.foodId === 'f-chili', once)
check('the saved recipe is not changed', JSON.stringify(await recipe()) === before)
check('Undo is offered', (await text()).includes('Logged Chili (changed)'))
await click('Undo'); await wait(400)
check('Undo takes it out', !(await entries()).some((e) => e.name === 'Chili (changed)'))
await ev(`[...document.querySelectorAll('main li')].find(l=>l.innerText.includes('Chili'))?.querySelector('button')?.click()`); await wait(400)
await click('Log'); await wait(400)
check('plain logging works as before', (await entries()).some((e) => e.name === 'Chili' && e.id !== 'e-old' && e.grams === 225))

// ---- Desktop
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(500)
await click('Edit Chili'); await wait(600)
check('desktop: the recipe Edit screen works', (await amount('Black beans')) === '300' && (await totals())?.includes('Per serving (225 g)'))
await shot('03-recipe-desktop')
await click('Close')

finish()

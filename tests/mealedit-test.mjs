// Adding and removing foods in meals: a saved meal's Edit screen, changing a saved meal just before logging it,
// and adding or removing food in a meal on Today. Made-up data on a test profile.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, byAria, text, check, finish } = await openChrome(9414, S + '/shots-mealedit')
await send('Emulation.setDeviceMetricsOverride', PHONE)
// No food database online: searches find saved foods only.
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `const real = window.fetch.bind(window); window.fetch = async (u, o) => { u = String(u); if (/localhost:4179/.test(u)) return real(u, o); return new Response(JSON.stringify({ foods: [], products: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }) }
  const D=Date;const n=new D();n.setHours(12,30,0,0);const off=n.getTime()-D.now();class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.Date=F;`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)

const get = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;const g=d.transaction(${JSON.stringify(table)}).objectStore(${JSON.stringify(table)}).getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const put = (dbName, table, rows) => ev(`new Promise((res,rej)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;const t=d.transaction(${JSON.stringify(table)},'readwrite');const s=t.objectStore(${JSON.stringify(table)});${JSON.stringify(rows)}.forEach(r=>s.put(r));t.oncomplete=()=>{d.close();res()};t.onerror=()=>rej(t.error)}})`)
const SHARED = 'food-log-shared'
const MINE = 'food-log-profile-test'
const TODAY = await ev(`new Date().toLocaleDateString('en-CA')`)
const now = Date.now()
const food = (id, name, kcal, p, c, f, serving = 100) => ({ id, name, per100g: { calories: kcal, protein: p, carbs: c, fat: f }, defaultServingGrams: serving, source: 'user', shared: true })
await put(SHARED, 'foods', [food('f-oats', 'Rolled oats', 380, 13, 67, 7, 40), food('f-yog', 'Greek yogurt', 60, 10, 4, 0, 170), food('f-berry', 'Blueberries', 57, 0.7, 14, 0.3, 75), food('f-toast', 'Sourdough toast', 270, 9, 51, 2, 60)])
await put(MINE, 'habits', ['f-oats', 'f-yog', 'f-berry', 'f-toast'].map((foodId) => ({ foodId, lastUsedAt: now - 864e5, useCount: 3 })))
const item = (foodId, name, grams, per) => ({ foodId, name, grams, calories: Math.round((per[0] * grams) / 100), protein: Math.round(per[1] * grams) / 100, carbs: Math.round(per[2] * grams) / 100, fat: Math.round(per[3] * grams) / 100 })
const OATS = [380, 13, 67, 7], YOG = [60, 10, 4, 0]
await put(MINE, 'meals', [{ id: 'm-oat', name: 'Oatmeal Breakfast', meal: 'breakfast', items: [item('f-oats', 'Rolled oats', 60, OATS), item('f-yog', 'Greek yogurt', 170, YOG)], createdAt: 1, imported: 'cronometer', importKey: 'cronometer:meal:oatmeal breakfast' }])
// Logged earlier from the meal: it must never change when the meal does.
const earlier = { id: 'e-old', date: TODAY, meal: 'breakfast', foodId: 'f-oats', name: 'Rolled oats', grams: 60, calories: 228, protein: 7.8, carbs: 40.2, fat: 4.2, createdAt: now - 3 * 3600e3, time: '08:00' }
await put(MINE, 'entries', [earlier])
await send('Page.reload'); await wait(1300)
const meal = async () => (await get(MINE, 'meals')).find((m) => m.id === 'm-oat')
const entries = () => get(MINE, 'entries')
const amount = (name) => ev(`document.querySelector('input[aria-label="Amount of ${name} in grams"]')?.value`)
const setAmount = (name, v) => ev(`(()=>{const i=document.querySelector('input[aria-label="Amount of ${name} in grams"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
const total = () => ev(`document.querySelector('[aria-label="Total"]')?.innerText`)
const addFood = async (search, pick, grams) => {
  await click('Add a food'); await wait(300)
  await ev(`(()=>{const l=[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith('Name'));const i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(search)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await wait(700)
  await ev(`[...document.querySelectorAll('ul[aria-label="Matching foods"] button')].find(b=>b.innerText.includes(${JSON.stringify(pick)}))?.click()`); await wait(300)
  await ev(`(()=>{const l=[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith('Amount (g)'));const i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(String(grams))});i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(150)
  await click('Add food')
}

// ---- 1. The saved meal's Edit screen
await click('My Foods'); await byAria('Find your foods, meals, recipes', 'Oatmeal'); await wait(300)
await click('Edit Oatmeal Breakfast'); await wait(400)
let t = await text()
check('every food shows with its amount', t.includes('Rolled oats') && t.includes('Greek yogurt') && (await amount('Rolled oats')) === '60' && (await amount('Greek yogurt')) === '170')
check('the total shows calories and macros', (await total()) === 'Total 330 kcal · P 24.8 · C 47 · F 4.2', await total())
await click('Remove Greek yogurt')
check('removing a food offers Undo', (await text()).includes('Removed Greek yogurt') && !(await amount('Greek yogurt')))
check('the total follows', (await total())?.startsWith('Total 228 kcal'), await total())
await click('Undo')
check('Undo puts it back in its place', (await amount('Greek yogurt')) === '170' && (await ev(`[...document.querySelectorAll('input[aria-label^="Amount of"]')].map(i=>i.getAttribute('aria-label')).join()`)).startsWith('Amount of Rolled oats'))
await setAmount('Rolled oats', '80'); await wait(150)
check('changing an amount updates the total', (await total())?.startsWith(`Total ${304 + 102} kcal`), await total())
await addFood('Blue', 'Blueberries', 75)
check('a food is added with the same search as everywhere', (await amount('Blueberries')) === '75' && (await total())?.startsWith(`Total ${304 + 102 + 43} kcal`), await total())
check('it says saving never changes what was logged', (await text()).includes('Foods you already logged stay as they are'))
await shot('01-edit-meal-phone')
await click('Save changes'); await wait(400)
let m = await meal()
check('saving changes the saved meal', m.items.map((i) => `${i.name}:${i.grams}`).join() === 'Rolled oats:80,Greek yogurt:170,Blueberries:75' && m.items[2].foodId === 'f-berry', m.items)
check('an imported meal stays marked as imported', m.imported === 'cronometer')
check('and nothing already logged changes', JSON.stringify((await entries()).find((e) => e.id === 'e-old')) === JSON.stringify(earlier))

// ---- 2. Changing a saved meal just before logging it
const saved = JSON.stringify(await meal())
await click('Change and log Oatmeal Breakfast'); await wait(400)
check('the meal opens for this time only', (await text()).includes('Change anything for this time only'))
await click('Remove Blueberries'); await setAmount('Greek yogurt', '100'); await wait(150)
await addFood('Sour', 'Sourdough toast', 30)
await shot('02-change-and-log-phone')
await click('Log 3 foods'); await wait(500)
let logged = (await entries()).filter((e) => e.id !== 'e-old')
check('logs the changed foods', logged.map((e) => `${e.name}:${e.grams}`).sort().join() === 'Greek yogurt:100,Rolled oats:80,Sourdough toast:30', logged.map((e) => `${e.name}:${e.grams}`))
check('with numbers for the changed amounts', logged.find((e) => e.name === 'Greek yogurt')?.calories === 60 && logged.find((e) => e.name === 'Sourdough toast')?.calories === 81)
check('the saved meal is not changed', JSON.stringify(await meal()) === saved)
check('Undo is offered', (await text()).includes('Logged Oatmeal Breakfast') && (await ev(`[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Undo')`)))
await click('Undo'); await wait(400)
check('Undo takes it all back out', (await entries()).length === 1)
await click('Log Oatmeal Breakfast'); await wait(500)
check('one tap still logs the meal as saved', (await entries()).filter((e) => e.id !== 'e-old').map((e) => `${e.name}:${e.grams}`).sort().join() === 'Blueberries:75,Greek yogurt:170,Rolled oats:80')
for (const e of (await entries()).filter((x) => x.id !== 'e-old')) await ev(`new Promise((res)=>{const q=indexedDB.open('${MINE}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('entries','readwrite');t.objectStore('entries').delete(${JSON.stringify(e.id)});t.oncomplete=()=>{d.close();res()}}})`)
await click('Today'); await wait(400)
await click('Manage'); await wait(300)
check('Change & log is offered on Today too', (await ev(`!!document.querySelector('button[aria-label="Change and log Oatmeal Breakfast"]')`)))
await click('Close')

// ---- 3. A meal on Today
t = await text()
check('every meal has Add food', ['Breakfast', 'Lunch', 'Dinner', 'Snacks'].every((n) => t.includes(n.toUpperCase()) || t.includes(n)) && (await ev(`['Breakfast','Lunch','Dinner','Snacks'].every(n=>!!document.querySelector('button[aria-label="Add food to '+n+'"]'))`)))
await shot('03-today-phone')
await click('Add food to Breakfast'); await wait(400)
check('the same food search opens, for that meal', (await text()).includes('Add to Breakfast'))
await click('Sourdough toast', false); await wait(400)
check('then the amount, already set for Breakfast', (await ev(`[...document.querySelectorAll('button[aria-pressed=true]')].map(b=>b.innerText.trim().toLowerCase()).join()`)).includes('breakfast') || (await text()).includes('Breakfast'))
await click('Log'); await wait(500)
const toast = (await entries()).find((e) => e.name === 'Sourdough toast')
check('it goes straight into Breakfast', toast?.meal === 'breakfast' && toast.date === TODAY && toast.grams === 60, toast)
check('even though it is lunch time now, at a breakfast time', toast?.time === '07:30', toast?.time)
await click('Add food to Dinner'); await click('Greek yogurt', false); await wait(300); await click('Log'); await wait(400)
check('and into Dinner', (await entries()).find((e) => e.name === 'Greek yogurt')?.meal === 'dinner')
// Remove a food from a meal from its edit screen.
await ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Sourdough toast'))?.click()`); await wait(400)
await click('Remove this food'); await wait(400)
check('a food can be removed from a meal', !(await entries()).some((e) => e.name === 'Sourdough toast'))
check('with Undo', (await text()).includes('Removed Sourdough toast'))
await click('Undo'); await wait(400)
check('Undo brings it back', (await entries()).some((e) => e.name === 'Sourdough toast'))

// ---- Desktop
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(500)
check('desktop: Add food on each meal', await ev(`!!document.querySelector('button[aria-label="Add food to Lunch"]')`))
await ev(`[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Delete Greek yogurt')?.click()`); await wait(400)
check('desktop: Delete still removes a food', !(await entries()).some((e) => e.name === 'Greek yogurt'))
await shot('04-today-desktop')
await click('My Foods'); await byAria('Find your foods, meals, recipes', 'Oatmeal'); await wait(300)
await click('Edit Oatmeal Breakfast'); await wait(400)
check('desktop: the meal editor works', (await amount('Blueberries')) === '75')
await shot('05-edit-meal-desktop')
await click('Close')
await click('Change and log Oatmeal Breakfast'); await wait(400)
await shot('06-change-and-log-desktop')
check('desktop: change and log opens', (await text()).includes('Change anything for this time only'))

finish()

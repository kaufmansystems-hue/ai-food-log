// Ticking several foods on Today: move to another meal, copy to another day, delete with Undo, save as a meal. Phone and desktop.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, text, check, finish } = await openChrome(9418, S + '/shots-select')
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', { source: `const real = window.fetch.bind(window); window.fetch = async (u, o) => /localhost:4179/.test(String(u)) ? real(u, o) : new Response('{"foods":[],"products":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } })` })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const MINE = 'food-log-profile-test'
const get = (table) => ev(`new Promise((res)=>{const q=indexedDB.open('${MINE}');q.onsuccess=()=>{const d=q.result;const g=d.transaction('${table}').objectStore('${table}').getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const put = (table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${MINE}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const TODAY = await ev(`new Date().toLocaleDateString('en-CA')`)
const TOMORROW = await ev(`(()=>{const d=new Date();d.setDate(d.getDate()+1);return d.toLocaleDateString('en-CA')})()`)
const now = Date.now()
const e = (id, name, meal, time, kcal) => ({ id, date: TODAY, meal, name, grams: 100, calories: kcal, protein: 5, carbs: 10, fat: 2, createdAt: now - 3600e3, time })
const seed = [e('e1', 'Oats', 'breakfast', '08:00', 380), e('e2', 'Yogurt', 'breakfast', '08:05', 60), e('e3', 'Sandwich', 'lunch', '12:30', 450), e('e4', 'Apple', 'snack', '16:00', 52)]
await put('entries', seed)
await send('Page.reload'); await wait(1300)
const tick = (name) => ev(`document.querySelector('button[aria-label="Select ${name}"]').click()`)
const byId = async () => Object.fromEntries((await get('entries')).map((x) => [x.id, x]))

check('Today has Select foods under the three dots', await (async () => { await click('More options'); const ok = await ev(`[...document.querySelectorAll('[role=menuitem]')].some(b=>b.innerText.trim()==='Select foods')`); await ev(`document.querySelector('[data-menu-outside]').click()`); await wait(300); return ok })())
await click('Select'); await wait(300)
check('rows become tick boxes', (await ev(`document.querySelectorAll('button[role=checkbox]').length`)) === 4)
await tick('Oats'); await tick('Yogurt'); await wait(200)
check('ticked foods are counted', (await text()).includes('2 foods selected'))
await shot('01-select-phone')

// Move
await click('Move'); await click('Move to Lunch'); await wait(400)
let d = await byId()
check('move to another meal', d.e1.meal === 'lunch' && d.e2.meal === 'lunch' && d.e3.meal === 'lunch')
check('their times stay', d.e1.time === '08:00')
await click('Undo'); await wait(400)
d = await byId()
check('Undo moves them back', d.e1.meal === 'breakfast' && d.e2.meal === 'breakfast')

// Copy to another day
await click('Select'); await tick('Sandwich'); await tick('Apple'); await wait(200)
await click('Copy'); await ev(`(()=>{const i=document.querySelector('input[aria-label="Copy to day"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(TOMORROW)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(150)
await ev(`[...document.querySelectorAll('[aria-label="Selected foods"] button')].find(b=>b.innerText.trim()==='Copy').click()`); await wait(500)
let all = await get('entries')
const copies = all.filter((x) => x.date === TOMORROW)
check('copy to another day', copies.map((x) => x.name).sort().join() === 'Apple,Sandwich' && copies.every((x) => !seed.some((s) => s.id === x.id)), copies)
check('the originals stay', all.filter((x) => x.date === TODAY).length === 4)

// Delete with Undo
await click('Select'); await tick('Oats'); await tick('Apple'); await wait(200)
await ev(`[...document.querySelectorAll('[aria-label="Selected foods"] button')].find(b=>b.innerText.trim()==='Delete').click()`); await wait(500)
d = await byId()
check('delete several', !d.e1 && !d.e4 && (await text()).includes('Deleted 2 foods'))
await click('Undo'); await wait(400)
d = await byId()
const { updatedAt: _a, updatedBy: _b, ...back } = d.e1 ?? {}
check('Undo puts them back exactly', JSON.stringify(back) === JSON.stringify(seed[0]) && !!d.e4, d.e1)

// Save as meal
await click('Select'); await tick('Oats'); await tick('Yogurt'); await wait(200)
await click('Save meal'); await wait(300)
await click('Save meal'); await wait(400)
const meals = await get('meals')
check('save the ticked foods as a new meal', meals.length === 1 && meals[0].items.map((i) => i.name).sort().join() === 'Oats,Yogurt' && meals[0].meal === 'breakfast', meals)

// Desktop, with a mouse
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(400)
await click('Select'); await wait(200)
const box = await ev(`(()=>{const r=document.querySelector('button[aria-label="Select Sandwich"]').getBoundingClientRect();return {x:r.x+30,y:r.y+r.height/2}})()`)
for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 })
await wait(300)
check('desktop: a mouse click ticks a food', (await text()).includes('1 food selected'))
await shot('02-select-desktop')
await click('Done')
check('Done leaves selecting', !(await ev(`!!document.querySelector('button[role=checkbox]')`)))
finish()

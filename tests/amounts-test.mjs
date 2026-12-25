// Exact amounts typed in a meal: weights, calories, protein, volumes, counts and sizes, several in one line.
// The Worker's own test-mode reader stands in for the AI, so the amounts it returns are checked too.
import { PHONE, S, openChrome, wait } from './cdp.mjs'
import { mockParseFood } from '../worker/src/mock.ts'
import { exactGrams } from '../src/services/amounts.ts'

const { send, ev, shot, click, text, check, finish } = await openChrome(9421, S + '/shots-amounts')

// ---- The maths, on its own
const per = (calories, protein) => ({ calories, protein })
check('200 g is exactly 200 g', exactGrams({ amount: 200, unit: 'g' }, per(165, 31), { name: 'Chicken' })?.grams === 200)
check('6 oz is 170.1 g', exactGrams({ amount: 6, unit: 'oz' }, per(206, 22), { name: 'Salmon' })?.grams === 170.1)
check('1 lb is 453.6 g', exactGrams({ amount: 1, unit: 'lb' }, per(250, 26), { name: 'Ground beef' })?.grams === 453.6)
check('half a pound is 226.8 g', exactGrams({ amount: 0.5, unit: 'lb' }, per(250, 26), { name: 'Ground beef' })?.grams === 226.8)
check('200 calories of granola at 450 per 100 g is 44.4 g', exactGrams({ amount: 200, unit: 'kcal' }, per(450, 10), { name: 'Granola' })?.grams === 44.4)
check('30 g protein of whey at 80 per 100 g is 37.5 g', exactGrams({ amount: 30, unit: 'protein' }, per(400, 80), { name: 'Whey' })?.grams === 37.5)
check('2 cups of milk uses the cup size', exactGrams({ amount: 2, unit: 'cup' }, per(50, 3.4), { name: 'Milk, 2%' })?.grams === 488)
check('a small banana', exactGrams({ amount: 1, unit: 'small' }, per(89, 1.1), { name: 'Banana' })?.grams === 101)
check('2 large eggs', exactGrams({ amount: 2, unit: 'large' }, per(155, 13), { name: 'Egg, whole, cooked' })?.grams === 100)
check('2 slices of bread', exactGrams({ amount: 2, unit: 'slice' }, per(252, 12.5), { name: 'Bread, whole wheat' })?.grams === 64)
check('3 eggs', exactGrams({ amount: 3, unit: 'egg' }, per(155, 13), { name: 'Egg, whole, cooked' })?.grams === 150)

// ---- What the AI hands back (the Worker's test mode)
const said = (t) => mockParseFood(t).map((i) => `${i.amount ?? ''}${i.unit ? ' ' + i.unit : ''}`).join(' | ')
check('the reader keeps amounts as typed', said('200 g chicken breast, 150 calories of rice and 2 eggs') === '200 g | 150 kcal | 2 egg', said('200 g chicken breast, 150 calories of rice and 2 eggs'))
check('protein amounts', said('30 g protein of whey') === '30 protein', said('30 g protein of whey'))
check('no amount, no unit', said('a banana') === '', said('a banana'))

// ---- In the app
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `const real = window.fetch.bind(window); window.__said = {};
  window.fetch = async (u, o) => { u = String(u); if (/localhost:4179/.test(u)) return real(u, o);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.includes('/ai/parse-food')) { const t = JSON.parse(o.body).text; const items = window.__said[t] ?? [];
      return new Response(items.map((item) => JSON.stringify({ item })).join(String.fromCharCode(10)) + String.fromCharCode(10) + JSON.stringify({ done: true }) + String.fromCharCode(10), { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }) }
    return J({ foods: [], products: [] }) }`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const put = (dbName, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const now = Date.now()
const food = (id, name, kcal, p, c, f) => ({ id, name, per100g: { calories: kcal, protein: p, carbs: c, fat: f }, defaultServingGrams: 100, source: 'user', shared: true })
await put('food-log-shared', 'foods', [food('f-granola', 'Granola', 450, 10, 64, 18), food('f-crunchy', 'Crunchy granola', 500, 9, 60, 22)])
await put('food-log-profile-test', 'habits', [{ foodId: 'f-granola', lastUsedAt: now - 864e5, useCount: 3 }, { foodId: 'f-crunchy', lastUsedAt: now - 864e5, useCount: 1 }])
await send('Page.reload'); await wait(1300)
const entries = () => ev(`new Promise((res)=>{const q=indexedDB.open('food-log-profile-test');q.onsuccess=()=>{const d=q.result;const g=d.transaction('entries').objectStore('entries').getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const review = async (typed) => {
  await ev(`window.__said[${JSON.stringify(typed)}] = ${JSON.stringify(mockParseFood(typed))}`)
  await ev(`(()=>{const i=document.querySelector('input[placeholder="What did you eat?"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(typed)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await wait(150); await click('Review food →'); await wait(1500)
}
const rows = () => ev(`[...document.querySelectorAll('main li, .fixed li')].map(l=>l.innerText.replace(/\\n+/g,' · ')).join(' || ')`)
const logAll = async () => { await click('✓ Log all foods'); await wait(500) }

await review('200 g chicken breast, 150 calories of rice and 2 eggs')
let r = await rows()
check('several in one line all work', /200 g · Your amount/.test(r) && /150 kcal \(\d+ g\) · Your amount/.test(r) && /2 × 1 large egg \(100 g\)|2 egg/.test(r), r)
check('typed amounts are marked as mine', ((await text()).match(/Your amount/g) ?? []).length === 3)
await logAll()
let e = await entries()
check('the chicken is exactly 200 g', e.find((x) => /chicken/i.test(x.name))?.grams === 200, e.map((x) => `${x.name}:${x.grams}:${x.calories}`))
check('the rice is exactly 150 kcal', e.find((x) => /rice/i.test(x.name))?.calories === 150)

await review('200 calories of granola')
r = await rows()
check('calories: matched to my granola, grams from its calories', r.includes('200 kcal (44 g)') && r.includes('Granola'), r)
await shot('01-typed-amounts')
await ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Granola'))?.click()`); await wait(400)
await ev(`(()=>{const l=[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith('Name'));const i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Crunchy');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(700)
await ev(`[...document.querySelectorAll('ul[aria-label="Matching foods"] button')].find(b=>b.innerText.includes('Crunchy granola'))?.click()`); await wait(300)
await click('Save changes'); await wait(300)
r = await rows()
check('picking a different food keeps my 200 kcal and works out new grams', r.includes('200 kcal (40 g)') && r.includes('Crunchy granola'), r)
await logAll()
check('logged at exactly 200 kcal', (await entries()).find((x) => x.name === 'Crunchy granola')?.calories === 200)

await review('6 oz salmon')
check('6 oz salmon', (await rows()).includes('6 oz (170.1 g)'), await rows())
await click('Back'); await wait(300)
await review('30 g protein of whey')
check('30 g protein of whey', (await rows()).includes('30 g protein (38 g)'), await rows())
await logAll()
check('logged with exactly 30 g protein', (await entries()).find((x) => /whey/i.test(x.name))?.protein === 30)
await review('200 cal peanut butter and a banana')
r = await rows()
check('200 cal peanut butter and a banana', r.includes('200 kcal (34 g)') && /Banana[^|]*118 g/.test(r), r)
await click('Back'); await wait(300)
await review('2 cups of milk')
check('2 cups of milk', (await rows()).includes('2 × 1 cup (488 g)'), await rows())
await click('Back'); await wait(300)

await review('a small banana')
r = await rows()
check('a small banana shows its size', r.includes('1 small banana (101 g)'), r)
check('with small, medium and large one tap away', await ev(`!!document.querySelector('[aria-label="Size of Banana"]')`))
await ev(`[...document.querySelectorAll('[aria-label="Size of Banana"] button')].find(b=>b.innerText.startsWith('large'))?.click()`); await wait(300)
check('switching to large', (await rows()).includes('1 large banana (136 g)'), await rows())
await shot('02-banana-sizes')
await logAll()
check('logged as a large banana', (await entries()).find((x) => x.name === 'Banana')?.grams === 136)
finish()

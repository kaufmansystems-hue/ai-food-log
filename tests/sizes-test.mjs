// Real units and common sizes: the built-in everyday sizes, USDA's portions through the Worker, choosing a size when logging,
// remembering the last unit, and adding a size. Entries always store grams. Made-up data, pretend USDA.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'
import { commonSizes, mainSize, sizeLine } from '../src/services/sizes.ts'
import { portionsOf } from '../worker/src/portions.ts'

const { send, ev, shot, click, byAria, text, check, finish } = await openChrome(9417, S + '/shots-sizes')

// ---- Everyday sizes for the foods the owner named
const want = { 'Bananas, raw': ['1 small banana', 101], 'Apples, raw, with skin': ['1 medium apple', 182], 'Egg, whole, raw, fresh': ['1 large egg', 50], 'Bagels, plain': ['1 medium bagel', 105], 'Avocados, raw, all commercial varieties': ['1 avocado', 136], 'Potatoes, flesh and skin, raw': ['1 medium potato', 213], 'Chicken breast, roasted': ['½ breast', 118], 'Bread, whole-wheat, slice': ['1 slice', 32] }
for (const [name, [label, grams]] of Object.entries(want)) check(`sizes for ${name}`, commonSizes(name).some((s) => s.label === label && s.grams === grams), commonSizes(name))
check('no banana sizes for banana chips', !commonSizes('Banana chips').length)
check('no egg sizes for egg noodles', !commonSizes('Egg noodles').length)
check('the main size is the medium one', mainSize({ name: 'Bananas, raw' })?.label === '1 medium banana')
check('a food with its own sizes shows those first', mainSize({ name: 'Whey', servings: [{ label: '2 scoops', grams: 32.4 }] })?.label === '2 scoops')
check('the line under a name', sizeLine({ name: 'Bananas, raw', per100g: { calories: 89, protein: 1.1, carbs: 23, fat: 0.3 }, source: 'usda' }) === '1 medium banana · 118 g · 105 kcal')

// ---- USDA's portions, read by the Worker
const sr = portionsOf({ foodPortions: [{ amount: 1, modifier: 'small (6" to 6-7/8" long)', gramWeight: 101, measureUnit: { name: 'undetermined' } }, { amount: 1, modifier: 'medium (7" to 7-7/8" long)', gramWeight: 118 }, { amount: 1, modifier: 'cup, mashed', gramWeight: 225 }] })
check('SR Legacy portions become sizes', sr.map((p) => `${p.label}=${p.grams}`).join('|') === '1 small (6" to 6-7/8" long)=101|1 medium (7" to 7-7/8" long)=118|1 cup, mashed=225', sr)
const fd = portionsOf({ foodPortions: [{ portionDescription: '1 large', gramWeight: 50.3, amount: 1 }, { portionDescription: 'Quantity not specified', gramWeight: 0 }] })
check('Foundation portions become sizes', fd.length === 1 && fd[0].label === '1 large' && fd[0].grams === 50.3, fd)

// ---- In the app
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__asked = []; const real = window.fetch.bind(window); window.fetch = async (u, o) => { u = String(u);
    if (/localhost:4179/.test(u)) return real(u, o); window.__asked.push(u);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.includes('/usda/portions')) return J({ portions: [{ label: '1 cup, chopped', grams: 150 }, { label: '1 medium', grams: 123 }] });
    if (u.includes('/usda/search') && /tomato/i.test(u)) return J({ foods: [{ fdcId: 170457, name: 'Tomatoes, red, ripe, raw', per100g: { calories: 18, protein: 0.9, carbs: 3.9, fat: 0.2 } }] });
    return J({ foods: [], products: [] }) }`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const get = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;const g=d.transaction(${JSON.stringify(table)}).objectStore(${JSON.stringify(table)}).getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const put = (dbName, table, rows) => ev(`new Promise((res,rej)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;const t=d.transaction(${JSON.stringify(table)},'readwrite');const s=t.objectStore(${JSON.stringify(table)});${JSON.stringify(rows)}.forEach(r=>s.put(r));t.oncomplete=()=>{d.close();res()};t.onerror=()=>rej(t.error)}})`)
const now = Date.now()
await put('food-log-shared', 'foods', [
  { id: 'f-whey', name: 'Whey', per100g: { calories: 395, protein: 77, carbs: 9, fat: 6 }, defaultServingGrams: 32.4, servings: [{ label: '2 scoops', grams: 32.4 }], source: 'user', shared: true },
  { id: 'f-banana', name: 'Bananas, raw', per100g: { calories: 89, protein: 1.1, carbs: 23, fat: 0.3 }, defaultServingGrams: 118, source: 'usda', shared: true },
  { id: 'f-soup', name: 'Homemade soup', per100g: { calories: 60, protein: 3, carbs: 8, fat: 2 }, defaultServingGrams: 100, source: 'user', shared: true },
])
await put('food-log-profile-test', 'habits', ['f-whey', 'f-banana', 'f-soup'].map((foodId) => ({ foodId, lastUsedAt: now - 864e5, useCount: 2 })))
await send('Page.reload'); await wait(1300)
const entries = () => get('food-log-profile-test', 'entries')
const openFood = async (name) => {
  await click('Today'); await click('Search'); await byAria('Search for a food', name); await wait(500)
  await ev(`[...document.querySelectorAll('main li')].find(l=>l.innerText.includes(${JSON.stringify(name)}))?.querySelector('button')?.click()`); await wait(400)
}
const setUnit = (label) => ev(`(()=>{const s=document.querySelector('select[aria-label="Unit"]');s.value=${JSON.stringify(label)};s.dispatchEvent(new Event('change',{bubbles:true}))})()`)
const setCount = (v) => ev(`(()=>{const i=document.querySelector('input[aria-label^="How many"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)

await click('Today'); await click('Search'); await byAria('Search for a food', 'banana'); await wait(500)
check('search shows the common size under the name', (await text()).includes('1 medium banana · 118 g · 105 kcal'))
await openFood('Bananas, raw')
let t = await text()
check('every size is a quick choice, with grams', t.includes('1 small banana (101 g)') && t.includes('1 medium banana (118 g)') && t.includes('1 large banana (136 g)'))
await click('1 large banana (136 g)'); await wait(200)
check('a quick choice sets the amount', (await text()).includes('= 136 g') && (await text()).includes('121'))
await click('Log'); await wait(400)
check('the entry stores grams', (await entries()).find((e) => e.name === 'Bananas, raw')?.grams === 136)

await openFood('Whey')
await setUnit('2 scoops'); await wait(150); await setCount('2'); await wait(150)
t = await text()
check('a unit from the food\'s own sizes', t.includes('× 2 scoops (32.4 g)') || (await ev(`document.querySelector('select[aria-label="Unit"]').selectedOptions[0].innerText`)).includes('2 scoops (32.4 g)'))
check('shows its gram weight', t.includes('= 64.8 g'), t.slice(0, 400))
await shot('01-units-phone')
await click('Log'); await wait(400)
check('logged as grams underneath', (await entries()).find((e) => e.name === 'Whey')?.grams === 64.8)
const habit = (await get('food-log-profile-test', 'habits')).find((h) => h.foodId === 'f-whey')
check('the unit is remembered for that food', habit?.usualUnit === '2 scoops', habit)
await openFood('Whey')
check('next time it starts in that unit', (await ev(`document.querySelector('select[aria-label="Unit"]').value`)) === '2 scoops')
await click('Close')

// A food with no sizes works in grams, and a size can be added.
await openFood('Homemade soup')
check('no sizes: grams', !(await ev(`!!document.querySelector('select[aria-label="Unit"]')`)) && (await text()).includes('grams'))
await click('+ Add a size'); await wait(200)
await ev(`(()=>{const set=(l,v)=>{const i=[...document.querySelectorAll('label')].find(x=>x.innerText.trim().startsWith(l)).querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}))};set('Size name','1 bowl');set('Grams','250')})()`); await wait(150)
await click('Add'); await wait(400)
check('the new size is saved with the food', JSON.stringify((await get('food-log-shared', 'foods')).find((f) => f.id === 'f-soup')?.servings) === JSON.stringify([{ label: '1 bowl', grams: 250 }]))
check('and used straight away', (await text()).includes('= 250 g'))
await click('Close')

// USDA's own sizes are fetched once a USDA food is used, and saved.
await click('My Foods'); await click('+', false).catch(() => {})
await click('Today'); await wait(300); await click('Add food to Lunch'); await wait(300)
await byAria('Find a food', 'tomato'); await wait(1200)
await ev(`[...document.querySelectorAll('.fixed li button')].find(b=>b.innerText.includes('Tomatoes'))?.click()`); await wait(1200)
const tomato = (await get('food-log-shared', 'foods')).find((f) => f.name === 'Tomatoes, red, ripe, raw')
check('USDA sizes are fetched through the Worker and saved with the food', tomato?.fdcId === 170457 && tomato.servings?.some((s) => s.label === '1 medium' && s.grams === 123) && (await ev('window.__asked')).some((u) => u.includes('/usda/portions?id=170457')), tomato)
check('and offered when logging', (await text()).includes('1 medium (123 g)'))
await click('Close')

await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(300)
await openFood('Whey')
check('desktop: units work', (await ev(`document.querySelector('select[aria-label="Unit"]')?.value`)) === '2 scoops')
await shot('02-units-desktop')
finish()

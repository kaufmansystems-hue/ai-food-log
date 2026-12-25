// Search tags, and the small barcode and label buttons in every food box: a found barcode fills the box, a missing one goes
// to the label scan, a label scan saves the food to the family library and fills the box, and nothing typed is lost.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, byAria, text, check, finish } = await openChrome(9416, S + '/shots-scan')
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `const real = window.fetch.bind(window); window.fetch = async (u, o) => { u = String(u);
    if (/localhost:4179/.test(u)) return real(u, o);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.includes('/api/v2/product/40000001')) return J({ status: 1, product: { code: '40000001', product_name: 'Crunchy granola', brands: 'Hilltop', serving_quantity: 45, nutriments: { 'energy-kcal_100g': 450, proteins_100g: 10, carbohydrates_100g: 60, fat_100g: 18 } } });
    if (u.includes('/api/v2/product/')) return J({ status: 0 });
    return J({ foods: [], products: [] }) }`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const get = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;const g=d.transaction(${JSON.stringify(table)}).objectStore(${JSON.stringify(table)}).getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const put = (dbName, table, rows) => ev(`new Promise((res,rej)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;const t=d.transaction(${JSON.stringify(table)},'readwrite');const s=t.objectStore(${JSON.stringify(table)});${JSON.stringify(rows)}.forEach(r=>s.put(r));t.oncomplete=()=>{d.close();res()};t.onerror=()=>rej(t.error)}})`)
const now = Date.now()
await put('food-log-shared', 'foods', [
  { id: 'f-chili', name: 'Chili', per100g: { calories: 140, protein: 14, carbs: 1, fat: 8 }, defaultServingGrams: 300, source: 'recipe', shared: true },
  { id: 'f-soup', name: 'Chili soup draft', per100g: { calories: 50, protein: 2, carbs: 5, fat: 1 }, defaultServingGrams: 300, source: 'recipe', shared: true, draft: true },
  { id: 'f-rice', name: 'Rice', per100g: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 }, defaultServingGrams: 150, source: 'user', shared: true },
])
await put('food-log-profile-test', 'habits', ['f-chili', 'f-soup', 'f-rice'].map((foodId) => ({ foodId, lastUsedAt: now - 864e5, useCount: 2 })))
await put('food-log-profile-test', 'meals', [{ id: 'm1', name: 'Lunch bowl', meal: 'lunch', items: [{ foodId: 'f-rice', name: 'Rice', grams: 150, calories: 195, protein: 4, carbs: 42, fat: 0.5 }], createdAt: 1 }])
await send('Page.reload'); await wait(1300)
const setField = (label, v) => ev(`(()=>{const l=[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}));const i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
const field = (label) => ev(`[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}))?.querySelector('input')?.value`)
const scanButtons = () => ev(`document.querySelectorAll('button[aria-label="Scan a barcode"]').length + '/' + document.querySelectorAll('button[aria-label="Scan a nutrition label"]').length`)
const clickLast = (aria) => ev(`[...document.querySelectorAll('button[aria-label="${aria}"]')].at(-1).click()`)

// ---- Tags in search
await click('Today'); await click('Search'); await byAria('Search for a food', 'Chili'); await wait(600)
let t = await text()
check('recipes are tagged in search', t.includes('Recipe'))
check('draft recipes are tagged as incomplete', t.includes('Draft – numbers incomplete'))
check('the search box has the two small buttons', (await scanButtons()) === '1/1')
const size = await ev(`(()=>{const b=document.querySelector('button[aria-label="Scan a barcode"]').getBoundingClientRect();const i=document.querySelector('input[aria-label="Search for a food"]').getBoundingClientRect();return {w:b.width,h:b.height,inside:b.right<=i.right&&b.top>=i.top&&b.bottom<=i.bottom}})()`)
check('they are big enough to tap and sit inside the box', size.w >= 44 && size.h >= 44 && size.inside, size)
await shot('01-search-tags')

// ---- Barcode from Search: a found product fills it
await click('Scan a barcode'); await wait(500)
await byAria('Barcode digits', '40000001'); await click('Look up'); await wait(1200)
check('a found barcode opens that food, as picking a result does', (await text()).includes('Crunchy granola'), (await text()).slice(0, 300))
await click('Close')
check('what was typed is still there', (await ev(`document.querySelector('input[aria-label="Search for a food"]').value`)) === 'Chili')

// ---- In a Name box: a meal's Add a food
await click('My Foods'); await byAria('Find your foods, meals, recipes', 'Lunch'); await wait(300)
await click('Edit Lunch bowl'); await wait(300); await click('Add a food'); await wait(300)
check('Name boxes have the two small buttons', (await scanButtons()) === '1/1')
await setField('Amount (g)', '80'); await wait(100)
await clickLast('Scan a barcode'); await wait(500)
await byAria('Barcode digits', '40000001'); await click('Look up'); await wait(1200)
check('a scanned food fills the Name box', (await field('Name')) === 'Crunchy granola (Hilltop)' || (await field('Name'))?.startsWith('Crunchy granola'), await field('Name'))
check('and keeps the amount that was set', (await field('Amount (g)')) === '80' && (await field('Calories')) === '360', [await field('Amount (g)'), await field('Calories')])
await shot('02-name-box-filled')

// A barcode that isn't found goes to the label scan, then back to the same box.
await setField('Name', 'my bar'); await wait(100)
await clickLast('Scan a barcode'); await wait(500)
await byAria('Barcode digits', '99999999'); await click('Look up'); await wait(1200)
check('a missing barcode goes straight to the label scan', (await text()).includes('Not in the food databases'))
await click('Enter values manually'); await wait(300)
await setField('Name', 'Corner shop bar'); await setField('Serving (g)', '40'); await setField('Calories / serving', '200'); await setField('Protein (g)', '5'); await setField('Carbs (g)', '25'); await setField('Fat (g)', '9'); await wait(150)
await click('Save food'); await wait(800)
const bar = (await get('food-log-shared', 'foods')).find((f) => f.name === 'Corner shop bar')
check('the new food is saved to the family library, with its barcode', bar?.barcode === '99999999' && bar.source === 'label', bar)
check('and comes back filled into the same box', (await field('Name'))?.startsWith('Corner shop bar') && (await field('Amount (g)')) === '80', [await field('Name'), await field('Amount (g)')])

// The label button on its own.
await clickLast('Scan a nutrition label'); await wait(500)
check('the label button opens the two-photo label scan', (await text()).includes('Scan a nutrition label') && (await text()).includes('Product front'))
await click('Close'); await wait(300)
check('closing it leaves the box as it was', (await field('Name'))?.startsWith('Corner shop bar'))
await click('Close'); await click('Close')

// ---- The main box and the food picker
await click('Ways to log'); await wait(300)
check('the box for a list has the two small buttons', (await ev(`!!document.querySelector('input[aria-label="What did you eat?"]').parentElement.querySelector('button[aria-label="Scan a nutrition label"]')`)))
await click('Today'); await click('Add food to Lunch'); await wait(300)
check('the food picker has the two small buttons', (await ev(`!!document.querySelector('input[aria-label="Find a food"]').parentElement.querySelector('button[aria-label="Scan a barcode"]')`)))
await click('Close')
await shot('03-today-box')

// ---- Desktop
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(400)
await click('Today'); await click('Search'); await byAria('Search for a food', 'Chili'); await wait(500)
check('desktop: tags and buttons show', (await text()).includes('Draft – numbers incomplete') && (await scanButtons()) === '1/1')
await shot('04-desktop')

finish()

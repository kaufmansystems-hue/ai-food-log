// Food search shows only foods that match what was typed, saves nothing just for being shown, and says plainly when
// nothing is found, with other ways to add the food. The pretend USDA behaves like the real one: asked for "rrrrr raw",
// it returns every raw food in alphabetical order, which is how "Abiyuch, raw" used to appear.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, byAria, text, check, finish } = await openChrome(9424, S + '/shots-search')
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__asked = []; const real = window.fetch.bind(window);
  const F = (fdcId, name, kcal, p, c, f, brand) => ({ fdcId, name, ...(brand && { brand }), per100g: { calories: kcal, protein: p, carbs: c, fat: f } });
  const RAW = [F(1, 'Abiyuch, raw', 69, 1.5, 17.6, 0.1), F(2, 'Acerola, (west indian cherry), raw', 32, 0.4, 7.7, 0.3), F(3, 'Apricots, raw', 48, 1.4, 11, 0.4), F(4, 'Bananas, raw', 89, 1.1, 23, 0.3)];
  window.fetch = async (u, o) => { u = String(u); if (/localhost:4179/.test(u)) return real(u, o);
    window.__asked.push(decodeURIComponent(u));
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const q = decodeURIComponent((u.split('q=')[1] || '').split('&')[0].replace(/\\+/g, ' ')).toLowerCase();
    const soup = { name: 'Lentil soup', grams: 300, calories: 270, protein: 18, carbs: 40, fat: 4 };
    if (u.includes('/ai/parse-food-stream')) return new Response(JSON.stringify({ item: soup }) + String.fromCharCode(10) + JSON.stringify({ done: true }) + String.fromCharCode(10), { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
    if (u.includes('/ai/parse-food')) return J({ items: [soup] });
    if (u.includes('/usda/search')) {
      if (/bananna|chiken|gumbo/.test(q)) return J({ foods: [] });
      if (q.endsWith(' raw')) return J({ foods: q.startsWith('banana') ? [F(4, 'Bananas, raw', 89, 1.1, 23, 0.3)] : RAW });
      if (q.startsWith('chicken')) return J({ foods: [F(10, 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', 165, 31, 0, 3.6), F(11, 'Chicken, ground, raw', 143, 17.4, 0, 8.1), F(12, 'Beef, ground, raw', 254, 17.2, 0, 20)] });
      if (q.startsWith('banana')) return J({ foods: [F(4, 'Bananas, raw', 89, 1.1, 23, 0.3), F(5, 'Banana chips', 519, 2.3, 58, 34), F(6, 'Apples, raw', 52, 0.3, 14, 0.2)] });
      return J({ foods: [] });
    }
    const P = (code, name, brand, kcal) => ({ code, product_name: name, brands: brand, nutriments: { 'energy-kcal_100g': kcal, proteins_100g: 5, carbohydrates_100g: 50, fat_100g: 20 } });
    if (u.includes('/off/search') && q.startsWith('doritos')) return J({ products: [P('b1', 'Doritos', 'Frito-Lay', 538), P('b2', 'Doritos Ranch', 'Frito-Lay', 520), P('b3', 'Peanut butter', 'Skippy', 588)] });
    if (u.includes('/off/search') && q.startsWith('pringles')) return J({ products: [P('s1', 'Pringles Grill', 'Pringles', 490), P('s2', 'Pretzels', "Snyder's", 380)] });
    if (u.includes('/off/search') && q.startsWith('hillcrest')) return J({ products: [P('m1', 'Milk 3%', 'Hillcrest', 60), P('m2', 'Chocolate milk', 'Lakeland', 85)] });
    if (u.includes('/off/search') && q.startsWith('ratatouille')) return J({ products: [P('k1', 'Ratatouille', 'Hillcrest', 90), P('k2', 'Tomato sauce', 'Hunts', 30)] });
    if (u.includes('/off/search')) {
      if (q.startsWith('cheerios')) return J({ products: [{ code: '1', product_name: 'Cheerios', brands: 'General Mills', nutriments: { 'energy-kcal_100g': 357, proteins_100g: 11, carbohydrates_100g: 75, fat_100g: 6.4 } }, { code: '2', product_name: 'Corn Flakes', brands: 'Kellogg', nutriments: { 'energy-kcal_100g': 357, proteins_100g: 7, carbohydrates_100g: 84, fat_100g: 0.4 } }] });
      return J({ products: [] });
    }
    return J({ foods: [], products: [] }) }`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const get = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const g=d.transaction('${table}').objectStore('${table}').getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const put = (dbName, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
// Leftovers from before: two search results nobody used, and one that is in an entry, so it counts as used.
const food = (id, name, source, x = {}) => ({ id, name, per100g: { calories: 100, protein: 1, carbs: 1, fat: 1 }, defaultServingGrams: 100, source, ...x })
await put('food-log-shared', 'foods', [food('old-1', 'Acai berries', 'off'), food('old-2', 'Abalone, raw', 'usda'), food('old-3', 'Almonds, raw', 'usda'), food('mine', 'My oats', 'user', { shared: true }), food('soup', 'My chicken soup', 'user', { shared: true })])
await put('food-log-profile-test', 'entries', [{ id: 'e1', date: '2026-11-01', meal: 'lunch', foodId: 'old-3', name: 'Almonds, raw', grams: 30, calories: 174, protein: 6, carbs: 6, fat: 15, createdAt: Date.now() - 6e8 }])
// As if this were the first opening after the update: the one-time removal hasn't happened on this device yet.
await ev(`new Promise((res)=>{const q=indexedDB.open('food-log-shared');q.onsuccess=()=>{const d=q.result;const t=d.transaction('device','readwrite');const s=t.objectStore('device');s.get('main').onsuccess=(e)=>{const v=e.target.result;if(v){delete v.searchLeftoversRemoved;s.put(v)}};t.oncomplete=()=>{d.close();res()}}})`)
await send('Page.reload'); await wait(1300)
const foodCount = async () => (await get('food-log-shared', 'foods')).length
const before = await foodCount()
const searchFor = async (q) => { await click('Today'); await click('Search'); await byAria('Search for a food', q); await wait(1300) }
const listed = () => ev(`[...document.querySelectorAll('main li')].map(l=>l.innerText.split(String.fromCharCode(10))[0]).join(' | ')`)

// ---- rrrrr
await searchFor('rrrrr')
let t = await text()
check('"rrrrr" shows no unrelated foods', !/Abiyuch|Acerola|Apricots|Bananas/.test(t), await listed())
check('it still asked for the everyday version, which is now checked against my words', (await ev('window.__asked')).some((u) => u.includes('rrrrr raw')))
check('it says plainly that nothing was found', t.includes("No foods found for 'rrrrr'"))
for (const option of ['Scan a barcode', 'Scan a label', 'Create this food', 'Describe it and let AI estimate']) check(`and offers: ${option}`, t.includes(option))
await shot('01-nothing-found')

// ---- chicken, banana, cheerios
await searchFor('chicken')
let l = await listed()
check('"chicken" shows chicken', l.includes('Chicken, broilers or fryers, breast'), l)
check('"chicken" leaves out beef and raw fruit', !/Beef|Abiyuch|Apricots/.test(l), l)
await searchFor('banana')
l = await listed()
check('"banana" shows bananas', l.includes('Bananas, raw'), l)
check('"banana" leaves out apples and other raw fruit', !/Apples|Abiyuch|Apricots/.test(l), l)
await searchFor('cheerios')
l = await listed()
check('"cheerios" shows Cheerios', l.includes('Cheerios'), l)
check('"cheerios" leaves out Corn Flakes', !l.includes('Corn Flakes'), l)
check('nothing was saved just for being shown', (await foodCount()) === before, [await foodCount(), before])

// Picking one saves it.
await ev(`[...document.querySelectorAll('main li')].find(l=>l.innerText.startsWith('Cheerios'))?.querySelector('button')?.click()`); await wait(700)
check('picking a result opens it', (await text()).includes('Cheerios'))
check('and only then saves it', (await foodCount()) === before + 1 && (await get('food-log-shared', 'foods')).some((f) => f.name === 'Cheerios'))
await click('Close')

// ---- Create, and describe from Search
await searchFor('rrrrr')
await click('Create this food'); await wait(400)
check('Create this food opens a new food with the name filled in', (await text()).includes('New food') && (await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.trim().startsWith('Name'))?.querySelector('input').value`)) === 'rrrrr')
await click('Close')
await click('Describe it and let AI estimate'); await wait(1500)
check('Describe it opens the usual AI check on Today', (await text()).includes('Does this look right?') && (await text()).includes('Lentil soup'), (await text()).slice(0, 300))
await click('Back'); await wait(300)

// ---- The same in a Name box and the food picker
await click('My Foods'); await wait(300)
await click('New meal', false).catch(() => {})
await click('Today'); await click('Add food to Lunch'); await wait(400)
await byAria('Find a food', 'rrrrr'); await wait(1300)
t = await text()
check('food picker: no unrelated foods', !/Abiyuch|Apricots/.test(t))
check('food picker: says nothing was found, with the same choices', t.includes("No foods found for 'rrrrr'") && t.includes('Describe it and let AI estimate'))
await byAria('Find a food', 'chick'); await wait(1300)
check('food picker: a partial word finds nothing unrelated either', !/Abiyuch|Apricots|Beef/.test(await text()))
await click('Close')
await click('More', false); await click('Quick add', false); await wait(300)
await ev(`(()=>{const l=[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith('Name'));const i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'rrrrr');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(1300)
t = await text()
check('Name box: no unrelated foods', !/Abiyuch|Apricots/.test(t))
check('Name box: says nothing was found, with the same choices', t.includes("No foods found for 'rrrrr'") && t.includes('Scan a label'))
await shot('02-name-box')
await ev(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Describe it and let AI estimate')?.click()`); await wait(1200)
check('Name box: Describe it fills in the AI estimate', (await ev(`[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith('Name'))?.querySelector('input').value`)) === 'rrrrr' && !(await text()).includes('No foods found'), (await text()).slice(-400))
await click('Close')

// ---- Leftovers from earlier searches: only counted
await click('Settings'); await click('Your data'); await wait(500)
t = await ev(`document.querySelector('[aria-label="Unused search results"]')?.innerText ?? ''`)
// The two old leftovers were removed when the app opened; Cheerios, picked above but closed without logging, is counted.
check('Settings counts unused saved search results on this device', /: 1\./.test(t), t)
const kept = await get('food-log-shared', 'foods')
check('old unused search results were removed once, as the owner asked', !kept.some((f) => f.id === 'old-1' || f.id === 'old-2'))
check('one used in an entry, and my own foods, were kept', kept.some((f) => f.id === 'old-3') && kept.some((f) => f.id === 'mine'))

// ---- Real words: brands, misspellings, dish names
await send('Page.reload'); await wait(1200)
for (const [word, want, not] of [
  ['doritos', ['Doritos', 'Doritos Ranch'], ['Peanut butter']],
  ['pringles', ['Pringles Grill'], ['Pretzels']],
  ['hillcrest', ['Milk 3%'], ['Chocolate milk']],
  ['bananna', ['Bananas, raw'], ['Apples', 'Abiyuch']],
  ['chiken', ['Chicken, broilers or fryers, breast'], ['Beef', 'Abiyuch']],
  ['ratatouille', ['Ratatouille'], ['Tomato sauce']],
]) {
  await searchFor(word)
  const found = await listed()
  check(`"${word}" finds ${want.join(' and ')}`, want.every((w) => found.includes(w)), found)
  check(`"${word}" leaves out ${not.join(' and ')}`, !not.some((w) => found.includes(w)), found)
}
// The pretend databases answer nothing for "bananna" and "chiken", so finding bananas and chicken above means the right spelling was asked for.
await searchFor('gumbo')
check("a dish the databases don't know shows No foods found", (await text()).includes("No foods found for 'gumbo'") && (await text()).includes('Describe it and let AI estimate'), await listed())
await searchFor('chiken')
check('my own foods forgive typos too', (await listed()).includes('My chicken soup'), await listed())

// ---- The clear button in every box
const xIn = (sel) => ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});const x=[...i.parentElement.querySelectorAll('button')].find(b=>/^Clear/.test(b.getAttribute('aria-label')||''));const bc=i.parentElement.querySelector('button[aria-label="Scan a barcode"]');if(!x)return {shown:false};const r=x.getBoundingClientRect(),ir=i.getBoundingClientRect();return {shown:true,label:x.getAttribute('aria-label'),left:bc?r.right<=bc.getBoundingClientRect().left+1:true,inside:r.right<=ir.right&&r.top>=ir.top&&r.bottom<=ir.bottom,w:r.width}})()`)
const clearIn = async (sel) => { await ev(`[...document.querySelector(${JSON.stringify(sel)}).parentElement.querySelectorAll('button')].find(b=>/^Clear/.test(b.getAttribute('aria-label')||'')).click()`); await wait(300); return ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});return {value:i.value,focused:document.activeElement===i,list:!!document.querySelector('ul[aria-label="Matching foods"],[aria-label="No foods found"]')}})()`) }
const typeIn = (sel, v) => ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});i.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
for (const size of [PHONE, DESKTOP]) {
  const tag = size === PHONE ? 'phone' : 'desktop'
  await send('Emulation.setDeviceMetricsOverride', size); await wait(400)
  await click('Today'); await click('Search'); await wait(300)
  const search = 'input[aria-label="Search for a food"]'
  check(`${tag}: Search: no × while empty`, !(await xIn(search)).shown)
  await typeIn(search, 'chicken'); await wait(900)
  let x = await xIn(search)
  check(`${tag}: Search: × appears, left of the scan icons, inside the box, big enough to tap, with a label`, x.shown && x.left && x.inside && x.w >= 44 && x.label === 'Clear the search', x)
  let after = await clearIn(search)
  check(`${tag}: Search: one tap clears it and keeps the cursor there`, after.value === '' && after.focused, after)
  check(`${tag}: Search: the results go`, !(await listed()).includes('Chicken'))
  await click('Today'); await wait(300)
  const main = 'input[aria-label="What did you eat?"]'
  await typeIn(main, 'chicken'); await wait(900)
  x = await xIn(main)
  check(`${tag}: What did you eat?: × appears left of the icons`, x.shown && x.left && x.label === 'Clear what you ate', x)
  after = await clearIn(main)
  check(`${tag}: What did you eat?: cleared, suggestions closed, cursor kept`, after.value === '' && after.focused && !(await ev(`!!document.querySelector('form ul')`)), after)
  await click('Add food to Lunch'); await wait(300)
  const picker = 'input[aria-label="Find a food"]'
  await typeIn(picker, 'chicken'); await wait(900)
  x = await xIn(picker)
  check(`${tag}: adding to a meal: × appears left of the icons`, x.shown && x.left, x)
  after = await clearIn(picker)
  check(`${tag}: adding to a meal: cleared, cursor kept`, after.value === '' && after.focused, after)
  await click('Close')
  await click('More', false); await click('Quick add', false); await wait(300)
  const nameSel = '.fixed label input'
  await typeIn(nameSel, 'chicken'); await wait(900)
  check(`${tag}: Name box: the list is open`, await ev(`!!document.querySelector('ul[aria-label="Matching foods"]')`))
  x = await xIn(nameSel)
  if (size === PHONE) await shot('05-name-box-with-x')
  check(`${tag}: Name box: × appears left of the icons`, x.shown && x.left, x)
  after = await clearIn(nameSel)
  check(`${tag}: Name box: cleared, list closed, cursor kept`, after.value === '' && after.focused && !after.list, after)
  if (size === PHONE) await shot('04-clear-name-box')
  await click('Close')
}

await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(300)
// "rrrrr" is a food now (the AI estimate above), so another made-up word.
await click('Search'); await byAria('Search for a food', 'qqqqq'); await wait(1300)
check('desktop: the same', (await text()).includes("No foods found for 'qqqqq'") && !/Abiyuch|Apricots/.test(await text()), (await text()).slice(100, 900))
await shot('03-desktop')
finish()

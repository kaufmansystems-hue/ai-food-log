// The Import screen, with made-up files from tests/fixtures/import, on a test profile with a pretend
// food database. Checks each kind of file is recognized, the review, saving in the app's own format, every item in its real
// place, no duplicates on a second import, and Undo. Nothing real is touched.
import { readFileSync, writeFileSync } from 'node:fs'
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const REF = process.env.REPO + '/tests/fixtures/import'
const { send, ev, shot, click, byAria, text, chooseFiles, check, finish } = await openChrome(9413, S + '/shots-import')

// A pretend food database: USDA answers for a few names, nothing from the barcode database.
const USDA = {
  honey: { name: 'Honey', per100g: { calories: 304, protein: 0.3, carbs: 82.4, fat: 0 } },
  'maple syrup': { name: 'Syrups, maple', per100g: { calories: 260, protein: 0, carbs: 67, fat: 0.1 } },
  'olive oil': { name: 'Oil, olive, salad or cooking', per100g: { calories: 884, protein: 0, carbs: 0, fat: 100 } },
  pita: { name: 'Bread, pita, whole-wheat', per100g: { calories: 266, protein: 9.8, carbs: 55, fat: 2.6 }, servingGrams: 64 },
  'morning mill': { name: 'Protein Oats with Flax & Chia, Maple Almond', brand: 'Morning Mill', per100g: { calories: 383, protein: 20, carbs: 58, fat: 8.3 } },
  hillside: { name: 'Greek Creamy Blends, Plain, 2%', brand: 'Hillside', per100g: { calories: 76, protein: 9.4, carbs: 4.1, fat: 2.4 } },
}
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__usda = ${JSON.stringify(USDA)}; window.__asked = [];
  const real = window.fetch.bind(window);
  window.fetch = async (u, o) => { u = String(u);
    if (/localhost:4179/.test(u)) return real(u, o);
    const q = decodeURIComponent((u.split('q=')[1] || '').replace(/\\+/g, ' ')).toLowerCase(); window.__asked.push(q);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.includes('/usda/search')) return J({ foods: Object.entries(window.__usda).filter(([k]) => q.includes(k)).map(([, f]) => f) });
    return J({ products: [], foods: [] }) };
  const url = URL.createObjectURL.bind(URL); const blobs = new Map(); URL.createObjectURL = (b) => { const k = url(b); blobs.set(k, b); return k };
  window.__file = null; HTMLAnchorElement.prototype.click = function () { const b = blobs.get(this.href); if (b) b.text().then((t) => { window.__file = { name: this.download, text: t } }) };`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)

const TODAY = await ev(`new Date().toLocaleDateString('en-CA')`)
const YESTERDAY = await ev(`(()=>{const d=new Date();d.setDate(d.getDate()-1);return d.toLocaleDateString('en-CA')})()`)
const get = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;if(![...d.objectStoreNames].includes(${JSON.stringify(table)})){d.close();return res([])}const g=d.transaction(${JSON.stringify(table)}).objectStore(${JSON.stringify(table)}).getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const put = (dbName, table, rows) => ev(`new Promise((res,rej)=>{const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;const t=d.transaction(${JSON.stringify(table)},'readwrite');const s=t.objectStore(${JSON.stringify(table)});${JSON.stringify(rows)}.forEach(r=>s.put(r));t.oncomplete=()=>{d.close();res()};t.onerror=()=>rej(t.error)}})`)
const SHARED = 'food-log-shared'
const MINE = 'food-log-profile-test'
const all = async () => ({ foods: await get(SHARED, 'foods'), recipes: await get(SHARED, 'recipes'), entries: await get(MINE, 'entries'), meals: await get(MINE, 'meals') })
const sizes = (d) => [d.foods.length, d.recipes.length, d.entries.length, d.meals.length].join(',')

// Foods already here: one of mine, one only the family's.
const now = Date.now()
await put(SHARED, 'device', [{ id: 'main', workerUrl: 'http://localhost:8787', appSecret: 'made-up' }])
await put(SHARED, 'foods', [
  { id: 'food-mine-chicken', name: 'Chicken, Ground, Raw', per100g: { calories: 143, protein: 17.4, carbs: 0, fat: 8.1 }, defaultServingGrams: 100, source: 'user', shared: true },
  { id: 'food-mine-egg', name: 'Large egg', per100g: { calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }, defaultServingGrams: 50, source: 'user', shared: true },
  { id: 'food-family-butter', name: 'Butter, Unsalted', per100g: { calories: 717, protein: 0.9, carbs: 0.1, fat: 81 }, defaultServingGrams: 14, source: 'user', shared: true, updatedBy: 'someone-else' },
])
await put(MINE, 'habits', [{ foodId: 'food-mine-chicken', lastUsedAt: now - 864e5, useCount: 2 }, { foodId: 'food-mine-egg', lastUsedAt: now - 864e5, useCount: 4 }])
await put(MINE, 'entries', [{ id: 'e-mine-1', date: TODAY, meal: 'lunch', name: 'My own lunch', grams: 200, calories: 300, protein: 20, carbs: 30, fat: 10, createdAt: now - 3600e3, time: '12:00' }])
await send('Page.reload'); await wait(1300)
const before = await all()

// Files to import: the made-up files, two more diaries, and two that aren't import files.
const file = (name, body) => { const p = `${S}/${name}`; writeFileSync(p, body); return p }
const fullDiary = file('servings.csv', [
  'Day,Time,Group,Food Name,Amount,Category,Energy (kcal),Protein (g),Carbs (g),Fat (g),Fiber (g),Sugars (g),Sodium (mg)',
  `${TODAY},8:05 AM,Breakfast,"Acme whey - unflavored",30.00 g,Supplements,120.00,24.00,3.00,1.50,0.00,0.00,50.00`,
  `${TODAY},,Uncategorized,"Bakersrow, Whole Wheat Bread",2.00 slice,Baked Products,140.00,4.00,26.00,0.00,4.00,2.00,260.00`,
  `${TODAY},,Uncategorized,"Bakersrow, Whole Wheat Bread",2.00 slice,Baked Products,140.00,4.00,26.00,0.00,4.00,2.00,260.00`,
  `${YESTERDAY},7:30 PM,Dinner,"Mystery stew",300.00 g,Meals,410.00,30.00,20.00,22.00,,,`,
].join('\n'))
const shortDiary = `${REF}/sample-cronometer-servings-short.csv`
const files = [`${REF}/cronometer-custom-foods.json`, `${REF}/cronometer-recipes.json`, `${REF}/cronometer-meals.json`, `${REF}/sample-cronometer-food.csv`, shortDiary, fullDiary]
const junk = file('notes.txt', 'just some notes, not food')
const otherJson = file('other.json', JSON.stringify({ hello: 'world', foods: 'no' }))

// ---- The screen
await click('Settings'); await click('Your data')
let t = await text()
check('Settings has Import, and no separate Restore', (await ev(`[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Import')`)) && !t.includes('Restore'))
await click('Import')
t = await text()
check('called Import, not Import from Cronometer', (await ev(`[...document.querySelectorAll('h1')].at(-1).innerText`)) === 'Import' && !t.includes('Import from Cronometer'))
for (const [title, name] of [['Fuel Log backup', 'from Back up'], ['Cronometer diary', 'servings.csv'], ['Cronometer recipe or food', 'food.csv, one per file'], ['Custom foods file', 'cronometer-custom-foods.json'], ['Recipes file', 'cronometer-recipes.json'], ['Meals file', 'cronometer-meals.json']])
  check(`lists ${title}`, t.includes(title) && t.includes(name))
check('says where each goes', t.includes('family food library') && t.includes('your own private saved meals') && t.includes('your diary') && t.includes('add it to what is here or replace it'))
await shot('01-import-phone')

// ---- Files that aren't import files are refused plainly, and change nothing
await chooseFiles('input[aria-label="Import file"]', [junk, otherJson]); await wait(600)
t = await text()
check('a text file is refused plainly', t.includes("notes.txt isn't one of the files Import accepts, so nothing was imported from it."), t.slice(-600))
check('an unknown JSON file is refused plainly', t.includes("other.json isn't one of the files Import accepts"))
check('refused files change nothing', sizes(await all()) === sizes(before))

// ---- The plan and review
await chooseFiles('input[aria-label="Import file"]', [...files, junk])
for (let i = 0; i < 40 && !(await text()).includes('Check before saving'); i++) await wait(250)
t = await text()
check('review opens', t.includes('Check before saving'), t.slice(-500))
check('one bad file among good ones is refused on its own', t.includes("notes.txt isn't one of the files"))
for (const title of ['Custom foods file', 'Recipes file', 'Meals file', 'Cronometer recipe or food', 'Cronometer diary']) check(`recognized: ${title}`, t.includes(title))
check('counts per file: custom foods, with approximate ones to check', t.includes('7 matched · 5 need checking'), t.match(/Custom foods file[\s\S]{0,120}/)?.[0])
check('counts per file: diary without numbers', /servings-short\.csv\s+0 matched · 2 need checking/.test(t), t.match(/sample-cronometer-servings[\s\S]{0,120}/)?.[0])
check('spot check: whey', t.includes('120 kcal and 24 g protein per 2 scoops'), t.match(/Acme[\s\S]{0,80}/)?.[0])
check('spot check: turkey', t.includes('70 kcal and 13 g protein per 4 slices'), t.match(/Oakwood[\s\S]{0,80}/)?.[0])
check('spot checks agree with the file', (t.match(/✓ Same as the file/g) ?? []).length === 12)
check('doubtful matches are listed', t.includes('Matches to check') && t.includes('Sunny Hill, Blueberries, Frozen') && t.includes('Pick a food'))
check('diary with numbers says so', t.includes('The numbers come from the file exactly'))
check('diary without numbers says they are estimates', t.includes('marked as estimates'))
check('guessed amounts are shown', t.includes('Amounts to check') && t.includes('Pita Bread, Whole Wheat') && t.includes('192 g'), t.match(/Amounts to check[\s\S]{0,300}/)?.[0])
check('approximate foods are flagged for a label scan', t.includes('Scan its label') && t.includes("Greenfield Frozen Butternut Squash"))
check('incomplete recipes become drafts', t.includes('Vegetable Soup') && t.includes('saved as a draft'))
check('looked up online only for what needs it', !(await ev('window.__asked')).some((q) => q.includes('acme')))
check('nothing is saved before checking', sizes(await all()) === sizes(before))
await send('Emulation.setDeviceMetricsOverride', { ...PHONE, height: 3200 }); await wait(300)
await shot('02-review-phone')
await send('Emulation.setDeviceMetricsOverride', PHONE); await wait(200)
const reviewText = t

// Pick a different food for the eggs in the short diary.
await ev(`[...document.querySelectorAll('li')].find(l=>l.innerText.startsWith('Red Barn Eggs'))?.querySelector('button')?.click()`); await wait(500)
check('picking opens the food picker', (await text()).includes('Food for Red Barn Eggs'))
await click('Large egg', false); await wait(400)
t = await text()
check('the picked food replaces the guess', !(t.match(/Matches to check[\s\S]*?Amounts to check/)?.[0] ?? 'missing Red Barn Eggs').includes('Red Barn Eggs'))
check('its amount follows the picked food', t.includes('3.00 egg → 150 g'), t.match(/Amounts to check[\s\S]{0,400}/)?.[0])

// Back up first, then import.
await click('Back up first'); await wait(600)
const backupFile = await ev('window.__file')
check('backs up first', backupFile?.name?.startsWith('food-log-backup-') && JSON.parse(backupFile.text).entries.length === 1)
await click('Import now')
for (let i = 0; i < 40 && !(await text()).includes('Imported'); i++) await wait(250)
t = await text()
check('says what was imported', /Imported \d+ diary entries, \d+ foods, \d+ recipes and \d+ saved meals\./.test(t), t.slice(-400))
check('offers Undo this import', t.includes('Undo this import'))
await shot('03-done')

// ---- Saved in the app's own format
const after = await all()
const f = (name) => after.foods.find((x) => x.name === name)
const whey = f('Acme whey - unflavored')
check('foods per 100 g', whey?.per100g.calories === 400 && whey.per100g.protein === 80, whey?.per100g)
check('net carbs count as carbs', whey?.per100g.carbs === 10, whey?.per100g)
check('serving sizes kept', JSON.stringify(whey?.servings) === JSON.stringify([{ label: '2 scoops', grams: 30 }]) && whey.defaultServingGrams === 30 && JSON.stringify(f('Bakers Row Whole Wheat Bread')?.servings) === JSON.stringify([{ label: '1 slice', grams: 30 }]))
check('marked as imported', after.foods.filter((x) => x.imported === 'cronometer' && x.source === 'user').length === 13)
check('approximate values flagged for a label scan', JSON.stringify(f("Greenfield Frozen Butternut Squash")?.checkLabel) === JSON.stringify(['protein', 'carbs']) && f("Pickle Pete's, House Dill Gherkins (Dill)")?.checkLabel?.includes('protein'))
check('food.csv: numbers per gram become per 100 g', f('Bean bowl recipe')?.per100g.calories === 140 && f('Bean bowl recipe').per100g.protein === 9)
check('imported foods sync to the family', after.foods.filter((x) => x.imported).every((x) => x.source !== 'off' && x.source !== 'usda'))

const recipe = (name) => after.recipes.find((r) => r.name === name)
check('15 recipes', after.recipes.filter((r) => r.imported).length === 15)
const sauce = recipe('Berry Sauce')
check('recipe ingredients are linked', !!sauce?.ingredients.find((i) => i.name === 'Honey')?.foodId && !!sauce.ingredients.find((i) => i.name === 'Maple Syrup')?.foodId)
check('recipe amounts in grams', sauce?.ingredients.map((i) => i.grams).join() === '150,35,45' && sauce.totalGrams === 230)
const shake = recipe('Chocolate Banana Shake')
check('ml is counted in the total weight', shake?.totalGrams === Math.round((138 + 5 + 240) * 10) / 10 && shake.ingredients.find((i) => i.name.startsWith('Dairyland'))?.grams === 240, shake?.totalGrams)
const burger = recipe('Garden Chicken Patties')
check('my saved food is used in a recipe', burger?.ingredients.find((i) => i.name === 'Chicken, Ground, Raw')?.foodId === 'food-mine-chicken')
check('recipe numbers come from linked foods', burger?.perServing.calories === Math.round((500 * 143) / 100), burger?.perServing)
check('a recipe is a real recipe with a food to log', after.foods.some((x) => x.id === burger?.foodId && x.source === 'recipe' && x.defaultServingGrams === 530))
check('incomplete recipes are drafts, flagged', recipe('Vegetable Soup')?.draft === true && recipe('Sports Drink')?.draft === true && after.foods.find((x) => x.id === recipe('Vegetable Soup').foodId)?.draft === true)

const meal = (name) => after.meals.find((m) => m.name === name)
check('3 private saved meals', after.meals.filter((m) => m.imported).length === 3)
check('a meal item with no food is left out, and the review said so', meal('Tuna Plate')?.items.length === 1 && reviewText.includes('Tuna Plate: 3 of 4 foods have no match'), reviewText.match(/Tuna Plate[^\n]*/g))
check('meal items linked to my Cronometer food', meal('Tuna Plate')?.items.some((i) => i.foodId === f('Leafy, Dressing (Thai Peanut)')?.id))
check('meal items linked to a family food', meal('Egg Breakfast')?.items.find((i) => i.name === 'Butter, Unsalted')?.foodId === 'food-family-butter')
check('meal for breakfast is suggested at breakfast', meal('Oatmeal Breakfast')?.meal === 'breakfast')
check('meals are private: in my own database only', !(await get(SHARED, 'meals')).length)

const entries = after.entries.filter((e) => e.imported)
const wheyEntry = entries.find((e) => e.name === 'Acme whey - unflavored')
check('diary entries on the right day and meal', wheyEntry?.date === TODAY && wheyEntry.meal === 'breakfast' && wheyEntry.time === '08:05', wheyEntry)
check('nutrition columns are used exactly', wheyEntry?.calories === 120 && wheyEntry.protein === 24 && wheyEntry.carbs === 3 && wheyEntry.fat === 1.5 && wheyEntry.sodium === 50 && !wheyEntry.estimate)
check('linked to the matching food', wheyEntry?.foodId === whey?.id)
const bread = entries.filter((e) => e.name === 'Bakersrow, Whole Wheat Bread')
check('Uncategorized goes in Snack', bread.length === 2 && bread.every((e) => e.meal === 'snack'))
check('the other name in a note links the same food', bread.every((e) => e.foodId === f('Bakers Row Whole Wheat Bread')?.id))
check('a named serving gives grams', bread.every((e) => e.grams === 60))
check('a row with numbers and no food still comes in', entries.find((e) => e.name === 'Mystery stew')?.calories === 410 && entries.find((e) => e.name === 'Mystery stew').date === YESTERDAY)
const pita = entries.find((e) => e.name === 'Pita Bread, Whole Wheat')
check('without numbers: matched and marked as an estimate', pita?.estimate === true && pita.grams === 192 && pita.calories === Math.round(266 * 1.92) && pita.date === '2026-09-01' && pita.meal === 'snack', pita)
check('the picked food is used', entries.find((e) => e.name.startsWith('Red Barn'))?.foodId === 'food-mine-egg' && entries.find((e) => e.name.startsWith('Red Barn')).grams === 150)
check('6 diary entries', entries.length === 6, entries.length)
check('everything already here is unchanged', JSON.stringify(after.entries.find((e) => e.id === 'e-mine-1')) === JSON.stringify(before.entries[0]))
check('imported entries are waiting to sync', (await get(MINE, 'outbox')).length >= 6)

// ---- In their real places
await click('Back'); await click('Today'); await click('Search'); await byAria('Search for a food', 'Acme'); await wait(700)
t = await text()
check('foods show in Search, marked as imported', t.includes('Acme whey - unflavored') && t.includes('imported'), t.slice(0, 400))
await click('My Foods'); await byAria('Find your foods, meals, recipes', 'Turkey'); await wait(300)
t = await text()
check('foods show in My Foods', t.includes('Oakwood, Turkey Breast Slices (Smoked)'))
check('recipes show in My Foods', t.includes('Herb Turkey Roast'))
await click('Edit Herb Turkey Roast'); await wait(400)
t = await text()
check('a recipe opens with its ingredients', t.includes('Ingredients') && t.includes('Olive Oil') && t.includes('Farmhand, Turkey Breast Tenderloin') && t.includes('Ingredients weigh 639 g'), t.slice(-700))
check('and its per-serving numbers', t.includes(`Per serving (639 g): ${Math.round(14 * 8.84)} kcal`), t.match(/Per serving[^\n]*/)?.[0])
check('unlinked ingredients are pointed out', t.includes('No food linked'))
await shot('04-recipe')
await click('Close')
await byAria('Find your foods, meals, recipes', 'Soup'); await wait(300)
check('drafts are flagged in My Foods', (await text()).includes('Draft – numbers incomplete'))
await byAria('Find your foods, meals, recipes', 'Butternut'); await wait(300)
check('label checks are flagged in My Foods', (await text()).includes('Check label'))
await click("Edit Greenfield Frozen Butternut Squash"); await wait(300)
check('the food says what to check', (await text()).includes('Only approximate: protein, carbs'))
await click('Close')
await byAria('Find your foods, meals, recipes', 'Tuna'); await wait(300)
const n0 = (await get(MINE, 'entries')).length
await click('Log Tuna Plate'); await wait(500)
const logged = (await get(MINE, 'entries')).filter((e) => !e.imported && e.date === TODAY && e.name.startsWith('Leafy'))
check('a saved meal logs in one tap', (await get(MINE, 'entries')).length === n0 + 1 && logged[0]?.calories === 50, logged)

// The whey serving shows as a choice when logging it.
await click('Today'); await click('Search'); await byAria('Search for a food', 'Acme'); await wait(500)
await ev(`[...document.querySelectorAll('main li')].find(l=>l.innerText.includes('Acme whey'))?.querySelector('button')?.click()`); await wait(300)
check('serving sizes are offered when logging', (await text()).includes('2 scoops · 30 g'))
await click('Close')

// Today: edit one imported entry, delete one.
await click('Today'); await wait(400)
t = await text()
check('imported entries show on Today', t.includes('Acme whey') && t.includes('Bakersrow, Whole Wheat Bread'))
await ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Acme'))?.click()`); await wait(400)
await ev(`(()=>{const i=document.querySelector('input[type=number][inputmode=decimal]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'60');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(150)
await click('Save', false); await wait(400)
const edited = (await get(MINE, 'entries')).find((e) => e.name === 'Acme whey - unflavored')
check('an imported entry can be edited like any other', edited?.grams === 60 && edited.calories === 240, edited)
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(400)
await ev(`[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Delete Bakersrow, Whole Wheat Bread')?.click()`); await wait(400)
check('an imported entry can be deleted like any other', (await get(MINE, 'entries')).filter((e) => e.name === 'Bakersrow, Whole Wheat Bread').length === 1)
await shot('05-today-desktop')

// ---- Importing the same files again adds nothing
await click('Settings'); await click('Import'); await wait(300)
await shot('06-import-desktop')
const mid = await all()
await chooseFiles('input[aria-label="Import file"]', files)
for (let i = 0; i < 40 && !(await text()).includes('Check before saving'); i++) await wait(250)
t = await text()
check('a second import sees everything is already here', t.includes('12 already here') && t.includes('15 already here') && t.includes('3 already here'), t.slice(0, 900))
await click('Import without a backup'); await click('Import now'); await wait(1200)
check('and adds nothing', sizes(await all()) === sizes(mid) && (await text()).includes('Nothing new'), [sizes(await all()), sizes(mid)])

// ---- Undo
check('Undo is still for the import that added things', (await text()).includes('Undo this import'))
await click('Undo this import'); await wait(800)
const undone = await all()
check('Undo takes out what the import added', !undone.foods.some((x) => x.imported) && !undone.recipes.some((x) => x.imported) && !undone.meals.some((x) => x.imported) && !undone.entries.some((x) => x.imported), sizes(undone))
check('and keeps everything else', undone.entries.some((e) => e.id === 'e-mine-1') && undone.foods.some((x) => x.id === 'food-mine-chicken') && undone.foods.some((x) => x.id === 'food-family-butter'))
check('says what it took out', (await text()).includes('Took out'))

finish()

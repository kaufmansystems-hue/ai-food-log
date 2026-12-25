// Usual brands (the matching rules on their own are in usual-rules.mjs): learning what "bread" or "yogurt" usually means from a made-up month of food, the monthly card,
// the review screen, using them in the chat and the quick log, and editing them by hand. Made-up data only; the
// test Worker's pretend AI tidies the names.
import { PHONE, S, openChrome, wait } from './cdp.mjs'
import { startWorker, SECRET } from './mf.mjs'
const w = await startWorker(8807)
const { send, ev, shot, click, byAria, text, check, finish } = await openChrome(9438, S + '/shots-usualbrands')

// 360px wide, as the owner asked for the pictures.
await send('Emulation.setDeviceMetricsOverride', { ...PHONE, width: 360, height: 780 })
await send('Network.enable')
await send('Network.setBlockedURLs', { urls: ['*openfoodfacts*'] })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__ai=[];const f=window.fetch;window.fetch=(u,o)=>{if(String(u).includes('/ai/'))window.__ai.push({path:String(u).replace(/^.*\\/ai\\//,''),body:JSON.parse(o?.body||'{}')});return f(u,o)}` })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)

const put = (dbName, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const clear = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');t.objectStore('${table}').clear();t.oncomplete=()=>{d.close();res()}}})`)
const all = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const g=d.transaction('${table}').objectStore('${table}').getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const settings = async () => (await all('food-log-profile-test', 'settings')).find((s) => s.id === 'main')

const DAY = 864e5
const now = Date.now()
const day = (n) => new Date(now - n * DAY).toLocaleDateString('en-CA')
const food = (id, name, brand, kcal, p, servings) => ({ id, name, ...(brand && { brand }), per100g: { calories: kcal, protein: p, carbs: 20, fat: 3 }, defaultServingGrams: servings[0].grams, servings, source: 'user', shared: true })
await put('food-log-shared', 'device', [{ id: 'main', workerUrl: w.url, appSecret: SECRET }])
await put('food-log-shared', 'foods', [
  food('f-daves', 'Whole wheat bread', "Dave's Killer Bread", 250, 12, [{ label: '1 slice', grams: 35 }]),
  food('f-white', 'White sandwich bread', undefined, 265, 9, [{ label: '1 slice', grams: 28 }]),
  food('f-chobani', 'Vanilla yogurt', 'Chobani', 90, 8, [{ label: '1 container', grams: 150 }]),
  food('f-fage', 'Greek yogurt', 'Fage', 60, 10, [{ label: '1 container', grams: 170 }]),
  food('f-eggs', 'Eggs, large', undefined, 143, 12.6, [{ label: '1 large egg', grams: 50 }]),
  food('f-jif', 'Peanut butter, creamy', 'Jif', 590, 22, [{ label: '1 tbsp', grams: 16 }]),
  // A plain "Bread" food, like a one-tap tile that doesn't say which bread.
  food('f-plain-bread', 'Bread', undefined, 266, 8.9, [{ label: '1 slice', grams: 32 }]),
])
let n = 0
const entry = (daysAgo, foodId, name, grams) => ({ id: `e${n++}`, date: day(daysAgo), meal: 'breakfast', foodId, name, grams, calories: 100, protein: 5, carbs: 10, fat: 3, createdAt: now - daysAgo * DAY + n, time: '08:00' })
const month = [
  ...[1, 2, 4, 6, 9, 12].map((d) => entry(d, 'f-daves', "Whole wheat bread (Dave's Killer Bread)", 70)),
  ...[20, 24, 28].map((d) => entry(d, 'f-white', 'White sandwich bread', 56)),
  // Chobani and Fage about equally: Chobani was the more recent, so it's the usual and Fage the second choice.
  ...[1, 3, 5, 7].map((d) => entry(d, 'f-chobani', 'Vanilla yogurt (Chobani)', 150)),
  ...[2, 4, 6, 8].map((d) => entry(d, 'f-fage', 'Greek yogurt (Fage)', 170)),
  ...[1, 3, 5, 8, 10].map((d) => entry(d, 'f-eggs', 'Eggs, large', 100)),
  // "PB" and "Peanut butter" are the same food: only together do they reach 3 times.
  ...[2, 9].map((d) => entry(d, 'f-jif', 'PB', 32)),
  ...[5, 11].map((d) => entry(d, 'f-jif', 'Peanut butter, creamy (Jif)', 32)),
  // Too long ago to count.
  ...[40, 45, 50, 55].map((d) => entry(d, 'f-white', 'White sandwich bread', 56)),
]
await clear('food-log-profile-test', 'entries')
await put('food-log-profile-test', 'entries', month)
const BASE = {
  id: 'main', calories: 2000, protein: 150, carbs: 200, fat: 60,
  // Always breakfast, whatever the time: bread and Fage are often eaten together then, and my usual brands must still win.
  mealStarts: { breakfast: '00:00', lunch: '11:00', dinner: '17:00' }, mealEnds: { breakfast: '00:00', lunch: '15:00', dinner: '21:00' },
  // What I had before: white bread (so bread changes) and eggs (so eggs stays the same).
  usualBrands: [
    { key: 'bread', label: 'Bread', foodId: 'f-white', food: 'White sandwich bread', grams: 56, amount: '2 slices' },
    { key: 'egg', label: 'Eggs', foodId: 'f-eggs', food: 'Eggs, large', grams: 100, amount: '2 large eggs' },
  ],
  usualBrandsReviewedAt: now - 35 * DAY,
}
await put('food-log-profile-test', 'settings', [BASE])
await send('Page.reload'); await wait(1800)

// ---- The monthly card, and no backup card
let t = await text()
check('Today shows the monthly card', t.includes("It's been a month. Refresh your usual brands?"), t.slice(0, 400))
check('with Later and Review', !!(await ev(`(()=>{const s=document.querySelector('section[aria-label="Usual brands"]');return s&&[...s.querySelectorAll('button')].map(b=>b.innerText).join('|')==='Later|Review'})()`)))
check('Today has no backup card', !t.includes('since your last backup') && !t.includes("It's been a while"))
await shot('01-today-monthly-card')

await click('Later'); await wait(400)
check('Later hides it', !(await text()).includes('Refresh your usual brands'))
let s = await settings()
check('for about 3 days', s.usualBrandsLater?.count === 1 && Math.abs(s.usualBrandsLater.until - (now + 3 * DAY)) < 60_000, s.usualBrandsLater)
await send('Page.reload'); await wait(1500)
check('and stays hidden after a reload', !(await text()).includes('Refresh your usual brands'))
await put('food-log-profile-test', 'settings', [{ ...BASE, usualBrandsLater: { until: now - 1, count: 2 } }])
await send('Page.reload'); await wait(1500)
await click('Later'); await wait(400)
s = await settings()
const firstOfNext = new Date(new Date(now).getFullYear(), new Date(now).getMonth() + 1, 1).getTime()
check('the third Later waits until next month', s.usualBrandsLater?.until === firstOfNext && s.usualBrandsLater.count === 0, s.usualBrandsLater)
await put('food-log-profile-test', 'settings', [BASE])
await send('Page.reload'); await wait(1500)

// ---- Review: learns, then shows what changed
await ev('window.__ai=[]')
await click('Review')
for (let i = 0; i < 40 && !(await ev(`!!document.querySelector('section[aria-label="Changed"]')`)); i++) await wait(250)
t = await text()
check('the review screen opens', t.includes('Your usual brands') && t.includes("Based on what you ate in the last month. Fuel Log will assume these when you're not specific."), t.slice(0, 300))
const changed = await ev(`[...document.querySelectorAll('section[aria-label="Changed"] li')].map(l=>l.innerText.replace(/\\n+/g,' · '))`)
const same = await ev(`[...document.querySelectorAll('section[aria-label="No change"] li')].map(l=>l.innerText.replace(/\\n+/g,' · '))`)
const row = (list, label) => list.find((r) => r.startsWith(label + ' ·')) ?? ''
check('bread changed to whole wheat, 2 slices', /Whole wheat bread \(Dave's Killer Bread\), 2 slices/.test(row(changed, 'Bread')), changed)
check('with the old one shown', /was white sandwich bread/.test(row(changed, 'Bread')), changed)
check('yogurt: Chobani, the more recent of two about equal', /Vanilla yogurt \(Chobani\), 1 container/.test(row(changed, 'Yogurt')), changed)
check('PB and peanut butter were joined', /Peanut butter \(Jif\)|Peanut butter, creamy \(Jif\), 2 tbsp/.test(row(changed, 'Peanut butter')) && !changed.some((r) => r.startsWith('Pb')), changed)
check('eggs: no change', /Eggs, large, 2 large eggs/.test(row(same, 'Eggs')), same)
check('the struck-out old usual is gray and crossed out', await ev(`(()=>{const p=[...document.querySelectorAll('section[aria-label="Changed"] p')].find(p=>p.innerText.startsWith('was white'));const c=getComputedStyle(p);return c.textDecorationLine.includes('line-through')&&c.color==='rgb(95, 99, 104)'})()`))
check('the new usual is in the main blue', await ev(`getComputedStyle([...document.querySelectorAll('section[aria-label="Changed"] p')].find(p=>p.innerText.startsWith('Whole wheat'))).color`) === 'rgb(11, 87, 208)')
const tidy = (await ev('window.__ai')).filter((a) => a.path === 'usual-brands')
const sent = JSON.stringify(tidy)
check('one short summary went to the AI', tidy.length === 1 && Array.isArray(tidy[0].body.groups), tidy)
check('only names and counts: no amounts, dates or calories', !/grams|calories|date|createdAt|"70"|protein/.test(sent) && tidy[0].body.groups.every((g) => g.foods.every((f) => Object.keys(f).join() === 'name,count')), sent.slice(0, 400))
await shot('02-review-your-usual-brands')

await click('Undo Yogurt'); await wait(200)
check('Undo crosses out the new one', await ev(`getComputedStyle([...document.querySelectorAll('section[aria-label="Changed"] p')].find(p=>p.innerText.startsWith('Vanilla'))).textDecorationLine.includes('line-through')`))
await click('Accept Yogurt'); await wait(200)
await click('Undo Peanut butter'); await wait(200)
await click('Save changes'); await wait(800)
s = await settings()
const keys = s.usualBrands.map((b) => b.label).sort().join(',')
check('saved: bread, yogurt and eggs; peanut butter undone', keys === 'Bread,Eggs,Yogurt', s.usualBrands)
check('yogurt keeps Fage as the second choice', s.usualBrands.find((b) => b.label === 'Yogurt')?.second?.foodId === 'f-fage')
check('the card is gone after the review', !(await text()).includes('Refresh your usual brands') && s.usualBrandsReviewedAt > now - 60_000)

// ---- The chat: "I had bread and yogurt"
await send('Page.navigate', { url: 'http://localhost:4179/?chat' }); await wait(1800)
const say = async (words, ms = 2000) => { await byAria('Message', words); await click('Send'); await wait(ms) }
const lastDraft = () => ev(`[...document.querySelectorAll('section[aria-label="Draft"]')].at(-1)?.innerText ?? ''`)
await say('I had bread and yogurt')
let d = await lastDraft()
check('bread is my usual, and says so', d.includes("Assumed your usual: Whole wheat bread (Dave's Killer Bread), 2 slices"), d)
check('yogurt is my usual, and says so', d.includes('Assumed your usual: Vanilla yogurt (Chobani), 1 container'), d)
check('at the usual amounts', /70 g/.test(d) && /150 g/.test(d), d)
check('each with Change', ((d.match(/— Change/g) ?? []).length === 2), d)
await shot('03-chat-bread-and-yogurt')

await click('Change assumed yogurt'); await wait(400)
t = await text()
check('Change offers the second choice, a search and the amount', t.includes('Greek yogurt (Fage)') && t.includes('Your other usual') && t.includes('Search for something else') && t.includes('Change the amount'))
await shot('04-change-sheet')
await click('Close'); await wait(300)
await click('Log it'); await wait(1000)

// A correction in words fixes the entry.
await say('I had yogurt')
check('plain yogurt is Chobani again', (await lastDraft()).includes('Vanilla yogurt (Chobani)'))
await say('no, it was the Greek yogurt', 2200)
d = await lastDraft()
check('"no, it was the Greek yogurt" fixes it', /Greek yogurt/.test(d) && !d.includes('Chobani') && !d.includes('Assumed your usual'), d)
await click('Log it'); await wait(800)

// The second choice, from Change.
await say('I had yogurt')
await click('Change assumed yogurt'); await wait(400)
await ev(`[...document.querySelectorAll('[role=dialog] button')].find(b=>b.innerText.startsWith('Greek yogurt (Fage)'))?.click()`); await wait(1200)
d = await lastDraft()
check('the second choice swaps it', d.includes('Greek yogurt (Fage)') && !d.includes('Chobani'), d)
await click('Log it'); await wait(800)

// Saying which one wins.
await say('I had rye bread')
check('"rye bread" is not assumed', !(await lastDraft()).includes('Assumed your usual'), await lastDraft())

// ---- The quick log on Classic
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1600)
await byAria('What did you eat?', 'bread'); await click('Check it'); await wait(2500)
t = await text()
check('the quick log assumes my usual bread too', t.includes("Assumed your usual: Whole wheat bread (Dave's Killer Bread), 2 slices"), t.slice(0, 600))
await click('Back'); await wait(400)

// ---- One tap on a plain "Bread" in My Foods' repeats
await put('food-log-profile-test', 'habits', [{ foodId: 'f-plain-bread', lastUsedAt: now - 3600e3, useCount: 5 }])
await send('Page.reload'); await wait(1600)
await click('My Foods'); await wait(700)
await click('Repeats'); await wait(500)
const before = (await all('food-log-profile-test', 'entries')).length
await click('Log Bread'); await wait(900)
const es = await all('food-log-profile-test', 'entries')
const added = es.sort((a, b) => b.createdAt - a.createdAt)[0]
check('one tap on plain Bread logs my usual brand', es.length === before + 1 && added.foodId === 'f-daves' && added.grams === 70, added)
check('and the note says so', (await text()).includes('Assumed your usual: Whole wheat bread'))

// ---- Editing by hand, from My Foods
await click('All'); await wait(300)
await click('Your usual brands', false); await wait(600)
t = await text()
check('My Foods opens the list', t.includes('Use my usual brands') && t.includes('Whole wheat bread') && t.includes('Learn my usual brands'), t.slice(0, 500))
await click('Edit Eggs'); await wait(400)
await ev(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Usual amount'));const i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'150');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(200)
await click('Save'); await wait(500)
s = await settings()
const eggs = s.usualBrands.find((b) => b.label === 'Eggs')
check('an amount set by hand is saved and marked', eggs?.grams === 150 && eggs.amount === '3 large eggs' && eggs.byHand === true, eggs)
await click('Remove Bread'); await wait(400)
check('a usual brand can be removed', !(await settings()).usualBrands.some((b) => b.label === 'Bread'))
await click('Add a usual brand'); await wait(400)
await ev(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('When I say'));const i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Bread');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(200)
await click('Pick a food', false); await wait(400)
await ev(`(()=>{const i=[...document.querySelectorAll('input')].at(-1);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'White sandwich');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(900)
await ev(`[...document.querySelectorAll('button')].reverse().find(b=>b.innerText.includes('White sandwich bread'))?.click()`); await wait(400)
await ev(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Usual amount'));const i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'56');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(200)
await click('Save'); await wait(500)
const bread = (await settings()).usualBrands.find((b) => b.label === 'Bread')
check('a usual brand can be added by hand', bread?.foodId === 'f-white' && bread.amount === '2 slices' && bread.byHand, bread)
await shot('05-your-usual-brands-list')

// A later refresh doesn't quietly replace one I set by hand: it starts undone.
await click('Learn my usual brands'); await wait(2200)
check('a refresh offers whole wheat, but leaves my own pick until I accept', await ev(`(()=>{const b=[...document.querySelectorAll('section[aria-label="Changed"] li')].find(l=>l.innerText.startsWith('Bread'));return !!b&&b.querySelector('button[aria-label="Accept Bread"]').getAttribute('aria-pressed')==='false'})()`))
await click('Save changes'); await wait(600)
check('so saving keeps my white bread', (await settings()).usualBrands.find((b) => b.label === 'Bread')?.foodId === 'f-white')

// ---- Off
await click('Your usual brands', false); await wait(500)
await click('Use my usual brands'); await wait(300)
check('the switch turns it off', (await settings()).usualBrandsOff === true)
await click('Back'); await wait(300)
await send('Page.navigate', { url: 'http://localhost:4179/?chat' }); await wait(1600)
await say('I had yogurt')
check('when off, nothing is assumed', !(await lastDraft()).includes('Assumed your usual'), await lastDraft())

// ---- Settings has the button and the link
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
await click('Settings'); await click('Usual brands'); await wait(600)
t = await text()
check('Settings has "Learn my usual brands" and "Your usual brands"', t.includes('Learn my usual brands') && t.includes('Your usual brands'))

w.stop()
await finish()

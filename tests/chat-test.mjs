// Chat Mode: logging by talking. The test Worker's pretend AI answers, and only ever gives names and amounts;
// the numbers must come from My Foods first, then the (pretend) USDA. Made-up data only.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'
import { startWorker, SECRET } from './mf.mjs'
import { mockChat } from '../worker/src/mock.ts'
import { chatItems, chatReply } from '../worker/src/chatItems.ts'

const early = []
function check0(name, ok) { early.push([name, ok]) }

// ---- The Worker's side, on its own
const plate = mockChat('', [], true).items
check0('a photo gives a draft of names and amounts', plate.length === 4 && plate.every((i) => i.name && i.amount > 0 && i.grams > 0))
check0('nothing the AI says carries calories', JSON.stringify(chatItems([{ name: 'Rice', amount: 1, unit: 'cup', grams: 160, calories: 999, protein: 50 }])) === JSON.stringify([{ name: 'Rice', amount: 1, unit: 'cup', grams: 160 }]))
check0('an odd answer becomes "none", keeping the draft', chatReply({ intent: 'eat everything', items: [] }, plate).intent === 'none' && chatReply({ intent: 'eat' }, plate).items.length === 4)
const halfCup = mockChat('The rice is more like half a cup', plate, true).items.find((i) => /rice/i.test(i.name))
check0('"more like half a cup" changes only that amount', halfCup?.amount === 0.5 && halfCup.unit === 'cup')
check0('"also add three pieces of bread" adds to the end', mockChat('Also add three pieces of bread', plate, true).items.map((i) => i.name).at(-1) === 'Bread, whole wheat')
check0('"remove the coffee" removes it', !mockChat('Remove the coffee', plate, true).items.some((i) => /coffee/i.test(i.name)))
check0('"log it" and "undo" are understood', mockChat('log it', plate, false).intent === 'log' && mockChat('take that back', [], false).intent === 'undo')

const w = await startWorker(8799)
const { send, ev, shot, click, byAria, text, chooseFiles, check, finish } = await openChrome(9431, S + '/shots-chat')
for (const [name, ok] of early) check(name, ok)

// A small made-up "photo".
const png = (() => {
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(16, 0); ihdr.writeUInt32BE(16, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc(16 * (1 + 16 * 3), 0x80)
  for (let y = 0; y < 16; y++) raw[y * 49] = 0
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
})()
const PHOTO = S + '/chat-plate.png'
writeFileSync(PHOTO, png)

await send('Network.enable')
// The real food database stays out of it, so the answers are always the same.
await send('Network.setBlockedURLs', { urls: ['*openfoodfacts*'] })
// Count what goes to the AI.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__ai=[];const f=window.fetch;window.fetch=(u,o)=>{if(String(u).includes('/ai/'))window.__ai.push(JSON.parse(o?.body||'{}'));return f(u,o)}` })
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.navigate', { url: 'http://localhost:4179/?chat' }); await wait(1500)

const put = (dbName, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const all = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const g=d.transaction('${table}').objectStore('${table}').getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const now = Date.now()
await put('food-log-shared', 'device', [{ id: 'main', workerUrl: w.url, appSecret: SECRET }])
// My own rice, with numbers USDA doesn't have: it must win over USDA.
// Two ketchups: the Heinz one is logged most, usually 34 g. It must be "my usual" for plain "ketchup".
await put('food-log-shared', 'foods', [
  { id: 'f-my-rice', name: 'White rice, cooked', per100g: { calories: 200, protein: 4, carbs: 44, fat: 0.5 }, defaultServingGrams: 160, source: 'user', shared: true },
  { id: 'f-heinz', name: 'Tomato Ketchup', brand: 'Heinz', per100g: { calories: 100, protein: 1.2, carbs: 25, fat: 0.1 }, defaultServingGrams: 17, source: 'user', shared: true },
  { id: 'f-other-ketchup', name: 'Ketchup, no salt added', per100g: { calories: 104, protein: 1, carbs: 27, fat: 0.1 }, defaultServingGrams: 17, source: 'user', shared: true },
])
await put('food-log-profile-test', 'habits', [
  { foodId: 'f-my-rice', lastUsedAt: now - 864e5, useCount: 4 },
  { foodId: 'f-heinz', lastUsedAt: now - 2 * 864e5, useCount: 9, usualGrams: 34 },
  { foodId: 'f-other-ketchup', lastUsedAt: now - 3600e3, useCount: 2 },
])
await put('food-log-profile-test', 'settings', [{ id: 'main', calories: 2000, protein: 150, carbs: 200, fat: 60 }])
await put('food-log-profile-test', 'meals', [{ id: 'm-usual', name: 'Usual breakfast', meal: 'breakfast', createdAt: now, items: [{ name: 'Oatmeal, cooked', grams: 240, calories: 170, protein: 6, carbs: 29, fat: 3.6 }, { name: 'Banana', grams: 118, calories: 105, protein: 1.3, carbs: 27, fat: 0.4 }] }])
// The hello from the first visit was before these targets; start the day's chat again.
await ev(`new Promise((res)=>{const q=indexedDB.open('food-log-profile-test');q.onsuccess=()=>{const d=q.result;const t=d.transaction('chat','readwrite');t.objectStore('chat').clear();t.oncomplete=()=>{d.close();res()}}})`)
await send('Page.reload'); await wait(1800)

const say = async (words, ms = 1800) => { await byAria('Message', words); await click('Send'); await wait(ms) }
const drafts = () => ev(`[...document.querySelectorAll('section[aria-label="Draft"]')].map(s=>({ text: s.innerText, open: !!s.querySelector('button') && [...s.querySelectorAll('button')].some(b=>b.innerText.trim()==='Log it'), changed: [...s.querySelectorAll('tr[data-changed]')].map(r=>r.innerText.split(String.fromCharCode(10))[0]), rows: s.querySelectorAll('tbody tr').length - 1 }))`)
const last = async () => (await drafts()).at(-1)
const entries = () => all('food-log-profile-test', 'entries')
const barText = () => ev(`[...document.querySelectorAll('header [aria-label^="Calories"], header [aria-label^="Protein"]')].map(b=>b.getAttribute('aria-label')).join(' / ')`)

// ---- Opening
let t = await text()
check('the chat opens first, with the switch', /Fuel Log/.test(t) && /Chat/.test(t) && /Classic/.test(t), t.slice(0, 200))
check('the first message says hello and what is left', /Good (morning|afternoon|evening)\. You have 2,000 calories left and 150 g protein left today/.test(t), t.slice(0, 400))
check('the bars show calories and protein left', /Calories: 2,000 left of 2,000/.test(await barText()) && /Protein: 150 g left of 150 g/.test(await barText()), await barText())
check('suggestions are there', /What's left today\?/.test(t) && /Show today/.test(t) && /Log my usual/.test(t))
await shot('1-open')

// ---- A photo makes a draft
await chooseFiles('input[type=file]', [PHOTO]); await wait(2500)
let d = await last()
check('a photo gives a draft card, not logged yet', d && /Draft · Not logged yet/i.test(d.text) && d.rows === 4 && d.open, JSON.stringify(d))
check('the draft shows each food, calories, protein and a total', /Chicken breast/.test(d.text) && /Total/.test(d.text) && /Protein/.test(d.text), d.text)
check('My Foods comes before USDA (my rice is 200 per 100 g)', (() => { const m = d.text.match(/White rice, cooked\s+(?:Your usual\s+)?1 cup · (\d+) g\s+(\d+)/); return m && Math.abs(Number(m[1]) * 2 - Number(m[2])) <= 2 })(), d.text)
check('the meal is guessed from the time', /Breakfast|Lunch|Dinner|Snack/.test(await ev(`document.querySelector('section[aria-label="Draft"] select')?.selectedOptions[0]?.text`)))
check('nothing is in the diary yet', (await entries()).length === 0)
check('the photo went to the AI', !!(await ev('window.__ai.at(-1).image?.data')))
// Since Dec 4 2026 the AI is shown the draft's numbers and my foods' servings, to understand what is meant; it still
// never sends numbers back that are used (the app works them all out).
check('the AI is sent no diary, only words, the draft, the photo and food names with servings', (await ev('JSON.stringify(window.__ai.map(a=>Object.keys(a)))')).match(/"[a-zA-Z]+"/g).every((k) => ['"message"', '"draft"', '"image"', '"myFoods"', '"pairs"'].includes(k)))
await shot('2-photo-draft')

// ---- Fixing it by talking
await say("That doesn't look right", 2500)
d = await last()
check('"that doesn\'t look right" looks at the photo again', (await ev('!!window.__ai.at(-1).image?.data')) && /Coleslaw/.test(d.text) && d.changed.length === 1 && /Coleslaw/.test(d.changed[0]), JSON.stringify(d))
await say("That's not coleslaw, it's salad", 2500)
d = await last()
check('"that\'s not X, it\'s Y" swaps the item', /Mixed green salad/.test(d.text) && !/Coleslaw/.test(d.text) && d.changed.length === 1, JSON.stringify(d))
await say('The rice is more like half a cup', 2500)
d = await last()
check('"the rice is more like half a cup" changes only the rice', /White rice, cooked\n(?:Your usual\n)?0.5 cup/.test(d.text) && d.changed.length === 1 && /rice/i.test(d.changed[0]) && d.rows === 4, JSON.stringify(d))
await say('Also add three pieces of bread', 2500)
d = await last()
check('"also add three pieces of bread" adds without starting over', d.rows === 5 && /Bread/.test(d.text) && /Chicken/.test(d.text) && d.changed.length === 1, JSON.stringify(d))
await say('Remove the coffee', 2500)
d = await last()
check('"remove the coffee" removes it', d.rows === 4 && !/Coffee/.test(d.text), JSON.stringify(d))
const ds = await drafts()
check('each change is a new card, and only the newest can be logged', ds.length === 6 && ds.filter((x) => x.open).length === 1 && ds.at(-1).open, JSON.stringify(ds.map((x) => x.open)))
check('changed rows are highlighted in soft yellow', (await ev(`getComputedStyle(document.querySelectorAll('section[aria-label="Draft"]')[2].querySelector('tr[data-changed]')).backgroundColor`)) === 'rgb(255, 244, 194)')
check('the newest message is in view', await ev(`(()=>{const l=document.querySelector('[role=log]');return l.scrollHeight-l.scrollTop-l.clientHeight<4})()`))
check('still nothing in the diary', (await entries()).length === 0)
await shot('3-corrected')

// ---- Log it, then Undo
const total = Number((await last()).text.match(/Total\s+([\d,]+)/)[1].replace(',', ''))
await ev(`[...[...document.querySelectorAll('section[aria-label="Draft"]')].at(-1).querySelectorAll('button')].find(b=>b.innerText.trim()==='Log it').click()`); await wait(1200)
let e = await entries()
t = await text()
check('Log it saves exactly the draft', e.length === 4 && Math.round(e.reduce((a, x) => a + x.calories, 0)) === total, `${e.length} ${total}`)
check('the logged card says where, how many and how much', new RegExp(`Logged to (Breakfast|Lunch|Dinner|Snack) · 4 items · ${total.toLocaleString('en-US')} cal`).test(t), t.slice(-500))
check('the bars move right away', new RegExp(`Calories: ${(2000 - total).toLocaleString('en-US')} left`).test(await barText()), await barText())
check('the logged draft can no longer be logged', !(await last()).open)
await shot('4-logged')
await ev(`[...document.querySelectorAll('section[aria-label="Logged"] button')].at(-1).click()`); await wait(900)
check('Undo removes exactly those entries', (await entries()).length === 0 && /Taken back/.test(await text()))
check('the bars go back', /Calories: 2,000 left/.test(await barText()), await barText())

// ---- Typing, "log it" and "take that back"
await say('2 eggs and toast', 2500)
d = await last()
check('typed food gives a draft with real numbers', d.rows === 2 && /Egg/.test(d.text) && !/no numbers found/.test(d.text), d.text)
const before = (await ev('window.__ai.length'))
await say('log it', 1200)
check('"log it" logs the draft, on the phone', (await entries()).length === 2 && (await ev('window.__ai.length')) === before)
await say('take that back', 1200)
check('"take that back" undoes it, on the phone', (await entries()).length === 0 && /Done\. I took back the 2 foods/.test(await text()) && (await ev('window.__ai.length')) === before)

// ---- Quick answers without the AI
await click("What's left today?"); await wait(500)
check('"what\'s left today" answers at once', /You have 2,000 calories left and 150 g protein left\./.test(await text()))
await click('Show today'); await wait(500)
check('"show today" shows the day', /Today so far/i.test(await text()) && /Nothing logged yet today/.test(await text()))
check('none of these asked the AI', (await ev('window.__ai.length')) === before)

// ---- Usual breakfast, from the saved meal
await say('Log my usual breakfast', 900)
d = await last()
check('"log my usual breakfast" drafts the saved meal', /Oatmeal/.test(d.text) && /Banana/.test(d.text) && /Total\s+275/.test(d.text), d.text)

// ---- Edit by hand
await ev(`[...[...document.querySelectorAll('section[aria-label="Draft"]')].at(-1).querySelectorAll('button')].find(b=>b.innerText.trim()==='Edit').click()`); await wait(300)
await byAria('Grams of Banana', '236')
await ev(`[...[...document.querySelectorAll('section[aria-label="Draft"]')].at(-1).querySelectorAll('button')].find(b=>b.innerText.trim()==='Done').click()`); await wait(900)
d = await last()
check('Edit changes the amount, as a new draft with the row lit', /Total\s+380/.test(d.text) && d.changed.length === 1 && /Banana/.test(d.changed[0]), JSON.stringify(d))

// ---- No internet: a friendly message, and the draft stays
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
await say('Remove the banana', 2500)
t = await text()
check('no internet gives a friendly message and keeps the draft', /No internet|Can't reach/.test(t) && /Your draft is still here/.test(t) && (await last()).open && /Banana/.test((await last()).text), t.slice(-400))
await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })

// ---- Never "not counted": a simpler search, my usual, an AI estimate, and tapping a row to change it
await say('log it', 1200)
await say('take that back', 1200)
check('the worker side: "ketchup" alone says no amount was given', mockChat('ketchup', [], false).items[0]?.amountGiven === false && mockChat('2 ketchup', [], false).items[0]?.amountGiven === undefined)
await say('chunk light tuna and ketchup and mystery stew', 4000)
d = await last()
const rowOf = (name) => d.text.split(String.fromCharCode(10)).findIndex((l) => l.includes(name))
check('every food gets numbers: nothing is left "not counted"', d.rows === 3 && !/no numbers/.test(d.text) && !/not counted/.test(d.text), d.text)
check('tuna is found by searching simpler words, and says "Closest match"', /Fish, tuna, light, canned in water/.test(d.text) && /Closest match/.test(d.text), d.text)
check('plain "ketchup" picks the one I log most, with "Your usual"', /Tomato Ketchup/.test(d.text) && !/no salt added/.test(d.text) && /Your usual/.test(d.text), d.text)
check('with no amount said, my usual amount (34 g) is used', /usual amount/.test(d.text) && /34 g/.test(d.text) && rowOf('34 g') >= rowOf('Tomato Ketchup'), d.text)
check('a food no database has gets an AI estimate, marked as one', /AI estimate/.test(d.text) && /stew/i.test(d.text), d.text)
check('the note says which one is an estimate', /is an AI estimate/.test(await text()))
await shot('8-usual-and-estimate')
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(500)
check('desktop: the tags fit', await ev('document.documentElement.scrollWidth <= innerWidth'))
await shot('8b-usual-desktop')
await send('Emulation.setDeviceMetricsOverride', PHONE); await wait(400)
// Tap the estimated row and pick a real food instead.
await ev(`[...document.querySelectorAll('section[aria-label="Draft"]')].at(-1).querySelector('button[aria-label^="Change"][aria-label*="tew"]').click()`); await wait(500)
check('tapping a food opens the food finder', await ev(`!!document.querySelector('input[aria-label="Find a food"]')`))
await byAria('Find a food', 'egg'); await wait(2500)
await ev(`[...document.querySelectorAll('ul[aria-label="Matching foods"] button')].find(b=>/Egg/.test(b.innerText)).click()`); await wait(1200)
d = await last()
check('picking a different food changes just that row, as a new draft', d.rows === 3 && /Egg/.test(d.text) && !/AI estimate/.test(d.text) && d.changed.length === 1 && /Egg/.test(d.changed[0]) && /Tomato Ketchup/.test(d.text), JSON.stringify(d))
check('still nothing logged until "Log it"', (await entries()).length === 0)
await shot('9-changed-row')
const tagged = (await entries()).length
await ev(`[...[...document.querySelectorAll('section[aria-label="Draft"]')].at(-1).querySelectorAll('button')].find(b=>b.innerText.trim()==='Log it').click()`); await wait(1200)
check('Log it saves the three foods', (await entries()).length === tagged + 3)
await say('take that back', 1200)

// ---- The chat is kept for the day
const count = await ev(`document.querySelectorAll('[role=log] > div > *').length`)
await send('Page.reload'); await wait(1800)
check('the conversation is still there after closing the app', (await ev(`document.querySelectorAll('[role=log] > div > *').length`)) === count && ((await text()).match(/Good (morning|afternoon|evening)/g) ?? []).length === 1)
const chat = await all('food-log-profile-test', 'chat')
const outbox = JSON.stringify(await all('food-log-profile-test', 'outbox'))
check('the chat and its photo never go into sync', chat.length > 10 && !outbox.includes('"chat"') && !outbox.includes('base64'))

// ---- Desktop size
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(600)
check('desktop: nothing runs off the side', await ev('document.documentElement.scrollWidth <= innerWidth'))
await shot('5-desktop')
await send('Emulation.setDeviceMetricsOverride', PHONE); await wait(400)
check('phone: nothing runs off the side', await ev('document.documentElement.scrollWidth <= innerWidth'))

// ---- Classic, saved with the profile
await click('Classic'); await wait(800)
check('Classic shows the five tabs', /Today/.test(await text()) && (await ev(`!!document.querySelector('nav')`)))
check('the choice is saved with the profile (so it syncs)', (await all('food-log-profile-test', 'settings'))[0]?.uiMode === 'classic' && JSON.stringify(await all('food-log-profile-test', 'outbox')).includes('uiMode'))
await send('Page.reload'); await wait(1800)
check('Classic is remembered', (await ev(`!!document.querySelector('nav')`)) && !(await ev(`!!document.querySelector('[role=log]')`)))
await shot('6-classic')
await click('Open chat'); await wait(700)
check('the chat button in Classic opens the chat', (await ev(`!!document.querySelector('[role=log]')`)) && /Logged to/.test(await text()))
check('the chat opens ready to type: the cursor is in its message box', (await ev(`document.activeElement?.getAttribute('aria-label')`)) === 'Message', await ev(`document.activeElement?.outerHTML?.slice(0,120)`))
await shot('7-chat-over-classic')
const overlay = () => ev(`(()=>{const sw=document.querySelector('[aria-label="How the app looks"]');const x=[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Close chat');const l=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Open in Chat every time');const r=l?.getBoundingClientRect();return {sw:!!sw,x:!!x,link:!!l,linkSeen:!!r&&r.width>0&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1,fits:document.documentElement.scrollWidth<=innerWidth}})()`)
const ph = await overlay()
check('phone: the chat over Classic shows only the ×, no Chat | Classic switch', !ph.sw && ph.x, JSON.stringify(ph))
check('phone: "Open in Chat every time" is at the bottom and fits', ph.link && ph.linkSeen && ph.fits, JSON.stringify(ph))
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(600)
const dk = await overlay()
check('desktop: the chat panel shows only the ×, with the link, and fits', !dk.sw && dk.x && dk.link && dk.linkSeen && dk.fits, JSON.stringify(dk))
await shot('7b-chat-over-classic-desktop')
await send('Emulation.setDeviceMetricsOverride', PHONE); await wait(500)
await click('Close chat'); await wait(400)
check('and it closes again', !(await ev(`!!document.querySelector('[role=log]')`)))
// The bar's text box itself: tapping it (it gets the cursor) opens the chat, with the cursor moved into the chat's box.
check('the chat bar is a real text box saying "Ask Fuel Log anything"', (await ev(`document.querySelector('input[aria-label="Ask Fuel Log anything"]')?.placeholder`)) === 'Ask Fuel Log anything')
// (A test browser in the background gets no focus events, so the tap is a focus plus a click, as on a phone.)
await ev(`(()=>{const i=document.querySelector('input[aria-label="Ask Fuel Log anything"]');i.focus();i.click()})()`); await wait(600)
check('tapping the bar opens the chat, ready to type', (await ev(`!!document.querySelector('[role=log]')`)) && (await ev(`document.activeElement?.getAttribute('aria-label')`)) === 'Message')
await ev(`document.activeElement.blur()`)
await click('Close chat'); await wait(400)
await click('Open chat'); await wait(500)
await click('Open in Chat every time'); await wait(800)
check('"Open in Chat every time" makes Chat the way the app opens', (await all('food-log-profile-test', 'settings'))[0]?.uiMode === 'chat' && !(await ev(`!!document.querySelector('nav')`)))
check('full Chat mode still has the Chat | Classic switch', await ev(`!!document.querySelector('[aria-label="How the app looks"]')`))
await send('Page.reload'); await wait(1800)
check('and Chat is remembered', (await ev(`!!document.querySelector('[role=log]')`)) && !(await ev(`!!document.querySelector('nav')`)))

// ---- The hello is drawn live from the bars: food that arrives later (as from sync), a first name only, and one rounding
const hello = () => ev(`document.querySelector('[role=log] p')?.innerText ?? ''`)
const helloLeft = (h) => (h.match(/You have (.+?) today\./) ?? [])[1]
const barLeft = async () => { const b = await barText(); return `${b.match(/Calories: ([\d,]+) left/)?.[1]} calories left and ${b.match(/Protein: ([\d,]+) g left/)?.[1]} g protein left` }
await ev(`new Promise((res)=>{const q=indexedDB.open('food-log-profile-test');q.onsuccess=()=>{const d=q.result;const t=d.transaction('entries','readwrite');t.objectStore('entries').clear();t.objectStore('entries').put({ id: 'e-synced', date: '${new Date().toLocaleDateString('en-CA')}', meal: 'lunch', name: 'Made-up lunch', grams: 300, calories: 1212, protein: 53.5, carbs: 100, fat: 40, createdAt: ${now} });t.oncomplete=()=>{d.close();res()}}})`)
await put('food-log-shared', 'device', [{ id: 'main', workerUrl: w.url, appSecret: SECRET, people: [{ id: 'test', name: 'Alex Miller', isMain: true }] }])
await send('Page.reload'); await wait(1800)
let h = await hello()
check('the hello uses what is left after food already logged, not the daily goal', /You have 788 calories left and 96 g protein left today/.test(h), h)
check('the hello uses the first name only', /^Good (morning|afternoon|evening), Alex\. You have/.test(h), h)
check('protein left rounds the same way: 150 − 54 (53.5 eaten) is 96, in the bar too', /Protein: 96 g left of 150 g/.test(await barText()), await barText())
check('the hello and the bars say the same', helloLeft(h) === (await barLeft()), `${h} | ${await barText()}`)
await say('2 eggs and toast', 2500)
await say('log it', 1200)
h = await hello()
check('the hello changes when food is logged with the chat open', !/788 calories/.test(h) && helloLeft(h) === (await barLeft()), `${h} | ${await barText()}`)
await say('take that back', 1200)
h = await hello()
check('and changes back when it is taken back', /788 calories left and 96 g protein left/.test(h) && helloLeft(h) === (await barLeft()), `${h} | ${await barText()}`)
await shot('8-live-hello')
await click('Classic'); await wait(800)
const todayCard = await text()
check('Today says the same 96 g protein left', /Protein left\s*96g/.test(todayCard), todayCard.slice(0, 600))

w.stop()
finish()

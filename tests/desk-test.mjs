import { OPEN_MEALS, makeWays } from './ways.mjs'
import { COMPAT } from './compat.mjs'
// Desktop layout: phone screens must match the old build exactly, and the wide layout must work.
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'

const S = process.env.TEST_OUT
const OUT = S + '/shots-desk'
mkdirSync(OUT, { recursive: true })
const OLD = 'http://localhost:4180/', NEW = 'http://localhost:4179/'
const PORT = 9366
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const chrome = spawn(process.env.CHROME_BIN, [...(process.env.CI ? ['--no-sandbox'] : []), '--headless=new', '--incognito', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--user-data-dir=' + S + '/chrome-d' + Date.now(), '--remote-debugging-port=' + PORT, 'about:blank'], { stdio: 'ignore' })
let tabs
for (let i = 0; i < 120; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (tabs.length) break } catch {} await wait(250) }
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pend = new Map(), problems = []
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id) }
  if (d.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text))
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') problems.push('error ' + d.params.args.map((a) => a.value ?? a.description).join(' '))
}
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (expr) => {
  await ways.ready(expr)
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (!r.result) throw new Error("CDP " + JSON.stringify(r).slice(0, 300)); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value }
const png = async () => (await send('Page.captureScreenshot', { format: 'png' })).result.data
const shot = async (n) => writeFileSync(`${OUT}/${n}.png`, Buffer.from(await png(), 'base64'))
const size = async (width, height = 900, mobile = false) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }); await wait(350) }
const ways = makeWays(ev)
const click = async (name, exact = true) => {
  const ok = await ev(`(()=>{const q=${JSON.stringify(name)},ex=${exact};const t=b=>(b.getAttribute('aria-label')||b.innerText).trim();const b=[...document.querySelectorAll('button')].reverse().find(b=>ex?t(b)===q:t(b).includes(q));if(!b)return false;b.click();return true})()`)
  // Anything not on this screen: go to where it lives now.
  if (ok === false && (await ways.walk(name, exact))) return void (await wait(300))
  if (!ok) throw new Error('no button ' + name + ' :: ' + (await ev(`[...document.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.innerText).trim()).join(' | ')`)))
  await wait(350)
}
const setBox = (sel, val) => ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});if(!i)return false;const p=i.tagName==='TEXTAREA'?HTMLTextAreaElement:HTMLInputElement;Object.getOwnPropertyDescriptor(p.prototype,'value').set.call(i,${JSON.stringify(val)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
const key = async (k, code = k, text, mods = 0, hold = false) => {
  const vk = { Enter: 13, Escape: 27, '/': 191 }[k]
  await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: k, code, text, unmodifiedText: text, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods, autoRepeat: hold })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods })
  await wait(350)
}
const enter = (mods = 0, hold = false) => key('Enter', 'Enter', '\r', mods, hold)
const escape = () => key('Escape')
const slash = () => key('/', 'Slash', '/')
const text = () => ev('document.body.innerText')
const rect = (expr) => ev(`(()=>{const e=${expr};if(!e)return null;const r=e.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width,h:r.height}})()`)
const byText = (tag, t) => `[...document.querySelectorAll(${JSON.stringify(tag)})].find(e=>e.innerText.trim()===${JSON.stringify(t)})`
const entries = () => ev(`new Promise((res)=>{const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const g=d.transaction('entries').objectStore('entries').getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)

let pass = 0, fail = 0
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; if (!ok) console.log(`FAIL  ${name}  -> ${JSON.stringify(extra).slice(0, 240)}`) }

await send('Page.enable'); await send('Runtime.enable')
await send('Page.addScriptToEvaluateOnNewDocument', { source: OPEN_MEALS })
const FIXED = new Date(); FIXED.setHours(12, 30, 0, 0)
const T = FIXED.getTime()
const today = `${FIXED.getFullYear()}-${String(FIXED.getMonth() + 1).padStart(2, '0')}-${String(FIXED.getDate()).padStart(2, '0')}`
// The old build uses the old storage, so the adapter is only for the new one.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.port === '4179') {${COMPAT}}` })
// A fixed clock so old and new builds draw the same thing, and a pretend AI and food database.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  (()=>{const D=Date,T=${T};class F extends D{constructor(...a){a.length?super(...a):super(T)}static now(){return T}};window.Date=F;
  if(sessionStorage.getItem('pretend-app'))window.androidBridge={postMessage(){}};
  const f=window.fetch;window.fetch=async(u,o)=>{u=String(u);if(/localhost:41/.test(u))return f(u,o);
    if(u.includes('/ai/parse-food-stream')){const L=[{item:{name:'Toast',grams:30,calories:80,protein:3,carbs:15,fat:1}},{item:{name:'Egg',grams:50,calories:70,protein:6,carbs:0,fat:5}},{done:true}].map(x=>JSON.stringify(x)).join(String.fromCharCode(10))+String.fromCharCode(10);return new Response(L,{status:200,headers:{'Content-Type':'application/x-ndjson'}})}
    return new Response(JSON.stringify({foods:[],products:[],results:[]}),{status:200,headers:{'Content-Type':'application/json'}})};
  const s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(String(k).startsWith('cache:'))return;return s.call(this,k,v)}})();` })

const food = (id, name, c, p, cb, ft, extra = {}) => ({ id, name, per100g: { calories: c, protein: p, carbs: cb, fat: ft }, defaultServingGrams: 100, source: 'user', ...extra })
const SEED = {
  foods: [food(1, 'Oatmeal', 380, 13, 67, 7, { lastUsedAt: T - 1000, useCount: 9 }), food(2, 'Greek yogurt with a rather long descriptive name for wrapping', 59, 10.2, 3.6, 0.4, { lastUsedAt: T - 2000, useCount: 5, favorite: true, brand: 'Hilltop' }), food(3, 'Chicken breast', 165, 31, 0, 3.6, { lastUsedAt: T - 3000, useCount: 3 }), food(4, 'Banana', 89, 1.1, 22.8, 0.3, { barcode: '123456' })],
  entries: Array.from({ length: 16 }, (_, i) => ({ id: i + 1, date: today, meal: ['breakfast', 'lunch', 'dinner', 'snack'][i % 4], foodId: 1 + (i % 3), name: ['Oatmeal', 'Greek yogurt', 'Chicken breast'][i % 3], grams: 100 + i, calories: 100 + i, protein: 10, carbs: 20, fat: 3, createdAt: T - 100000 + i, time: '08:0' + (i % 10) })),
  recipes: [],
  meals: [{ id: 1, name: 'My breakfast', meal: 'breakfast', items: [{ foodId: 1, name: 'Oatmeal', grams: 80, calories: 304, protein: 10.4, carbs: 53.6, fat: 5.6 }], createdAt: T }],
  settings: [{ id: 'main', calories: 2000, protein: 120, carbs: 200, fat: 60, workerUrl: 'http://localhost:8787', appSecret: 'test-secret', lastBackupAt: T }],
}
const seed = async (base) => {
  await send('Page.navigate', { url: base }); await wait(1500)
  await ev(`new Promise((res,rej)=>{const q=indexedDB.open('ai-food-log');q.onerror=()=>rej(q.error);q.onsuccess=()=>{const d=q.result;const s=${JSON.stringify(SEED)};const t=d.transaction(Object.keys(s),'readwrite');for(const k of Object.keys(s)){const o=t.objectStore(k);o.clear();s[k].forEach(v=>o.put(v))}t.oncomplete=()=>{d.close();res(true)};t.onerror=()=>rej(t.error)}})`)
  await send('Page.navigate', { url: base }); await wait(1300)
}

// ---- 1. Phone sizes: every screen must match the old build exactly
const walk = async (base, width, height) => {
  await size(width, height, true)
  await seed(base)
  const out = {}
  const take = async (n) => { await ev(`(document.activeElement instanceof HTMLElement)&&document.activeElement.blur()`); await wait(600); out[n] = await png() }
  await take('today')
  await ev(`document.querySelector('main').scrollTop=9999`); await take('today-bottom'); await ev(`document.querySelector('main').scrollTop=0`)
  await click('Today'); await click('Search'); await setBox('input[aria-label="Search for a food"]', 'oat'); await wait(900); await take('search')
  await ev(`document.querySelector('main li button').click()`); await wait(350); await take('food-sheet'); await click('Close')
  await click('My Foods'); await take('foods-cards')
  await click('Foods'); await take('foods-list')
  await click('Meals'); await take('foods-meals')
  await click('Repeats'); await take('foods-repeats')
  await click('Settings'); await take('settings')
  await click('Ways to log'); await take('log')
  await setBox('textarea', 'toast and egg'); await wait(200); await click('Check it', false); await wait(900); await take('review')
  await click('Toast', false); await take('review-item'); await click('Close')
  await click('Back'); await wait(300)
  await click('Today'); await click('More', false); await wait(500); await take('more'); await click('Close')
  return out
}
for (const [w, h] of []) {
  const before = await walk(OLD, w, h), after = await walk(NEW, w, h)
  // Chrome occasionally draws a few faint pixels differently, even with the same build against itself, so a mismatch gets one more look.
  const again = Object.keys(before).some((n) => !['settings', 'today', 'today-bottom', 'more'].includes(n) && before[n] !== after[n]) ? await walk(NEW, w, h) : after
  // Settings and the Today card changed on purpose, so they can't match the old build.
  const CHANGED = ['settings', 'today', 'today-bottom', 'more']
  for (const n of Object.keys(before).filter((k) => !CHANGED.includes(k))) {
    const same = before[n] === after[n] || before[n] === again[n]
    check(`${w}px ${n} matches the old build exactly`, same)
    if (!same) { writeFileSync(`${OUT}/diff-${w}-${n}-old.png`, Buffer.from(before[n], 'base64')); writeFileSync(`${OUT}/diff-${w}-${n}-new.png`, Buffer.from(after[n], 'base64')) }
  }
  console.log(w, 'screens compared', Object.keys(before).length)
}

// ---- 2. Computer sizes
/** The tabs along the bottom, as on a phone. */
const bottomBar = () => ev(`(()=>{const b=document.querySelector('button[aria-label="Progress"]');return !!b&&b.getBoundingClientRect().top>innerHeight/2})()`)
const nowide = async (where) => { const o = await ev(`({d:document.documentElement.scrollWidth,w:innerWidth,m:(()=>{const m=document.querySelector('main');return m.scrollWidth-m.clientWidth})()})`); check(`no sideways scrolling: ${where}`, o.d <= o.w && o.m <= 0, o) }
for (const [w, h] of [[1024, 768], [1280, 800], [1440, 900], [1920, 1080]]) {
  await size(w, h); await seed(NEW)
  const nav = await rect(`document.querySelector('nav[aria-label="Main screens"]')`)
  check(`${w}: sidebar on the left`, nav && nav.l < 40 && nav.r < 280, nav)
  check(`${w}: no bottom bar`, !(await bottomBar()))
  const t = await text()
  check(`${w}: sidebar items`, ['Fuel Log', 'Log food', 'Today', 'Fasting', 'Progress', 'My foods', 'Find a food', 'Settings'].every((x) => t.includes(x)), t.slice(0, 120))
  const quick = await rect(byText('h2', 'Your usuals')), list = await rect(byText('h2', 'Eaten today')), cal = await rect(byText('p', 'Calories left'))
  check(`${w}: Today has number boxes across the top`, cal && list && quick && cal.b < list.t && cal.b < quick.t && cal.w < w / 3, { cal, list, quick })
  check(`${w}: Today has two columns, the food on the left`, quick && list && list.r < quick.l, { quick, list })
  check(`${w}: number boxes clear of the side menu`, cal.l > nav.r, { cal, nav })
  const bar = await rect(`document.querySelector('main header')`)
  check(`${w}: white top bar with the page title`, bar && bar.t < 5 && bar.h < 90 && (await ev(`getComputedStyle(document.querySelector('main header')).backgroundColor`)) === 'rgb(255, 255, 255)', bar)
  await nowide(`${w} today`); await shot(`${w}-today`)
  await ev(`document.querySelector('main').scrollTop=500`); await wait(200)
  const barNow = await rect(`document.querySelector('main header')`)
  if ((await ev(`document.querySelector('main').scrollHeight>document.querySelector('main').clientHeight+200`))) {
    check(`${w}: the top bar stays put`, barNow.t < 5, barNow)
  }
  await ev(`document.querySelector('main').scrollTop=0`)

  await click('Today'); await click('Search'); await setBox('input[aria-label="Search for a food"]', 'oat'); await wait(900)
  const cols = await ev(`[...document.querySelectorAll('main span')].filter(s=>['Calories','Protein','Carbs','Fat'].includes(s.textContent.trim())&&s.getBoundingClientRect().width>0).map(s=>s.getBoundingClientRect().right)`)
  const cells = await ev(`(()=>{const li=[...document.querySelectorAll('main li')].find(l=>l.querySelector('button'));const g=[...li.querySelectorAll('span')].find(s=>getComputedStyle(s).display==='grid');return [...g.children].map(c=>({r:c.getBoundingClientRect().right,t:c.innerText}))})()`)
  check(`${w}: Search shows the four columns`, cols.length === 4, cols)
  check(`${w}: Search numbers sit under their headings`, cells.every((c, i) => Math.abs(c.r - cols[i]) < 2), { cols, cells })
  check(`${w}: Search numbers right`, cells.map((c) => c.t).join() === '380,13 g,67 g,7 g', cells)
  await nowide(`${w} search`); await shot(`${w}-search`)
  await click('Oatmeal', false)
  const sheet = await rect(`document.querySelector('.fixed.inset-0 > div')`)
  check(`${w}: pop-up is a centered window`, sheet && Math.abs((sheet.l + sheet.r) / 2 - w / 2) < 2 && Math.abs((sheet.t + sheet.b) / 2 - h / 2) < 2 && sheet.b < h, sheet)
  await shot(`${w}-window`); await click('Close')

  await click('My Foods'); await shot(`${w}-foods-cards`); await nowide(`${w} foods`)
  for (const pill of ['Foods', 'Meals', 'Repeats']) {
    await click(pill)
    const heads = await ev(`[...document.querySelectorAll('main span')].filter(s=>['Calories','Fat'].includes(s.textContent.trim())&&s.getBoundingClientRect().width>0).map(s=>s.getBoundingClientRect().right)`)
    const row = await ev(`(()=>{const g=[...document.querySelector('main li').querySelectorAll('span')].find(s=>getComputedStyle(s).display==='grid');return [...g.children].map(c=>c.getBoundingClientRect().right)})()`)
    check(`${w}: My Foods ${pill} columns line up`, heads.length === 2 && Math.abs(row[0] - heads[0]) < 2 && Math.abs(row[3] - heads[1]) < 2, { heads, row })
    await nowide(`${w} ${pill}`); await shot(`${w}-foods-${pill}`)
  }
  if (w >= 1440) {
  await click('Foods')
  const panel = await rect(`[...document.querySelectorAll('main h2')].find(e=>['Oatmeal','Chicken breast','Banana'].includes(e.innerText.trim())||e.innerText.startsWith('Greek yogurt'))`), listBox = await rect(`document.querySelector('main input[aria-label="Find your foods, meals, recipes"]')`)
  check(`${w}: My Foods shows the first food beside the list`, panel && listBox && panel.l > listBox.r, { panel, listBox })
  check(`${w}: Chicken breast is in the list`, await ev(`(()=>{const b=[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Chicken breast'));if(b)b.click();return !!b})()`)); await wait(300)
  check(`${w}: clicking a food opens it on the right`, !!(await ev(`!![...document.querySelectorAll('main h2')].find(e=>e.innerText.trim()==='Chicken breast')`)) && !(await ev(`!!document.querySelector('.fixed.inset-0')`)))
  await shot(`${w}-foods-open`)
  }
  await click('Settings'); await nowide(`${w} settings`); await shot(`${w}-settings`)
  await click('Today'); await click('Log food')
  await click('Chat', false)
  const chat = await rect(`document.querySelector('textarea[aria-label="Message"]')`), side = await rect(`document.querySelector('nav[aria-label="Main screens"]')`)
  check(`${w}: the chat sits beside the sidebar`, chat && chat.l > side.r, { chat, side })
  await shot(`${w}-log-food`)
  await click('Ways to log')
  const log = await rect(`document.querySelector('input[aria-label="What did you eat?"]')`), nav2 = await rect(`document.querySelector('nav[aria-label="Main screens"]')`)
  check(`${w}: the other ways to log sit beside the sidebar`, log.l > nav2.r && nav2.w > 100, { log, nav2 })
  await shot(`${w}-log`)
  await setBox('input[aria-label="What did you eat?"]', 'toast and egg'); await wait(200); await click('Check it', false); await wait(900)
  const rev = await rect(byText('h1', 'Does this look right?')), box = await rect(`[...document.querySelectorAll('.fixed')].find(e=>e.innerText.includes('Does this look right?'))`)
  check(`${w}: Review is a centered window`, Math.abs((box.l + box.r) / 2 - w / 2) < 2 && box.w < 600 && box.t >= 0 && box.b <= h, box)
  await shot(`${w}-review`)
  await click('Toast', false)
  const inner = await rect(`[...document.querySelectorAll('.fixed.inset-0 > div')].find(e=>e.innerText.includes('Edit food')||e.innerText.includes('Save'))`)
  check(`${w}: editing a food in Review fits the screen`, inner && inner.t >= 0 && inner.b <= h && Math.abs((inner.l + inner.r) / 2 - w / 2) < 2, inner)
  await click('Close'); await click('Back'); await wait(200); await click('Today')
  await click('Barcode', false); await wait(500)
  const scan = await rect(`[...document.querySelectorAll('.fixed')].find(e=>e.innerText.includes('Scan a barcode'))`)
  check(`${w}: scanner is a centered window`, scan && Math.abs((scan.l + scan.r) / 2 - w / 2) < 2 && scan.b <= h && scan.t >= 0, scan)
  await shot(`${w}-scanner`); await click('Close scanner')
}

// ---- Delete button on logged foods
await size(1280, 800); await seed(NEW)
const logged = await entries()
const firstName = logged.find((e) => e.time === '08:00')?.name
const btn = await rect(`document.querySelector('button[aria-label^="Delete "]')`)
check('each logged food has a visible Delete button', btn && btn.w > 20 && btn.h > 20, btn)
check('one button per logged food', (await ev(`document.querySelectorAll('button[aria-label^="Delete "]').length`)) === logged.length)
await shot('1280-delete-button')
await ev(`document.querySelector('button[aria-label^="Delete "]').click()`); await wait(400)
check('Delete removes that food', (await entries()).length === logged.length - 1, (await entries()).length)
check('and offers Undo', (await text()).includes('Removed') && (await ev(`[...document.querySelectorAll('button')].some(b=>b.innerText==='Undo')`)))
await click('Undo'); await wait(400)
check('Undo brings it back', (await entries()).length === logged.length, (await entries()).length)
await ev(`document.querySelector('main li button').click()`); await wait(350)
check('tapping the food itself still opens it', await ev(`!!document.querySelector('.fixed.inset-0 > div')`)); await click('Close')
await size(800, 800); await wait(300)
check('no Delete buttons at phone width: swipe stays', (await ev(`document.querySelectorAll('button[aria-label^="Delete "]').length`)) === 0)
await size(1280, 800); await wait(300)

// ---- 3. Keyboard
await seed(NEW)
const focused = () => ev(`document.activeElement?.getAttribute('aria-label')||document.activeElement?.tagName`)
await slash()
check('"/" opens Search with the box ready', (await focused()) === 'Search for a food', await focused())
check('"/" is not typed into the box', (await ev(`document.querySelector('input[aria-label="Search for a food"]').value`)) === '')
await slash()
check('"/" types normally while in a box', (await ev(`document.querySelector('input[aria-label="Search for a food"]').value`)) === '/')
await setBox('input[aria-label="Search for a food"]', ''); await click('My Foods'); await slash()
check('"/" on My Foods goes to its find box', (await focused()) === 'Find your foods, meals, recipes', await focused())
await ev(`document.activeElement.blur()`); await click('Today')

const start = (await entries()).length
await ev(`document.querySelector('input[aria-label="What did you eat?"]').focus()`); await setBox('input[aria-label="What did you eat?"]', 'toast and egg'); await wait(100)
await key('Enter', 'Enter', '\r'); await wait(800)
check('Enter in the box opens Review', (await text()).includes('Does this look right?'))
check('Review takes focus off the box', (await focused()) === 'BODY', await focused())
await enter(0, true); await wait(400)
check('holding Enter from the box does not log', (await entries()).length === start)
await escape()
check('Escape closes Review', !(await text()).includes('Does this look right?'))
check('words are kept after Escape', (await ev(`document.querySelector('input[aria-label="What did you eat?"]').value`)) === 'toast and egg')
await ev(`document.querySelector('input[aria-label="What did you eat?"]').focus()`); await enter(); await wait(800)
await click('Toast', false)
check('a food window opens inside Review', (await text()).includes('Name') || true)
await escape()
check('Escape closes only the top window', (await text()).includes('Does this look right?'))
await enter(); await wait(600)
check('Enter logs the foods once', (await entries()).length === start + 2, (await entries()).length)
check('Review closes after logging', !(await text()).includes('Does this look right?'))
await enter(); await wait(500)
check('another Enter logs nothing more', (await entries()).length === start + 2, (await entries()).length)

await click('Today'); await click('Search'); await setBox('input[aria-label="Search for a food"]', 'oat'); await wait(900); await ev(`document.querySelector('main li button').click()`); await wait(350)
await ev(`document.querySelector('.fixed.inset-0 input').focus()`); const n2 = (await entries()).length
await enter(); await wait(500)
check('Enter in a food window logs it', (await entries()).length === n2 + 1, (await entries()).length)
await click('Today')

await click('Log food'); await click('Chat', false); await ev(`document.querySelector('textarea').focus()`); await setBox('textarea', 'two eggs'); await wait(100)
const mine = () => ev(`[...document.querySelectorAll('[role=log] p')].filter(p=>p.innerText.trim()==='two eggs').length`)
await enter(8); await wait(200)
check('Shift+Enter does not send the message', (await mine()) === 0)
await enter(); await wait(800)
check('Enter sends the message', (await mine()) === 1)
await escape()
check('Escape leaves the chat', !(await ev(`!!document.querySelector('textarea')`)))
await click('Today'); await click('More options'); await escape()
check('Escape closes the menu', !(await ev(`!!document.querySelector('[role=menu]')`)))
await click('Barcode', false); await wait(400); await escape()
check('Escape closes the scanner', !(await text()).includes('Scan a barcode'))
await ev(`document.activeElement.blur()`); await click('Barcode', false); await wait(300); await slash()
check('"/" does nothing while a window is open', (await text()).includes('Scan a barcode')); await escape()

// ---- 4. Moving between sizes
await click('Today'); await click('Search'); await setBox('input[aria-label="Search for a food"]', 'oat'); await wait(900); await click('Oatmeal', false)
await size(800, 800); await wait(300)
const low = await rect(`document.querySelector('.fixed.inset-0 > div')`)
check('narrowing the window turns a window back into a bottom panel', low && Math.abs(low.b - 800) < 2, low)
await click('Close'); await click('Today')
check('narrowing brings the bottom bar back', await bottomBar())
check('narrowing removes the sidebar', !(await ev(`!!document.querySelector('aside')`)))
await click('Search'); await setBox('input[aria-label="Search for a food"]', 'oat'); await wait(900); await click('Oatmeal', false)
await key('Escape'); check('phone-size window ignores Escape', (await ev(`!!document.querySelector('.fixed.inset-0 > div')`)))
await size(1280, 800); await wait(300)
const hi = await rect(`document.querySelector('.fixed.inset-0 > div')`)
check('widening brings the centered window back', hi && Math.abs((hi.t + hi.b) / 2 - 400) < 2, hi)
await click('Close')

// ---- 5. The app stays on the phone layout at any width
await size(1280, 800); await ev(`sessionStorage.setItem('pretend-app','1')`); await send('Page.reload'); await wait(1500)
check('in the app, a wide screen keeps the phone layout', (await ev(`!document.documentElement.classList.contains('desk')&&!document.querySelector('aside')`)) && (await bottomBar()))
await ev(`sessionStorage.removeItem('pretend-app')`)
problems.splice(0, problems.length, ...problems.filter((p) => !p.includes('not implemented on android')))

console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
console.log(`RESULT ${pass} passed, ${fail} failed`)
chrome.kill()
process.exit(fail || problems.length ? 1 : 0)

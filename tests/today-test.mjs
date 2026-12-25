import { OPEN_MEALS, makeWays } from './ways.mjs'
import { COMPAT } from './compat.mjs'
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'

const S = process.env.TEST_OUT
const OUT = S + '/shots'
mkdirSync(OUT, { recursive: true })
const PORT = 9344
const chrome = spawn(process.env.CHROME_BIN, [...(process.env.CI ? ['--no-sandbox'] : []), '--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + S + '/chrome-t' + Date.now(), '--remote-debugging-port=' + PORT, 'about:blank'], { stdio: 'ignore' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let tabs
for (let i = 0; i < 120; i++) {
  try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (tabs.length) break } catch {}
  await wait(250)
}
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pend = new Map()
const problems = []
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id) }
  if (d.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text))
  if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) problems.push(d.params.type + ' ' + d.params.args.map((a) => a.value ?? a.description).join(' '))
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') problems.push('LOG ' + d.params.entry.text + ' ' + (d.params.entry.url || ''))
}
const __WRAP = ";(()=>{const f=window.fetch;window.fetch=async(u,o)=>{if(String(u).endsWith('/ai/parse-food-stream')){const r=await f(String(u).replace('-stream',''),o);if(!r.ok)return r;const b=await r.json();const t=(b.items||[]).map(item=>JSON.stringify({item})).join(String.fromCharCode(10));return new Response(t+(t?String.fromCharCode(10):'')+JSON.stringify({done:true})+String.fromCharCode(10),{status:200,headers:{'Content-Type':'application/x-ndjson'}})}return f(u,o)};const s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(String(k).startsWith('cache:'))return;return s.call(this,k,v)}})();";
const send = (method, params = {}) => new Promise((r) => { if (method === 'Page.addScriptToEvaluateOnNewDocument') params = { ...params, source: params.source + __WRAP }; const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (expr) => {
  await ways.ready(expr)
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400))
  return r.result.result.value
}
const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, 'base64')) }
const buttons = () => ev(`[...document.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.innerText).split(String.fromCharCode(10)).join(' ')).join(' | ')`)
const ways = makeWays(ev)
const click = async (name, exact = true) => {
  const ok = await ev(`(()=>{const q=${JSON.stringify(name)},ex=${exact};const t=b=>(b.getAttribute('aria-label')||b.innerText).trim();const bs=[...document.querySelectorAll('button')].reverse();const b=bs.find(b=>ex?t(b)===q:t(b).includes(q));if(!b)return false;if(b.disabled)return 'disabled';b.click();return true})()`)
  // Anything not on this screen: go to where it lives now.
  if (ok === false && (await ways.walk(name, exact))) return void (await wait(300))
  if (ok !== true) throw new Error(`button "${name}" ${ok === 'disabled' ? 'disabled' : 'missing'} :: ` + await buttons())
  await wait(350)
}
const setInput = (sel, val) => ev(`(()=>{const i=${sel};if(!i)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(val)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
const fill = async (label, val) => {
  const ok = await setInput(`[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}))?.querySelector('input')`, val)
  if (!ok) throw new Error('no field ' + label)
  await wait(80)
}
const value = (label) => ev(`[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}))?.querySelector('input')?.value`)
const box = `document.querySelector('input[placeholder="What did you eat?"]')`
const type = async (t) => { await setInput(box, t); await wait(120) }
const submit = async () => { await click('Check it') }
const text = () => ev('document.body.innerText')
const dump = () => ev(`new Promise((res,rej)=>{const q=indexedDB.open('ai-food-log');q.onerror=()=>rej(q.error);q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names);const out={version:d.version};let n=names.length;names.forEach(s=>{const g=t.objectStore(s).getAll();g.onsuccess=()=>{out[s]=g.result;if(!--n){d.close();res(out)}}})}})`)

const navHidden = `!document.elementFromPoint(195,830)?.closest('nav')`
let pass = 0, fail = 0
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + extra}`) }
const canon = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x)
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable')
await send('Page.addScriptToEvaluateOnNewDocument', { source: OPEN_MEALS })
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })

// Fake AI + fake speech live only in this test browser. The real worker is never started.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__t = { fail:false, calls:[], items:[
    {name:'Eggs',grams:100,calories:143,protein:12.6,carbs:0.7,fat:9.5},
    {name:'Sourdough toast',grams:60,calories:160,protein:5,carbs:30,fat:1},
    {name:'Test oatmeal',grams:80,calories:300,protein:10,carbs:50,fat:5}], said:'two boiled eggs', speech:true };
  const real = window.fetch.bind(window);
  window.fetch = async (u, o) => {
    u = String(u);
    if (!/localhost:4179/.test(u)) {
      window.__t.calls.push(u);
      if (u.includes('/ai/parse-food')) {
        await new Promise(r=>setTimeout(r,400));
        if (window.__t.fail) throw new TypeError('offline');
        return new Response(JSON.stringify({items:window.__t.items}),{status:200,headers:{'Content-Type':'application/json'}});
      }
      return new Response(JSON.stringify({foods:[],products:[],items:[]}),{status:200,headers:{'Content-Type':'application/json'}});
    }
    return real(u,o);
  };
  class FakeRec { start(){ setTimeout(()=>{ if(window.__t.said) this.onresult?.({results:[[{transcript:window.__t.said}]]}); this.onend?.() },700) } stop(){ this.onend?.() } }
  window.webkitSpeechRecognition = FakeRec; window.SpeechRecognition = undefined;
` })

await send('Page.addScriptToEvaluateOnNewDocument', { source: COMPAT + ";(()=>{const D=Date;const n=new D();n.setHours(12,30,0,0);const off=n.getTime()-D.now();class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.Date=F})();" })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1800)

// ---- A. First open, no data
let t = await text()
check('opens on Today', (await ev(`document.querySelector('[aria-current=page]')?.innerText.trim()`)) === 'Today')
check('the tabs: Today, Fasting, Log, Progress, My foods', (await ev(`[...document.querySelectorAll('nav button')].map(b=>b.innerText.trim()).join()`)) === 'Today,Fasting,Log,Progress,My foods')
check('Log is in the middle of the tabs, on screen', await ev(`(()=>{const r=document.querySelector('nav button[aria-label="Log food"]')?.getBoundingClientRect();return !!r&&r.height>=64&&r.bottom<=innerHeight&&Math.abs((r.left+r.right)/2-innerWidth/2)<2})()`))
check('and no other Log button on Today', (await ev(`[...document.querySelectorAll('button')].filter(b=>/^log( food)?$/i.test((b.getAttribute('aria-label')||b.innerText).trim())).length`)) === 1)
check('Settings is the round button at the top right', await ev(`(()=>{const r=document.querySelector('button[aria-label="Settings"]').getBoundingClientRect();return r.right>innerWidth-24&&r.top<80&&r.width>=44})()`))
check('shows default target, not design numbers', t.includes('2,200') && !/1,550|2,400|96g|163g|51g/.test(t), t.slice(0, 200))
check('no sample foods', !/Eggs \+ toast|Coffee with milk|Chicken rice bowl|Banana/.test(t))
check('the title is Today', (await ev(`document.querySelector('main h1').innerText`)) === 'Today')
await shot('01-empty')

// ---- B. Seed realistic saved data (old shapes) and confirm nothing changes just by looking around
const now = Date.now()
const y = await ev(`(()=>{const d=new Date();d.setDate(d.getDate()-1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()`)
const seed = {
  settings: [{ id: 'main', calories: 1800, protein: 120, carbs: 200, fat: 60, workerUrl: 'http://localhost:8787', appSecret: 'test' }],
  foods: [
    { id: 1, name: 'Test oatmeal', per100g: { calories: 380, protein: 13, carbs: 67, fat: 7 }, defaultServingGrams: 40, usualGrams: 60, source: 'user', lastUsedAt: now - 3600e3, useCount: 9 },
    { id: 2, name: 'Greek yogurt with an unusually long descriptive food name', per100g: { calories: 60, protein: 10, carbs: 4, fat: 0 }, defaultServingGrams: 170, source: 'user', lastUsedAt: now - 7200e3, useCount: 5 },
    { id: 3, name: 'Pinned never logged', per100g: { calories: 100, protein: 1, carbs: 1, fat: 1 }, defaultServingGrams: 100, source: 'user', favorite: true },
    { id: 4, name: 'Chili', per100g: { calories: 120, protein: 9, carbs: 10, fat: 4 }, defaultServingGrams: 300, source: 'recipe', lastUsedAt: now - 86400e3, useCount: 2 },
    { id: 5, name: 'Apple', per100g: { calories: 52, protein: 0.3, carbs: 14, fat: 0.2 }, defaultServingGrams: 150, source: 'user', lastUsedAt: now - 86400e3, useCount: 2 },
    { id: 6, name: 'Rice', per100g: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 }, defaultServingGrams: 200, source: 'user', lastUsedAt: now - 86400e3 * 2, useCount: 2 },
  ],
  entries: [{ id: 1, date: y, meal: 'lunch', foodId: 5, name: 'Apple', grams: 150, calories: 78, protein: 0.5, carbs: 21, fat: 0.3, createdAt: now - 86400e3 }],
  meals: [{ id: 1, name: 'Breakfast bowl', meal: 'breakfast', items: [{ foodId: 1, name: 'Test oatmeal', grams: 60, calories: 228, protein: 7.8, carbs: 40.2, fat: 4.2 }], createdAt: now - 86400e3 }],
  recipes: [],
}
await ev(`new Promise((res,rej)=>{const s=${JSON.stringify(seed)};const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names,'readwrite');names.forEach(n=>{const st=t.objectStore(n);st.clear();(s[n]||[]).forEach(r=>st.put(r))});t.oncomplete=()=>{d.close();res(true)};t.onerror=()=>rej(t.error)}})`)
await send('Page.reload'); await wait(1500)
const before = await dump()
t = await text()
check('uses my real targets', t.includes('1,800') && t.includes('120 g') && t.includes('200 g') && t.includes('60 g'), t.slice(0, 200))
await click('Ways to log'); t = await text()
check('usuals are my foods, pinned first', (await ev(`[...document.querySelectorAll('button[aria-label^="Log "]')].map(b=>b.getAttribute('aria-label'))`))[0] === 'Log Pinned never logged')
check('saved meal visible', t.includes('Breakfast bowl'))
await shot('02-seeded')
for (const tab of ['Progress', 'My Foods', 'Settings', 'Today']) { await click(tab); await wait(250) }
await click('Today'); await click('Search'); await shot('03-search'); check('search box focused', await ev(`document.activeElement?.placeholder?.startsWith('Search')`))
await click('My Foods'); await shot('04-myfoods'); await click('Settings'); await shot('05-settings')
await click('Today'); check('Today tab does not grab the keyboard', !(await ev(`document.activeElement===${box}`)))
check('looking around changes no saved data', same(before, await dump()))
check('database version unchanged', before.version === 20, 'v=' + before.version)

// ---- C. + button
await click('Today'); await click('Search'); await click('Ways to log'); await wait(250)
check('the typed list and the other ways are in Log food', (await text()).includes('More ways'))
await click('Today')

// ---- D. Review flow
await type('2 eggs, toast and oatmeal'); await shot('06-typed'); await submit()
t = await text()
check('review opens with loading message', t.includes('Does this look right?') && t.includes('Reading what you ate'), t.slice(0, 120))
check('nothing logged while loading', (await dump()).entries.length === 1)
await wait(900)
t = await text()
check('every item shown', t.includes('Eggs') && t.includes('Sourdough toast'))
check('AI estimates marked', (t.match(/AI estimate/g) || []).length === 2, t)
check('known food recognised', t.includes('Known food'), t)
check('warning shown', t.includes('Estimates are not verified'))
check('review saved nothing yet', same(before.foods, (await dump()).foods) && (await dump()).entries.length === 1)
await shot('07-review')
check('review screen covers the bottom bar', await ev(navHidden)); await click('Eggs', false); await shot('08-review-edit'); check('edit panel covers the bottom bar', await ev(navHidden)); check('Remove button can be reached', await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.innerText==='Remove this food');b.scrollIntoView();const r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b})()`))
check('editor opens with values', (await value('Amount (g)')) === '100' && (await value('Calories')) === '143')
await fill('Amount (g)', '200')
check('amount rescales numbers', (await value('Calories')) === '286', await value('Calories'))
await fill('Name', 'Boiled eggs'); await click('Save changes')
t = await text()
check('edit shows on list', t.includes('Boiled eggs') && t.includes('200 g') && t.includes('286 kcal'), t)
check('amount-only edit stays marked as estimate', (t.match(/AI estimate/g) || []).length === 2)
await click('Sourdough toast', false); await fill('Calories', '180'); await click('Save changes')
t = await text()
check('typing my own numbers removes the AI mark', (t.match(/AI estimate/g) || []).length === 1 && t.includes('Your numbers'), t)
await click('Add another food'); await shot('09-add-food')
await click('Add food').catch(() => {}); t = await text()
check('blank food cannot be added', t.includes('Add a food'))
await fill('Name', 'Butter'); await fill('Amount (g)', '10'); await fill('Calories', '72'); await fill('Fat', '8'); await click('Add food')
await click('Boiled eggs', false); await click('Remove this food')
t = await text()
check('add and remove work', t.includes('Butter') && !t.includes('Boiled eggs'), t)
await click('Sourdough toast', false); await fill('Amount (g)', '0'); check('zero amount cannot be saved', await ev(`[...document.querySelectorAll('button')].find(b=>b.innerText==='Save changes').disabled`)); await click('Close')
await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Log all foods'));b.click();b.click();b.click()})()`); await wait(900)
let d = await dump()
const logged = d.entries.filter((e) => e.date !== y)
check('Log all logs each food exactly once', logged.length === 3, JSON.stringify(logged.map((e) => e.name)))
const toast = logged.find((e) => e.name === 'Sourdough toast')
check('edited numbers saved', toast?.calories === 180 && toast?.estimate === false, JSON.stringify(toast))
check('oatmeal linked to my saved food', logged.find((e) => e.name === 'Test oatmeal')?.foodId === 1)
check('existing food not overwritten', same(d.foods.find((f) => f.id === 1).per100g, before.foods[0].per100g))
t = await text()
check('back on Today with new totals', (await ev(`document.querySelector('main h1').innerText`)) === 'Today' && t.includes('Butter'))
await shot('10-after-review')

// ---- E. Back keeps text; AI failure falls back to manual form
await type('some soup'); await submit(); await wait(900); await click('Back')
check('Back returns my typed text', (await ev(`${box}.value`)) === 'some soup')
const countBack = (await dump()).entries.length
await ev(`window.__t.fail=true`); await submit(); await wait(900)
t = await text()
await click('Enter by hand'); await wait(300); t = await text()
check('AI failure opens manual form', t.includes('New food') && (await value('Name')) === 'some soup', t.slice(0, 200))
await click('Close'); await ev(`window.__t.fail=false`)
check('failed AI logs nothing', (await dump()).entries.length === countBack)

// ---- F. Recipe shortcut skips review
await type('2 servings of chili'); await submit(); await wait(500)
t = await text()
check('recipe shortcut logs straight away', !t.includes('Does this look right?') && (await dump()).entries.some((e) => e.name === 'Chili' && e.grams === 600), t.slice(0, 100))

// ---- G. Usual one tap + Undo restores exactly
const u0 = await dump()
await click('Log Test oatmeal'); await wait(300)
let d1 = await dump()
check('usual logs in one tap at my usual amount', d1.entries.length === u0.entries.length + 1 && d1.entries.at(-1).grams === 60, JSON.stringify(d1.entries.at(-1)))
t = await text(); check('usual shows Undo', t.includes('Logged Test oatmeal') && (await buttons()).includes('Undo'))
await shot('11-usual-undo')
await click('Undo'); await wait(300)
check('Undo reverses log and food stats exactly', same(u0, await dump()))
await click('Log Pinned never logged'); await wait(300); await click('Undo'); await wait(300)
check('Undo works on a never-logged food', same(u0, await dump()))

// ---- H. Swipe delete + Undo with real pointer movement
const row = await ev(`(()=>{const b=[...document.querySelectorAll('li button')].find(b=>b.innerText.includes('Butter'));b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.right-40,y:r.top+r.height/2}})()`)
await wait(200)
const mouse = (type, x, y, buttons = 1) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: 1 })
await mouse('mousePressed', row.x, row.y)
for (let i = 1; i <= 12; i++) { await mouse('mouseMoved', row.x - i * 16, row.y); await wait(16) }
await mouse('mouseReleased', row.x - 192, row.y, 0); await wait(400)
const h0 = await dump()
check('swipe deletes the food', !h0.entries.some((e) => e.name === 'Butter') && h0.entries.length === u0.entries.length - 1)
t = await text(); check('delete shows Undo', t.includes('Removed Butter') && (await buttons()).includes('Undo'))
await shot('12-delete-undo')
await click('Undo'); await wait(300)
check('Undo puts it back identically', same(u0.entries, (await dump()).entries))

// ---- I. Speak
await click('Speak'); check('shows Listening', (await buttons()).includes('Listening')); await wait(600)
check('speech fills the box', (await ev(`${box}.value`)) === 'two boiled eggs')
await ev(`window.__t.said=''`); await click('Speak'); await wait(600)
check('heard nothing gives a message', (await text()).includes("Didn't catch that"))
await ev(`window.__t.said='toast'`); await click('Speak'); await wait(600)
check('second dictation adds to the box', (await ev(`${box}.value`)) === 'two boiled eggs toast')
await type('')

// ---- J. Day switcher, Copy yesterday
await click('Previous day'); await wait(250); t = await text()
check('previous day works', t.includes('Yesterday') && t.includes('Apple'), t.slice(0, 120))
await shot('13-yesterday')
await ev(`[...document.querySelectorAll('header button')].find(b=>b.innerText==='Today').click()`); await wait(250)
await click('Next day'); await wait(200); check('next day works', (await text()).includes('Tomorrow'))
await ev(`[...document.querySelectorAll('header button')].find(b=>b.innerText==='Today').click()`); await wait(250); check('Today link returns', (await ev(`document.querySelector('main h1').innerText`)) === 'Today')
await click('Copy yesterday'); await wait(300); check('copy yesterday works', (await text()).includes('Copied 1 entries'))

// ---- K. Everything else that lived on the old Log screen
await click('Pin Test oatmeal').catch(async () => { await click('See all →'); await click('Pin Test oatmeal') }); await wait(200)
check('pin still works', (await dump()).foods.find((f) => f.id === 1).favorite === true)
await click('Unpin Test oatmeal'); await wait(150)
await click('See all →'); await wait(100); await shot('14-see-all')
check('See all shows every usual', (await ev(`document.querySelectorAll('main button[aria-label^="Log "]').length`)) === 8, await buttons()); await click('Show fewer')
await click('Breakfast bowl', false); await wait(250); check('saved meal logs', (await text()).includes('Logged Breakfast bowl'))
await wait(2700); await click('Manage'); await shot('15-manage'); check('manage meals opens', (await text()).includes('Saved meals')); check('saved meals panel covers the bottom bar', await ev(navHidden)); await click('Close')
await click('Save as meal'); await wait(250); await click('Save meal'); await wait(250)
check('save as meal works', (await dump()).meals.length === 2)
await ev(`[...document.querySelectorAll('li button')].find(b=>b.innerText.includes('Apple'))?.click()`); await wait(250)
check('tap entry edits amount', (await text()).includes('grams')); await shot('16-edit-entry'); await click('Close')
await type('rice'); await wait(700); await shot('17-suggestions')
await ev(`[...document.querySelectorAll('form li button')].find(b=>b.innerText.includes('Rice')).click()`); await wait(300)
check('suggestion opens log sheet, with the food\'s own sizes', (await text()).includes('1 cup cooked (186 g)') && (await text()).includes('Rice')); await click('Close')
await type('Protein bar'); await shot('18-more')
await click('Quick add', false); check('quick add keeps typed name', (await value('Name')) === 'Protein bar'); await fill('Calories', '200'); await fill('Protein', '20'); await click('Log it'); await wait(300)
check('quick add logs', (await dump()).entries.some((e) => e.name === 'Protein bar'))
await click('More', false); await click('Recipe URL or text', false); check('recipe import opens', (await buttons()).includes('Import')); await click('Close')
await click('More', false); await click('Food search', false); check('food search opens Search', (await ev(`!!document.querySelector('input[aria-label="Search for a food"]')`)))
await click('Today'); await wait(250)
await click('Barcode'); await wait(400); check('barcode scanner opens', (await text()).toLowerCase().includes('barcode') || (await text()).toLowerCase().includes('scan')); await shot('19-scanner')
await click('Close scanner'); await wait(200)
check('photo input still there', await ev(`!!document.querySelector('input[type=file][capture]')`))

// ---- L. Over target goes red
await ev(`new Promise(res=>{const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const t=d.transaction('entries','readwrite');const n=new Date();const day=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0');t.objectStore('entries').put({date:day,meal:'snack',name:'Huge meal',grams:900,calories:3000,protein:200,carbs:300,fat:100,createdAt:Date.now()});t.oncomplete=()=>{d.close();res(1)}}})`)
await send('Page.reload'); await wait(1200)
t = await text(); check('over target says over', t.includes('calories over') && t.includes('Protein over'), t.slice(0, 200))
await shot('20-over')

// ---- M. Layout at small phone sizes
for (const w of [360, 320]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 740, deviceScaleFactor: 1, mobile: true }); await wait(300)
  const sw = await ev('document.documentElement.scrollWidth'), mw = await ev(`document.querySelector('main').scrollWidth`)
  check(`no sideways scroll at ${w}px`, sw <= w && mw <= w, `${sw}/${mw}`)
}
check('quick log icons visible at 320px', await ev(`[...document.querySelectorAll('form svg')].every(s=>s.getBoundingClientRect().width>=15)`))
await shot('21-320')

console.log(`\nRESULT ${pass} passed, ${fail} failed`)
console.log('problems:', JSON.stringify(problems, null, 1))
const remote = await ev('window.__t.calls.filter(u=>!u.includes("8787")&&!u.includes("openfoodfacts")).length')
console.log('unexpected network calls:', remote)
ws.close(); chrome.kill(); process.exit(fail ? 1 : 0)

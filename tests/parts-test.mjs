// Parts 1 to 3, each at phone and desktop size, through the real screens.
import { OPEN_MEALS, makeWays } from './ways.mjs'
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { COMPAT } from './compat.mjs'
const S = process.env.TEST_OUT
const OUT = S + '/shots-parts'
mkdirSync(OUT, { recursive: true })
const SITE = 'http://localhost:4179/'
const PORT = 9367
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const chrome = spawn(process.env.CHROME_BIN, [...(process.env.CI ? ['--no-sandbox'] : []), '--headless=new', '--incognito', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--user-data-dir=' + S + '/chrome-p' + Date.now(), '--remote-debugging-port=' + PORT, 'about:blank'], { stdio: 'ignore' })
let tabs
for (let i = 0; i < 120; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (tabs.length) break } catch {} await wait(250) }
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pend = new Map(), problems = []
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id) }
  if (d.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300))
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') problems.push('error ' + d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300))
}
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (expr) => {
  await ways.ready(expr)
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value }
const shot = async (n) => writeFileSync(`${OUT}/${n}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'))
const size = async (width, height, mobile) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }); await wait(300) }
const buttons = () => ev(`[...document.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.innerText).trim().split(String.fromCharCode(10)).join(' ')).join(' | ')`)
const ways = makeWays(ev)
const click = async (name, exact = true) => {
  const ok = await ev(`(()=>{const q=${JSON.stringify(name)},ex=${exact};const t=b=>(b.getAttribute('aria-label')||b.innerText).trim();const b=[...document.querySelectorAll('button')].reverse().find(b=>ex?t(b)===q:t(b).includes(q));if(!b)return false;if(b.disabled)return 'disabled';b.click();return true})()`)
  // Anything not on this screen: go to where it lives now.
  if (ok === false && (await ways.walk(name, exact))) return void (await wait(300))
  if (ok !== true) throw new Error(`button "${name}" ${ok} :: ` + (await buttons()).slice(0, 500))
  await wait(300)
}
const fieldSel = (label) => `[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}))?.querySelector('input,select')`
const fill = async (label, value) => { const ok = await ev(`(()=>{const i=${fieldSel(label)};if(!i)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`); if (!ok) throw new Error('no field ' + label); await wait(100) }
const value = (label) => ev(`${fieldSel(label)}?.value`)
const text = () => ev('document.body.innerText')
const options = () => ev(`[...document.querySelectorAll('ul[aria-label="Matching foods"] li button')].map(b=>b.innerText.split(String.fromCharCode(10)).join(' · '))`)
const choose = async (name) => { const ok = await ev(`(()=>{const b=[...document.querySelectorAll('ul[aria-label="Matching foods"] li button')].find(b=>b.innerText.includes(${JSON.stringify(name)}));if(!b)return false;b.click();return true})()`); if (!ok) throw new Error('no option ' + name + ' :: ' + JSON.stringify(await options())); await wait(350) }
const dump = () => ev(`new Promise((res,rej)=>{const q=indexedDB.open('ai-food-log');q.onerror=()=>rej(q.error);q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names);const out={};let n=names.length;names.forEach(s=>{const g=t.objectStore(s).getAll();g.onsuccess=()=>{out[s]=g.result;if(!--n){d.close();res(out)}}})}})`)
const raw = (table) => ev(`new Promise((res)=>{const q=indexedDB.open('food-log-shared');q.onsuccess=()=>{const d=q.result;const g=d.transaction(${JSON.stringify(table)}).objectStore(${JSON.stringify(table)}).getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)

let pass = 0, fail = 0
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; if (!ok) console.log(`FAIL  ${name}  -> ${JSON.stringify(extra).slice(0, 300)}`) }

await send('Page.enable'); await send('Runtime.enable')
await send('Page.addScriptToEvaluateOnNewDocument', { source: OPEN_MEALS })
await send('Page.addScriptToEvaluateOnNewDocument', { source: COMPAT + `;(()=>{const D=Date;const n=new D();n.setHours(12,30,0,0);const off=n.getTime()-D.now();class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.Date=F;
  const f=window.fetch;window.fetch=async(u,o)=>{u=String(u);if(/localhost:41/.test(u))return f(u,o);
    if(u.includes('/usda/search')){const q=decodeURIComponent(u.split('q=')[1]||'').toLowerCase();const foods=q.includes('oat')?[{name:'Oats, raw',per100g:{calories:246,protein:17,carbs:66,fat:7},servingGrams:50}]:[];return new Response(JSON.stringify({foods}),{status:200,headers:{'Content-Type':'application/json'}})}
    return new Response(JSON.stringify({products:[],foods:[]}),{status:200,headers:{'Content-Type':'application/json'}})};
  const s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(String(k).startsWith('cache:'))return;return s.call(this,k,v)}})();` })

const T = Date.now()
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
const food = (i, name, c, extra = {}) => ({ id: 'f' + i, name, per100g: { calories: c, protein: 10, carbs: 20, fat: 5 }, defaultServingGrams: 100, source: 'user', ...extra })
const SEED = {
  settings: [{ id: 'main', calories: 2200, protein: 150, carbs: 220, fat: 70, workerUrl: 'http://localhost:8787', appSecret: 's', lastBackupAt: T }],
  foods: [food(1, 'My oats', 380, { lastUsedAt: T - 1000, useCount: 4, usualGrams: 40 }), food(2, 'Family oat cake', 400, { updatedBy: 'someone-else', defaultServingGrams: 60 }), food(3, 'Apple', 52, { lastUsedAt: T - 2000, useCount: 2 })],
  entries: [{ id: 'e1', date: today, meal: 'lunch', foodId: 'f1', name: 'My oats', grams: 100, calories: 1250, protein: 96, carbs: 100, fat: 30, createdAt: T - 5000, time: '12:00' }],
  recipes: [],
  meals: [],
}
const seed = async () => {
  await send('Page.navigate', { url: SITE }); await wait(1300)
  await ev(`new Promise((res,rej)=>{const s=${JSON.stringify(SEED)};const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names,'readwrite');names.forEach(n=>{const st=t.objectStore(n);st.clear();(s[n]||[]).forEach(r=>st.put(r))});t.oncomplete=()=>{d.close();res(true)};t.onerror=()=>rej(t.error)}})`)
  await send('Page.navigate', { url: SITE }); await wait(1200)
}

async function part1(tag) {
  await seed()
  await click('My Foods'); await click('Create meal'); await fill('Name', 'Lunch box')
  await click('Add a food')
  check(`${tag}: adding a food opens the search box`, (await text()).includes('Amount (g)'))
  await fill('Name', 'oat'); await wait(800)
  const list = await options()
  await shot(`${tag}-p1-list`)
  check(`${tag}: my foods, then family, then database`, list.length >= 3 && list[0].includes('My oats') && list[0].includes('My food') && list[1].includes('Family oat cake') && list[1].includes('Family food') && list[2].includes('Oats, raw') && list[2].includes('USDA'), list)
  await choose('My oats')
  check(`${tag}: picking uses my usual serving`, (await value('Amount')) === '40' && (await value('Calories')) === '152', [await value('Amount'), await value('Calories')])
  await click('Add food')
  check(`${tag}: the food joins the meal`, (await text()).includes('152 kcal'), (await text()).slice(-300))

  await click('Add a food'); await fill('Amount', '200'); await fill('Name', 'oat'); await wait(800); await choose('Family oat cake')
  check(`${tag}: picking keeps the amount I set`, (await value('Amount')) === '200' && (await value('Calories')) === '800', [await value('Amount'), await value('Calories')])
  await click('Add food')

  await click('Add a food'); await fill('Name', 'oat'); await wait(800); await choose('Oats, raw')
  check(`${tag}: a database food uses its usual serving`, (await value('Amount')) === '50' && (await value('Calories')) === '123', [await value('Amount'), await value('Calories')])
  await click('Add food')

  await click('Add a food'); await fill('Name', 'Grandma stew'); await wait(600); await fill('Amount', '300'); await fill('Calories', '420'); await click('Add food')
  await click('Save meal'); await wait(500)
  let d = await dump()
  const items = d.meals.find((m) => m.name === 'Lunch box')?.items ?? []
  check(`${tag}: all four are saved`, items.length === 4, items)
  const stew = items.find((i) => i.name === 'Grandma stew')
  check(`${tag}: what I typed stays as typed`, stew?.grams === 300 && stew?.calories === 420 && !stew.foodId, stew)
  check(`${tag}: a database food in a meal joins the family library`, (await raw('foods')).find((f) => f.name === 'Oats, raw')?.shared === true, await raw('foods'))

  // editing a saved meal
  await click('Meals'); await click('Edit Lunch box'); await click('Add a food'); await fill('Name', 'apple'); await wait(700); await choose('Apple'); await click('Add food'); await click('Save meal', false).catch(() => click('Save changes', false)); await wait(500)
  d = await dump()
  check(`${tag}: adding works when editing a meal too`, d.meals.find((m) => m.name === 'Lunch box')?.items.length === 5, d.meals)

  // recipe
  await click('All'); await click('Create recipe'); await fill('Name', 'Porridge')
  await click('Add an ingredient')
  check(`${tag}: the window says an ingredient`, (await text()).includes('Add an ingredient'))
  await fill('Name', 'oat'); await wait(800)
  check(`${tag}: ingredients search the same way`, (await options()).length >= 3, await options())
  await choose('Oats, raw'); await click('Add ingredient')
  await click('Add an ingredient'); await fill('Name', 'Secret spice'); await wait(500); await fill('Calories', '5'); await click('Add ingredient')
  await click('Save recipe'); await wait(500)
  d = await dump()
  check(`${tag}: the recipe is saved with both`, d.recipes.find((r) => r.name === 'Porridge')?.ingredients.length === 2, d.recipes)

  // pin a food
  await click('Set up repeat').catch(async () => { await click('Repeats'); })
  if ((await text()).includes('Find a food')) {
    await ev(`(()=>{const i=document.querySelector('input[aria-label="Find a food"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'oat');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(800)
    check(`${tag}: the pin picker searches the database too`, (await text()).includes('Oats, raw'), (await text()).slice(-300))
    await click('Close')
  }

  // the other food boxes
  await click('Today'); await click('More', false); await click('Quick add', false); await fill('Name (optional)', 'oat'); await wait(800)
  check(`${tag}: Quick add searches the same way`, (await options()).length >= 3 && (await options())[0].includes('My oats'), await options())
  await click('Close')
  await click('Today'); await click('Search'); await fill('', '').catch(() => undefined)
  await ev(`(()=>{const i=document.querySelector('input[aria-label="Search for a food"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'oat');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(900)
  // Only the foods, not the "Your foods" and "More foods" headings.
  const rows = await ev(`[...document.querySelectorAll('main li')].filter(l=>l.querySelector('button')).map(l=>l.innerText.split(String.fromCharCode(10)).join(' '))`)
  check(`${tag}: Search keeps the same order`, rows[0]?.includes('My oats') && rows[1]?.includes('Family oat cake'), rows)
  check(`${tag}: a family food says so`, rows[1]?.includes('family'), rows)
}

const RUN = (process.argv[2] ?? '1').split(',')
try {
  for (const [tag, w, h, mobile] of [['phone', 390, 844, true], ['desktop', 1280, 800, false]]) {
    await size(w, h, mobile)
    if (RUN.includes('1')) await part1(tag)
    if (RUN.includes('2')) { const { part2 } = await import('./parts2.mjs'); await part2({ tag, seed, click, fill, value, text, ev, dump, check, shot, wait, send, SITE }) }
    if (RUN.includes('5')) { const { part5 } = await import('./parts5.mjs'); await part5({ tag, seed, click, text, ev, check, wait }) }
    if (RUN.includes('4')) { const { part4 } = await import('./parts4.mjs'); await part4({ tag, seed, click, fill, text, ev, check, shot, wait }) }
    if (RUN.includes('3')) { const { part3 } = await import('./parts3.mjs'); await part3({ tag, seed, click, fill, value, text, ev, dump, check, shot, wait, send, SITE, today }) }
  }
} catch (e) { fail++; console.log('STOPPED', e.stack.slice(0, 600)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 5)))
console.log(`RESULT ${pass} passed, ${fail} failed`)
chrome.kill()
process.exit(fail || problems.length ? 1 : 0)

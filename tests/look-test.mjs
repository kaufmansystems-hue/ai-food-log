import { COMPAT } from './compat.mjs'
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'

const S = process.env.TEST_OUT
const OUT = S + '/shots3'
mkdirSync(OUT, { recursive: true })
const PORT = 9355
const chrome = spawn(process.env.CHROME_BIN, [...(process.env.CI ? ['--no-sandbox'] : []), '--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + S + '/chrome-l' + Date.now(), '--remote-debugging-port=' + PORT, 'about:blank'], { stdio: 'ignore' })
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
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error' && !/camera|getUserMedia/i.test(d.params.entry.text)) problems.push('LOG ' + d.params.entry.text + ' ' + (d.params.entry.url || ''))
}
const __WRAP = ";(()=>{const f=window.fetch;window.fetch=async(u,o)=>{if(String(u).endsWith('/ai/parse-food-stream')){const r=await f(String(u).replace('-stream',''),o);if(!r.ok)return r;const b=await r.json();const t=(b.items||[]).map(item=>JSON.stringify({item})).join(String.fromCharCode(10));return new Response(t+(t?String.fromCharCode(10):'')+JSON.stringify({done:true})+String.fromCharCode(10),{status:200,headers:{'Content-Type':'application/x-ndjson'}})}return f(u,o)};const s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(String(k).startsWith('cache:'))return;return s.call(this,k,v)}})();";
const send = (method, params = {}) => new Promise((r) => { if (method === 'Page.addScriptToEvaluateOnNewDocument') params = { ...params, source: params.source + __WRAP }; const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500))
  return r.result.result.value
}
const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, 'base64')) }
const buttons = () => ev(`[...document.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.innerText).split(String.fromCharCode(10)).join(' ')).join(' | ')`)
const click = async (name, exact = true) => {
  const ok = await ev(`(()=>{const q=${JSON.stringify(name)},ex=${exact};const t=b=>(b.getAttribute('aria-label')||b.innerText).trim();const bs=[...document.querySelectorAll('button')].reverse();const b=bs.find(b=>ex?t(b)===q:t(b).includes(q));if(!b)return false;if(b.disabled)return 'disabled';b.click();return true})()`)
  // Settings is the gear on Today now, so go to Today first when it isn't on screen.
  if (ok === false && name === 'Settings') { await click('Today'); return click('Settings') }
  if (ok !== true) throw new Error(`button "${name}" ${ok === 'disabled' ? 'disabled' : 'missing'} :: ` + await buttons())
  await wait(300)
}
const isDisabled = (name) => ev(`[...document.querySelectorAll('button')].reverse().find(b=>b.innerText.trim()===${JSON.stringify(name)})?.disabled`)
const setInput = (sel, val) => ev(`(()=>{const i=${sel};if(!i)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(val)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
const fieldSel = (label) => `[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}))?.querySelector('input')`
const fill = async (label, val) => { if (!(await setInput(fieldSel(label), val))) throw new Error('no field ' + label); await wait(80) }
const value = (label) => ev(`${fieldSel(label)}?.value`)
const byAria = async (a, val) => { if (!(await setInput(`document.querySelector('input[aria-label=${JSON.stringify(a).replace(/'/g, "\\'")}]')`, val))) throw new Error('no input ' + a); await wait(150) }
const text = () => ev('document.body.innerText')
const listText = () => ev(`[...document.querySelectorAll('main li')].map(l=>l.innerText).join(' / ')`)
const dump = () => ev(`new Promise((res,rej)=>{const q=indexedDB.open('ai-food-log');q.onerror=()=>rej(q.error);q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names);const out={version:d.version};let n=names.length;names.forEach(s=>{const g=t.objectStore(s).getAll();g.onsuccess=()=>{out[s]=g.result;if(!--n){d.close();res(out)}}})}})`)

let pass = 0, fail = 0
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; if (!ok) console.log(`FAIL  ${name}  -> ${extra}`) }
const canon = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x)
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))

// ---- The audit: runs in the page, looks at what is really on screen
const AUDIT = `(()=>{
  const ALLOWED = { '217,130,111':'chart-over','29,133,89':'chart-protein','194,128,42':'chart-carbs','76,121,196':'chart-fat','255,255,255':'card','248,250,252':'page','47,107,79':'brand','36,87,63':'brand-strong','232,242,236':'fast-bg','31,77,56':'fast-ink','62,107,85':'fast-muted','185,214,197':'fast-ring','15,23,42':'ink','30,41,59':'brand-strong','241,245,249':'soft','226,232,240':'line','203,213,225':'edge','91,107,128':'muted','56,109,87':'accent','232,239,232':'accent-soft','124,199,160':'accent-bright','220,235,225':'bubble','138,90,43':'warn','251,239,225':'warn-soft','179,64,47':'danger','250,233,230':'danger-soft','185,199,189':'chart-pale','155,59,46':'dot-skip' };
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r:p[0], g:p[1], b:p[2], a:p[3] ?? 1 } };
  const key = (c) => c.r+','+c.g+','+c.b;
  const lum = ({r,g,b}) => { const f=(v)=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4}; return .2126*f(r)+.7152*f(g)+.0722*f(b) };
  const ratio = (a,b) => { const x=lum(a),y=lum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05) };
  const over = (top,bot) => ({ r:top.r*top.a+bot.r*(1-top.a), g:top.g*top.a+bot.g*(1-top.a), b:top.b*top.a+bot.b*(1-top.a), a:1 });
  const bgOf = (el) => { const chain=[]; for(let e=el;e;e=e.parentElement){const c=parse(getComputedStyle(e).backgroundColor); if(c&&c.a>0){chain.push(c); if(c.a===1)break}} let out={r:255,g:255,b:255,a:1}; for(const c of chain.reverse()) out=over(c,out); return out };
  const opacityOf = (el) => { let o=1; for(let e=el;e;e=e.parentElement) o*=Number(getComputedStyle(e).opacity); return o };
  const shown = (el) => { const r=el.getBoundingClientRect(); const s=getComputedStyle(el); return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none' };
  const off = new Set(), faint = [], lowest = { v: 99, what: '' }, broken = [];
  const note = (c, where) => { if (c && c.a>0 && !ALLOWED[key(c)]) off.add(key(c)+' a='+c.a+' on '+where) };
  const name = (el) => el.tagName.toLowerCase()+':'+(el.innerText||el.placeholder||el.getAttribute('aria-label')||'').trim().slice(0,28);
  for (const el of document.querySelectorAll('body, body *')) {
    if (!shown(el) || el.tagName==='VIDEO' || el.tagName==='SCRIPT' || el.tagName==='STYLE') continue;
    const s = getComputedStyle(el);
    const bg = parse(s.backgroundColor);
    if (bg && !(bg.a<1 && key(bg)==='15,23,42')) note(bg, 'background '+name(el));
    note(parse(s.color), 'text '+name(el));
    for (const side of ['Top','Right','Bottom','Left']) if (parseFloat(s['border'+side+'Width'])>0 && s['border'+side+'Style']!=='none') note(parse(s['border'+side+'Color']), 'border '+name(el));
    const ownText = [...el.childNodes].some((n)=>n.nodeType===3&&n.textContent.trim());
    const isSvg = el.tagName==='svg';
    const isInput = el.tagName==='INPUT' && el.type!=='file' && (el.value||el.placeholder);
    if (ownText || isSvg || isInput) {
      const back = bgOf(el);
      let fg = parse(el.tagName==='INPUT'&&!el.value ? getComputedStyle(el,'::placeholder').color : s.color);
      if (el.tagName==='INPUT'&&!el.value) note(fg,'placeholder '+name(el));
      const op = opacityOf(el);
      const disabled = el.closest('button:disabled');
      const shownFg = over({...fg,a:fg.a*op},back);
      const c = ratio(shownFg,back);
      if (!disabled && c<lowest.v) { lowest.v=c; lowest.what=name(el) }
      if (c<(disabled?1.3:2.4)) faint.push(name(el)+' '+c.toFixed(2));
    }
    if (s.overflowX==='auto'&&el.scrollWidth>el.clientWidth+1&&!el.matches('.flex')) broken.push('sideways scroll '+name(el).slice(0,20));
    if (el.tagName==='INPUT'&&el.type==='number'&&el.closest('li')&&el.getBoundingClientRect().width>100) broken.push('stretched amount box');
    if (el.tagName==='SPAN'&&el.classList.contains('truncate')&&el.getBoundingClientRect().width<40&&el.innerText.length>6) broken.push('squashed name '+name(el));
    if (el.tagName==='BUTTON') {
      const r=el.getBoundingClientRect();
      const hasContent=(el.innerText||'').trim()||el.querySelector('svg')||el.getAttribute('role')==='switch';
      if (!hasContent) broken.push('empty '+name(el));
      if (r.width<16||r.height<16) broken.push('tiny '+name(el)+' '+Math.round(r.width)+'x'+Math.round(r.height));
    }
  }
  return { off:[...off], faint, broken, lowest };
})()`
const audited = []
const audit = async (label) => {
  await wait(120)
  const a = await ev(AUDIT)
  audited.push(`${label} (lowest ${a.lowest.v.toFixed(2)}: ${a.lowest.what})`)
  check(`${label}: only design colours`, !a.off.length, a.off.slice(0, 5).join(' ; '))
  check(`${label}: nothing invisible`, !a.faint.length, a.faint.slice(0, 5).join(' ; '))
  check(`${label}: no empty or tiny buttons`, !a.broken.length, a.broken.slice(0, 5).join(' ; '))
  await shot(label.replace(/[^a-z0-9]+/gi, '-').toLowerCase())
}

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__t={fail:false,items:[{name:'Mystery stew',grams:200,calories:300,protein:20,carbs:20,fat:10}]};
  const real=window.fetch.bind(window);
  window.fetch=async(u,o)=>{u=String(u);if(!/localhost:4179/.test(u)){if(u.includes('/recipe/import')){return new Response(JSON.stringify({recipe:{name:'Web stew',servings:2,sourceUrl:'https://example.com/stew',via:'mock',ingredients:[{text:'400 g stew beef',name:'Stew beef',grams:400,calories:800,protein:80,carbs:0,fat:50}]}}),{status:200,headers:{'Content-Type':'application/json'}})}if(u.includes('/ai/parse-food')){await new Promise(r=>setTimeout(r,200));return new Response(JSON.stringify({items:window.__t.items}),{status:200,headers:{'Content-Type':'application/json'}})}return new Response(JSON.stringify({foods:[],products:[],items:[]}),{status:200,headers:{'Content-Type':'application/json'}})}return real(u,o)};
` })
await send('Page.addScriptToEvaluateOnNewDocument', { source: COMPAT + ";(()=>{const D=Date;const n=new D();n.setHours(12,30,0,0);const off=n.getTime()-D.now();class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.Date=F})();" })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)

// ---- Empty app first
await audit('today empty')
await click('My Foods'); await audit('my foods empty')
check('empty My Foods says nothing saved', ((await text()).match(/Nothing saved yet/g) || []).length === 4)
await click('Today')

// ---- Seed
const now = Date.now()
const day = await ev(`(()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()`)
const seed = {
  settings: [{ id: 'main', calories: 1800, protein: 120, carbs: 200, fat: 60, workerUrl: 'http://localhost:8787', appSecret: 'test-secret' }],
  foods: [
    { id: 1, name: 'Oatmeal', per100g: { calories: 380, protein: 13, carbs: 67, fat: 7 }, defaultServingGrams: 40, usualGrams: 60, source: 'user', lastUsedAt: now - 36e5, useCount: 9 },
    { id: 2, name: 'Greek yogurt', brand: 'Fage', per100g: { calories: 60, protein: 10, carbs: 4, fat: 0 }, defaultServingGrams: 170, source: 'user', lastUsedAt: now - 72e5, useCount: 5 },
    { id: 3, name: 'Chili', per100g: { calories: 120, protein: 9, carbs: 10, fat: 4 }, defaultServingGrams: 300, source: 'recipe', lastUsedAt: now - 864e5, useCount: 2 },
    { id: 4, name: 'Apple', per100g: { calories: 52, protein: 0.3, carbs: 14, fat: 0.2 }, defaultServingGrams: 150, source: 'user', suspect: true },
    { id: 5, name: 'Cached soup', brand: 'Acme', per100g: { calories: 40, protein: 2, carbs: 5, fat: 1 }, defaultServingGrams: 250, source: 'off' },
  ],
  entries: [
    { id: 1, date: day, meal: 'breakfast', foodId: 1, name: 'Oatmeal', grams: 60, calories: 228, protein: 7.8, carbs: 40.2, fat: 4.2, createdAt: now - 1000 },
    { id: 2, date: day, meal: 'lunch', foodId: 3, name: 'Chili', grams: 300, calories: 360, protein: 27, carbs: 30, fat: 12, createdAt: now - 900 },
    { id: 3, date: day, meal: 'snack', foodId: 2, name: 'Greek yogurt (Fage)', grams: 170, calories: 102, protein: 17, carbs: 6.8, fat: 0, createdAt: now - 800, estimate: true },
  ],
  meals: [{ id: 1, name: 'Breakfast bowl', meal: 'breakfast', items: [{ foodId: 1, name: 'Oatmeal', grams: 60, calories: 228, protein: 7.8, carbs: 40.2, fat: 4.2 }, { foodId: 2, name: 'Greek yogurt', grams: 100, calories: 60, protein: 10, carbs: 4, fat: 0 }], createdAt: now - 864e5 }],
  recipes: [{ id: 1, name: 'Chili', servings: 4, ingredients: [{ text: '500 g beans', name: 'beans', grams: 500 }], perServing: { calories: 360, protein: 27, carbs: 30, fat: 12 }, servingGrams: 300, foodId: 3 }],
}
await ev(`new Promise((res,rej)=>{const s=${JSON.stringify(seed)};const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names,'readwrite');names.forEach(n=>{const st=t.objectStore(n);st.clear();(s[n]||[]).forEach(r=>st.put(r))});t.oncomplete=()=>{d.close();res(true)};t.onerror=()=>rej(t.error)}})`)
await send('Page.reload'); await wait(1300)
const start = await dump()
const logged = () => dump().then((d) => d.entries)
const seeded = start.entries

// ---- Today, progress bars and every panel on it
await audit('today with data')
const bars = await ev(`[...document.querySelectorAll('main .overflow-hidden.rounded-full.bg-soft > div')].map(b=>{const r=b.getBoundingClientRect();return {w:r.width,h:r.height,c:getComputedStyle(b).backgroundColor,t:getComputedStyle(b.parentElement).backgroundColor}}).filter(b=>b.w>0||b.h>0)`)
check('the three macro bars are visible', bars.length === 3 && bars.every((b) => b.w > 0 && b.h > 0 && b.c !== 'rgba(0, 0, 0, 0)' && b.c !== b.t), JSON.stringify(bars))
check('the calorie ring is drawn', (await ev(`[...document.querySelectorAll('main svg circle')].filter(c=>c.getAttribute('stroke')==='var(--color-accent)'&&c.getBoundingClientRect().width>0).length`)) >= 1)
await click('More', false); await audit('more ways sheet'); await click('Quick add', false); await audit('quick add sheet'); await click('Close')
await click('More', false); await click('Recipe URL or text', false); await audit('recipe import sheet'); await click('Close')
await click('Log Oatmeal'); await audit('toast with undo')
check('toast is white, not dark', (await ev(`getComputedStyle(document.querySelector('[role=status]')).backgroundColor`)) === 'rgb(255, 255, 255)')
await click('Undo'); await wait(250)
check('undo still exact after toast change', same(start.foods, (await dump()).foods) && same(seeded, await logged()))
await click('Manage'); await audit('manage meals sheet'); await click('Close')
await ev(`[...document.querySelectorAll('li button')].find(b=>b.innerText.includes('Greek yogurt'))?.click()`); await wait(300); await audit('edit entry sheet with estimate'); await click('Close')
await setInput(`document.querySelector('input[placeholder="What did you eat?"]')`, 'mystery stew'); await wait(150); await click('Review food →'); await wait(600)
await audit('review screen'); await click('Mystery stew', false); await audit('review edit panel'); await click('Close'); await click('Back'); await setInput(`document.querySelector('input[placeholder="What did you eat?"]')`, ''); await wait(150)

// ---- Barcode screen
await click('Barcode'); await wait(700); await audit('barcode screen')
check('barcode manual entry still there', (await text()).includes('Starting camera') || (await text()).includes("camera couldn't start"))
check('Look up disabled until digits typed', await isDisabled('Look up'))
await byAria('Barcode digits', '123456789'); await click('Look up'); await wait(700)
await audit('label scan sheet'); check('unknown barcode goes to label flow', (await text()).includes('Not in the food databases'))
await click('Enter values manually'); await wait(250); await audit('label confirm form'); await click('Close')

// ---- My Foods
await click('My Foods')
let t = await text()
check('heading and subtitle', t.includes('My Foods.') && t.includes('Everything you make and eat again.'))
check('four cards', ['My Meals', 'My Recipes', 'My Foods', 'Repeat Items'].every((c) => t.includes(c)))
check('all five pills fit at 390', await ev(`(()=>{const b=[...document.querySelectorAll('button[aria-pressed]')].slice(0,5);return b.at(-1).getBoundingClientRect().right<=390-16})()`))
check('five pills', (await ev(`[...document.querySelectorAll('button[aria-pressed]')].map(b=>b.innerText).join()`)).startsWith('All,Meals,Recipes,Foods,Repeats'))
check('cards show real saved data', t.includes('Breakfast bowl') && t.includes('Chili') && t.includes('1 saved') && t.includes('Oatmeal'), t)
check('cached search foods not listed as mine', !t.includes('Cached soup'))
await audit('my foods all')
for (const p of ['Meals', 'Recipes', 'Foods', 'Repeats']) { await click(p); await audit('my foods ' + p) }
await click('All')
await byAria('Find your foods, meals, recipes', 'chili'); t = await text()
check('search finds recipe, hides cards', t.includes('Chili') && !t.includes('Repeat Items'), t)
await audit('my foods searching')
await byAria('Find your foods, meals, recipes', 'zzzz'); check('no matches message', (await text()).includes('No matches.'))
await byAria('Find your foods, meals, recipes', ''); await click('Find in My Foods')
check('search icon focuses box', await ev(`document.activeElement?.placeholder?.startsWith('Find your')`))
await click('Open My Meals'); check('card opens its list', (await ev(`document.querySelector('[aria-pressed=true]').innerText`)) === 'Meals'); await click('All')

// ---- Edit and delete foods, with confirmation, keeping logged entries
await click('Foods')
await click('Greek yogurt · Fage', false); await audit('log food sheet'); await click('Log'); await wait(350)
check('food logs from My Foods', (await logged()).length === seeded.length + 1 && (await text()).includes('Logged Greek yogurt'))
const e1 = await logged()
await click('Edit Oatmeal'); await audit('edit food panel')
check('edit keeps values', (await value('Name')) === 'Oatmeal' && (await value('Serving (g)')) === '40')
await fill('Name', 'Rolled oats'); await click('Save'); await wait(300)
check('food edit saved', (await dump()).foods.find((f) => f.id === 1).name === 'Rolled oats')
check('editing a food leaves logged entries alone', same(e1, await logged()))
await click('Edit Rolled oats'); await click('Delete this food'); await audit('delete food confirm')
check('delete asks first', (await text()).includes('will stay') && (await dump()).foods.some((f) => f.id === 1))
await click('Cancel'); check('Cancel keeps the food', (await dump()).foods.some((f) => f.id === 1))
await click('Delete this food'); await click('Yes, delete'); await wait(300)
let d = await dump()
check('food deleted', !d.foods.some((f) => f.id === 1) && !(await listText()).includes('Rolled oats'), await listText())
check('delete confirms with a message', (await text()).includes('Deleted Rolled oats'))
check('deleting a food never removes logged entries', same(e1, d.entries))
check('saved meal keeps its copy of a deleted food', d.meals[0].items.length === 2)

// ---- Recipes: rename stays in step, delete keeps entries
await click('Recipes'); await click('Edit Chili'); await wait(400); await fill('Name', 'Turkey chili'); await click('Save changes'); await wait(400)
d = await dump()
check('recipe rename keeps both copies the same', d.recipes[0].name === 'Turkey chili' && d.foods.find((f) => f.id === 3).name === 'Turkey chili', JSON.stringify(d.recipes))
check('recipe ingredients kept', d.recipes[0].ingredients.length === 1)
await click('Edit Turkey chili'); await wait(400); await click('Delete this recipe'); await click('Yes, delete'); await wait(300)
d = await dump()
check('recipe deleted', !d.recipes.length && !d.foods.some((f) => f.id === 3))
check('deleting a recipe never removes logged entries', same(e1, d.entries))

// ---- Meals: edit everything, delete with confirmation
await click('Meals'); await click('Edit Breakfast bowl'); await audit('edit meal panel')
await fill('Name', 'Morning bowl')
await byAria('Amount of Greek yogurt in grams', ''); await byAria('Amount of Greek yogurt in grams', '200')
check('meal amount rescales after clearing', (await text()).includes('120 kcal'), await text())
await byAria('Amount of Oatmeal in grams', ''); check('blank amount blocks saving', await isDisabled('Save changes')); await byAria('Amount of Oatmeal in grams', '60')
await click('Add a food'); await audit('food picker'); await fill('Name', 'Apple'); await wait(700); await click('Apple', false); await click('Add food')
check('picked food joins meal', (await text()).includes('Apple'))
await click('Remove Oatmeal'); await click('Dinner'); await click('Save changes'); await wait(300)
d = await dump()
const m = d.meals[0]
check('meal edit saved', m.name === 'Morning bowl' && m.meal === 'dinner' && m.items.length === 2 && m.items[0].grams === 200 && m.items[0].calories === 120 && m.items[1].name === 'Apple', JSON.stringify(m))
check('editing a meal leaves logged entries alone', same(e1, d.entries))
await click('Log Morning bowl'); await wait(300)
d = await dump(); const e2 = d.entries
check('edited meal logs', e2.length === e1.length + 2)
await click('Edit Morning bowl'); await click('Delete this meal'); await audit('delete meal confirm')
await click('Cancel'); check('Cancel keeps the meal', (await dump()).meals.length === 1)
await click('Delete this meal'); await click('Yes, delete'); await wait(300)
d = await dump(); check('meal deleted', !d.meals.length); check('deleting a meal never removes logged entries', same(e2, d.entries))

// ---- Create buttons
await click('All'); await click('Create meal'); await audit('new meal panel')
check('empty meal cannot be saved', await isDisabled('Save meal'))
await fill('Name', 'Fruit snack'); await click('Add a food'); await fill('Name', 'Apple'); await wait(700); await click('Apple', false); await click('Add food'); await click('Save meal'); await wait(300)
check('Create meal saves', (await dump()).meals.some((x) => x.name === 'Fruit snack' && x.items.length === 1))
await click('Create recipe'); await audit('new recipe panel')
await fill('Name', 'Yogurt bowl'); await fill('Servings', '2'); await click('Add an ingredient'); await fill('Name', 'Greek yogurt'); await wait(700); await click('Greek yogurt', false); await click('Add ingredient'); await click('Save recipe'); await wait(400)
d = await dump()
const rf = d.foods.find((f) => f.name === 'Yogurt bowl')
check('Create recipe saves food and recipe', !!rf && rf.source === 'recipe' && d.recipes.some((r) => r.name === 'Yogurt bowl' && r.foodId === rf.id && r.servings === 2), JSON.stringify(d.recipes))
await click('Create recipe'); await fill('Name', 'Yogurt bowl'); await click('Add an ingredient'); await fill('Name', 'Apple'); await wait(700); await click('Apple', false); await click('Add ingredient'); await click('Save recipe'); await wait(300)
check('duplicate recipe name refused, nothing replaced', (await text()).includes('already have a recipe') && same(rf, (await dump()).foods.find((f) => f.name === 'Yogurt bowl')))
await click('Close')
await click('Import recipe'); check('Import recipe opens', (await buttons()).includes('Import'))
await setInput(`document.querySelector('input[inputmode=url]')`, 'https://example.com/stew'); await wait(100); await click('Import'); await wait(500)
await audit('recipe preview'); check('recipe servings box stays small', (await ev(`document.querySelector('input[type=number]').getBoundingClientRect().width`)) <= 90)
await click('Save recipe'); await wait(400); check('imported recipe saves', (await dump()).recipes.some((r) => r.name === 'Web stew'))
await click('Create food'); await fill('Name', 'Banana bread'); await fill('Calories / serving', '200'); await click('Save'); await wait(300)
check('Create food saves', (await dump()).foods.some((f) => f.name === 'Banana bread'))
await click('Set up repeat'); await click('Apple', false); await wait(300)
check('Set up repeat pins food', (await dump()).foods.find((f) => f.id === 4).favorite === true)
await click('Repeats'); t = await text(); check('pinned food in Repeats', t.includes('Apple'))
const r0 = await dump(); await click('Log Apple'); await wait(300)
check('repeat logs in one tap', (await logged()).length === r0.entries.length + 1)
await click('Undo'); await wait(300); check('repeat Undo exact', same(r0, await dump()))
await click('Unpin Apple'); await wait(200); check('unpin works', !(await dump()).foods.find((f) => f.id === 4).favorite)

// ---- Search
await click('Today'); await click('Search'); await audit('search empty')
check('search box ready to type', await ev(`document.activeElement?.placeholder==='Search for a food'`))
await byAria('Search for a food', 'apple'); await wait(700); await audit('search results')
check('search finds saved food', (await text()).includes('Apple'))
await click('Edit Apple'); await fill('Name', 'Green apple'); await click('Save'); await wait(400)
check('search shows edit at once', (await text()).includes('Green apple'))
await click('Edit Green apple'); check('reopening shows latest', (await value('Name')) === 'Green apple'); await click('Delete this food'); await click('Yes, delete'); await wait(400)
check('deleted food leaves results', !(await listText()).includes('Green apple'), await listText())
await byAria('Search for a food', 'zzqq'); await wait(900); check('search no matches', (await text()).includes("No foods found for 'zzqq'"))
await audit('search nothing found')
await click('Create this food'); check('add keeps typed name', (await value('Name')) === 'zzqq'); await click('Close')
{ const all = await logged(); check('every logged entry survived every delete', [...seeded, ...e2].every((e) => all.some((x) => same(x, e))), JSON.stringify(all.map((x) => x.name))) }

// ---- Settings keeps everything
await click('Settings'); await audit('settings')
check('all settings present', (await value('Calories (kcal)')) === '1800' && (await value('Protein (g)')) === '120' && (await value('Carbs (g)')) === '200' && (await value('Fat (g)')) === '60' && (await value('Worker URL')) === 'http://localhost:8787' && (await value('Shared secret')) === 'test-secret')
check('secret stays hidden', (await ev(`${fieldSel('Shared secret')}.type`)) === 'password')
await fill('Calories (kcal)', '1900'); await fill('Worker URL', 'http://localhost:8788'); await wait(250); await send('Page.reload'); await wait(1200)
await click('Settings'); check('settings survive reload', (await value('Calories (kcal)')) === '1900' && (await value('Worker URL')) === 'http://localhost:8788')
await fill('Worker URL', 'http://localhost:8787'); await click('Today'); check('target change reaches Today', (await text()).includes('1,900'))

// ---- Over target stays red and readable
await ev(`new Promise(res=>{const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const t=d.transaction('entries','readwrite');t.objectStore('entries').put({date:'${day}',meal:'snack',name:'Huge meal',grams:900,calories:3000,protein:200,carbs:300,fat:100,createdAt:Date.now()});t.oncomplete=()=>{d.close();res(1)}}})`)
await send('Page.reload'); await wait(1200); await audit('today over target')

// ---- Phone set to dark mode must not bring dark back
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await wait(250)
for (const tab of ['Today', 'Progress', 'My Foods', 'Settings']) { await click(tab); await wait(300); await audit('phone dark mode ' + tab) }
await send('Emulation.setEmulatedMedia', { features: [] })

// ---- Sideways scroll on every tab and phone size
for (const w of [320, 360, 390, 430]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 740, deviceScaleFactor: 1, mobile: true }); await wait(250)
  for (const tab of ['Today', 'Progress', 'My Foods', 'Settings']) {
    await click(tab); await wait(200)
    const sw = await ev(`Math.max(document.documentElement.scrollWidth, document.querySelector('main').scrollWidth)`)
    check(`no sideways scroll ${tab} at ${w}`, sw <= w, String(sw))
  }
}
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true })
await click('My Foods'); await audit('my foods at 320'); await click('Settings'); await audit('settings at 320')

// ---- Phone chrome
check('status bar colour is light', (await ev(`document.querySelector('meta[name=theme-color]').content`)) === '#ffffff')
const man = await (await fetch('http://localhost:4179/manifest.webmanifest')).json()
check('install colours are light', man.theme_color === '#ffffff' && man.background_color === '#ffffff')
const ico = await (await fetch('http://localhost:4179/icon.svg')).text()
check('app icon has no old colours', !/0f172a|22c55e/i.test(ico))
check('database version unchanged', (await dump()).version === 20)

console.log(`\nRESULT ${pass} passed, ${fail} failed, ${audited.length} screens scanned`)
console.log('lowest text contrast per state (top 6):')
console.log(audited.map((a) => a).sort((a, b) => parseFloat(a.match(/lowest ([\d.]+)/)[1]) - parseFloat(b.match(/lowest ([\d.]+)/)[1])).slice(0, 6).join('\n'))
console.log('problems:', JSON.stringify(problems, null, 1))
ws.close(); chrome.kill(); process.exit(fail ? 1 : 0)

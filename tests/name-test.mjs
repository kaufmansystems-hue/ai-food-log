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
  const ALLOWED = { '255,255,255':'card','248,250,252':'page','47,107,79':'brand','36,87,63':'brand-strong','232,242,236':'fast-bg','31,77,56':'fast-ink','62,107,85':'fast-muted','185,214,197':'fast-ring','15,23,42':'ink','30,41,59':'brand-strong','241,245,249':'soft','226,232,240':'line','203,213,225':'edge','91,107,128':'muted','56,109,87':'accent','232,239,232':'accent-soft','124,199,160':'accent-bright','220,235,225':'bubble','138,90,43':'warn','251,239,225':'warn-soft','179,64,47':'danger','250,233,230':'danger-soft' };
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

// Appended after the shared harness (head.mjs).
const { readFileSync } = await import('node:fs')
const PHOTO = process.env.REPO + '/public/icon-512.png'
const norm = (x) => {
  const g = (...ids) => x.foodNutrients.find((n) => ids.includes(n.nutrientId) && typeof n.value === 'number')?.value
  const calories = g(1008, 2047, 2048), protein = g(1003), carbs = g(1005), fat = g(1004)
  if ([calories, protein, carbs, fat].some((v) => v == null)) return null
  return { fdcId: x.fdcId, name: x.description, per100g: { calories: Math.round(calories), protein, carbs, fat } }
}
const U = {}
for (const [q, f] of [['apple', 'apple'], ['banana', 'banana'], ['carrot', 'carrot'], ['broccoli', 'broccoli'], ['black beans', 'black_beans'], ['rice', 'rice'], ['rice cooked', 'rice_cooked'], ['chicken breast', 'chicken_breast'], ['egg', 'egg'], ['dried apricots', 'dried_apricots']])
  U[q] = JSON.parse(readFileSync(`${process.env.REPO}/tests/usda/${f}.json`)).foods.map(norm).filter(Boolean)
U['zeta bar'] = [{ fdcId: 1, name: 'Zeta bar', per100g: { calories: 500, protein: 10, carbs: 60, fat: 25 } }]

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('DOM.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__U=${JSON.stringify(U)};window.__items=[];window.__calls=[];window.__recipe=null;
  const J=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{'Content-Type':'application/json'}});
  const real=window.fetch.bind(window);
  window.fetch=async(u,o)=>{u=String(u);if(/localhost:4179/.test(u)||u.startsWith('/'))return real(u,o);const url=new URL(u),p=url.pathname;window.__calls.push(p+url.search);
    if(p==='/ai/parse-food'||p==='/ai/estimate-meal')return J({items:window.__items});
    if(p==='/recipe/import')return J({recipe:window.__recipe});
    if(p==='/usda/search'){const q=url.searchParams.get('q').toLowerCase();const base=q.replace(/ (raw|cooked)$/,'');return J({foods:window.__U[q]??window.__U[base]??[]})}
    return J({foods:[],products:[],items:[]})};
` })
await send('Page.addScriptToEvaluateOnNewDocument', { source: COMPAT + ";(()=>{const D=Date;const n=new D();n.setHours(12,30,0,0);const off=n.getTime()-D.now();class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.Date=F})();" })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1100)
const TODAY = await ev(`(()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()`)
const food = (id, name, kcal, extra = {}) => ({ id, name, per100g: { calories: kcal, protein: 5, carbs: 10, fat: 2 }, defaultServingGrams: 100, source: 'user', lastUsedAt: Date.now() - 864e5, useCount: 3, ...extra })
const seed = {
  settings: [{ id: 'main', calories: 2000, protein: 120, carbs: 200, fat: 60, workerUrl: 'http://localhost:8787', appSecret: 't' }],
  foods: [
    food(1, 'Apples, dried, sulfured, uncooked', 243, { source: 'usda', usualGrams: 182 }),
    // A family food from USDA nobody here has used yet; shared, so the one-time tidy-up of unused search results keeps it.
    food(2, 'Rice, brown, long-grain, raw', 367, { source: 'usda', lastUsedAt: undefined, useCount: undefined, shared: true }),
    food(3, 'My oats', 380, { defaultServingGrams: 40 }),
    food(4, 'Protein shake', 400),
    food(5, 'Greek yogurt', 60, { brand: 'Fage', defaultServingGrams: 150, usualGrams: 170 }),
    food(6, 'Toast', 265),
  ],
  entries: [
    { id: 1, date: TODAY, meal: 'lunch', foodId: 1, name: 'Apples, dried, sulfured, uncooked', grams: 182, calories: 442, protein: 1.7, carbs: 120, fat: 0.6, createdAt: Date.now() - 36e5, time: '12:00' },
    { id: 2, date: TODAY, meal: 'breakfast', foodId: 6, name: 'Toast', grams: 50, calories: 133, protein: 2.5, carbs: 5, fat: 1, createdAt: Date.now() - 72e5, time: '08:00', estimate: true },
    { id: 3, date: TODAY, meal: 'breakfast', foodId: 6, name: 'Second toast', grams: 50, calories: 133, protein: 2.5, carbs: 5, fat: 1, createdAt: Date.now() - 71e5, time: '08:05' },
    { id: 4, date: TODAY, meal: 'snack', foodId: 6, name: 'Third toast', grams: 50, calories: 133, protein: 2.5, carbs: 5, fat: 1, createdAt: Date.now() - 70e5, time: '16:00' },
  ],
  meals: [], recipes: [],
}
await ev(`new Promise((res,rej)=>{const s=${JSON.stringify(seed)};const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names,'readwrite');names.forEach(n=>{const st=t.objectStore(n);st.clear();(s[n]||[]).forEach(r=>st.put(r))});t.oncomplete=()=>{d.close();res()};t.onerror=()=>rej(t.error)}})`)
await send('Page.reload'); await wait(1000)
const start = await dump()
const foods = async () => (await dump()).foods
const entries = async () => (await dump()).entries
const box = `document.querySelector('input[placeholder="What did you eat?"]')`
const attach = async (sel) => { const { result: { root } } = await send('DOM.getDocument', { depth: 0 }); const { result: { nodeId } } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: sel }); await send('DOM.setFileInputFiles', { nodeId, files: [PHOTO] }) }
const review = async (items) => { await ev(`window.__items=${JSON.stringify(items)}`); await setInput(box, 'something'); await wait(120); await click('Review food →'); await wait(900) }
const rows = () => ev(`[...document.querySelectorAll('.fixed li button')].map(b=>b.innerText.split(String.fromCharCode(10)).join(' | '))`)
const rowBtn = (name) => `[...document.querySelectorAll('.fixed li button')].find(b=>b.innerText.includes(${JSON.stringify(name)}))`
const openRow = async (name) => { await ev(`${rowBtn(name)}.click()`); await wait(300) }
const tapRow = async (name) => { await ev(`[...document.querySelectorAll('main li button')].filter(b=>b.innerText.includes(${JSON.stringify(name)})).pop().click()`); await wait(300) }
// Real focus, real key-by-key typing and real finger taps.
const realTap = async (sel) => {
  await ev(`(${sel}).scrollIntoView({block:'nearest'})`); await wait(60)
  const r = await ev(`(()=>{const r=(${sel}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 })
  await wait(280)
}
const realType = async (label, txt) => {
  await realTap(fieldSel(label))
  await ev(`(${fieldSel(label)}).select()`)
  for (const ch of txt) { await send('Input.insertText', { text: ch }); await wait(30) }
  await wait(650)
}
const LIST = `document.querySelector('ul[aria-label="Matching foods"]')`
const listOpen = () => ev(`!!${LIST}`)
const listed = () => ev(`[...(${LIST}?.querySelectorAll('button')??[])].map(b=>b.innerText.split(String.fromCharCode(10)).join(' | '))`)
const option = (name) => `[...${LIST}.querySelectorAll('button')].find(b=>b.innerText.includes(${JSON.stringify(name)}))`
const pick = async (name) => { await realTap(option(name)); await wait(250) }

// ---- 1. Your nine foods, through the real review screen, using real USDA data
const NINE = [
  ['apple', 182, 95, /^Apples, .*with skin, raw/],
  ['banana', 118, 105, /^Bananas, raw$/],
  ['carrot', 61, 25, /^Carrots, raw$/],
  ['broccoli', 90, 31, /^Broccoli, raw$/],
  ['black beans', 172, 227, /^Beans, black, mature seeds, cooked, boiled, without salt$/],
  ['rice', 158, 205, /^Rice, white, .*cooked/],
  ['chicken breast', 120, 198, /^Chicken, broilers? or fryers, breast, .*meat only, cooked, roasted$/],
  ['egg', 50, 78, /^Egg, whole, cooked, hard-boiled$/],
  ['dried apricots', 40, 96, /^Apricots, dried, sulfured, uncooked$/],
]
await review(NINE.map(([name, grams, calories]) => ({ name, grams, calories, protein: 1, carbs: 10, fat: 1 })))
await wait(1200)
let r = await rows()
console.log(r.join('\n'))
for (const [i, [q, grams, calories, want]] of NINE.entries()) {
  const row = r[i] ?? ''
  check(`${q}: everyday version`, want.test(row.split(' | ')[0]), row)
  check(`${q}: says Known food`, row.includes('Known food') && !row.includes('AI estimate'), row)
  check(`${q}: keeps the AI's amount`, row.includes(`${grams} g`), row)
  const kcal = Number(row.match(/(\d+) kcal/)?.[1])
  check(`${q}: calories near the AI's ${calories}`, kcal <= calories * 2 && kcal >= calories / 2, row)
}
await audit('nine matched foods')
let f = await foods()
check('old dried apples are still saved, with their amount', same(f.find((x) => x.id === 1), start.foods[0]))
check('old raw brown rice still saved', same(f.find((x) => x.id === 2), start.foods[1]))
await click('Back'); await wait(300)

// ---- 2. Safety check
await review([{ name: 'Protein shake', grams: 250, calories: 120, protein: 20, carbs: 5, fat: 2 }, { name: 'Zeta bar', grams: 50, calories: 50, protein: 2, carbs: 8, fat: 1 }, { name: 'Banana', grams: 118, calories: 105, protein: 1, carbs: 27, fat: 0 }])
await wait(800)
r = await rows()
check('my food at 1000 kcal vs AI 120 is not trusted', r[0].includes('120 kcal') && r[0].includes('AI estimate') && !r[0].includes('Known food'), r[0])
check('database food at 250 kcal vs AI 50 is not trusted', r[1].includes('50 kcal') && r[1].includes('AI estimate') && !r[1].includes('Known food'), r[1])
check('a good match next to them still works', r[2].includes('Known food'), r[2])
await audit('uncertain foods')
await click('✓ Log all foods'); await wait(500)
let e = (await entries()).find((x) => x.name === 'Zeta bar')
check('logged as an estimate with the AI numbers', e?.estimate === true && e.calories === 50, JSON.stringify(e))
check('my saved shake is unchanged', same((await foods()).find((x) => x.id === 4), start.foods[3]))
await ev(`window.__items=[{name:'Protein shake',grams:250,calories:120,protein:20,carbs:5,fat:2}]`)
await click('Log food'); await wait(300); await attach('input[capture]:not([aria-label])'); await wait(900)
await click('✓ Log all foods'); await wait(600)
e = (await entries()).at(-1)
check('meal photo uses the same check', e.calories === 120 && e.estimate === true && e.foodId !== 4, JSON.stringify(e))
await click('Today'); await wait(300)

// ---- 3. Review: Edit food
const before = (await foods()).length
await review([{ name: 'Apple', grams: 182, calories: 95, protein: 0.5, carbs: 25, fat: 0.3 }]); await wait(400)
await openRow('Apples')
check('no list when the box opens', !(await listOpen()))
const saveY = () => ev(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Save changes').getBoundingClientRect().top`)
const y0 = await saveY()
await realType('Name', 'yogurt')
let l = await listed()
check('typing shows matches', (await listOpen()) && l.length >= 2, l.join(' // '))
check('my food comes first', l[0].includes('Greek yogurt') && l[0].includes('Fage') && l[0].includes('My food'), l[0])
check('the list moves nothing', (await saveY()) === y0)
await audit('name search open')
check('typing stores nothing', (await foods()).length === before)
await pick('Greek yogurt')
check('list closes after picking', !(await listOpen()))
check('name becomes the food', (await value('Name')) === 'Greek yogurt (Fage)', await value('Name'))
check('my amount is kept', (await value('Amount')) === '182', await value('Amount'))
check('numbers follow the food at that amount', (await value('Calories')) === '109' && (await value('Protein')) === '9.1' && (await value('Carbs')) === '18.2' && (await value('Fat')) === '3.6', [await value('Calories'), await value('Protein'), await value('Carbs'), await value('Fat')].join())
await realType('Amount', '100')
check('a new amount rescales the picked food', (await value('Calories')) === '60' && (await value('Protein')) === '5', await value('Calories'))
await realTap(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Save changes')`); await wait(300)
r = await rows()
check('saved as a known food', r[0].includes('Greek yogurt (Fage)') && r[0].includes('Known food') && r[0].includes('60 kcal'), r[0])
await openRow('Greek yogurt')
await realType('Name', 'broccoli'); await wait(300)
l = await listed()
check('database foods show after typing', l.some((x) => x.startsWith('Broccoli, chinese, raw')), l.join(' // '))
check('the everyday version leads the database', l[0].startsWith('Broccoli, raw'), l[0])
check('and there is a way to keep my text', l.at(-1) === 'Keep what I typed', l.at(-1))
await audit('database results')
check('still nothing stored', (await foods()).length === before)
await pick('Broccoli, chinese, raw')
check('picking stores only that one food', (await foods()).length === before + 1 && (await foods()).at(-1).name === 'Broccoli, chinese, raw' && (await foods()).at(-1).source === 'usda')
check('picked food at 100 g', (await value('Calories')) === '26' && (await value('Amount')) === '100', await value('Calories'))
await click('Save changes'); await wait(250)
await click('✓ Log all foods'); await wait(500)
e = (await entries()).at(-1)
const chosen = (await foods()).find((x) => x.name === 'Broccoli, chinese, raw')
check('logged with the picked food', e.name === 'Broccoli, chinese, raw' && e.foodId === chosen.id && e.calories === 26 && e.grams === 100 && !e.estimate, JSON.stringify(e))

// keep typing, no pick
await review([{ name: 'Apple', grams: 182, calories: 95, protein: 0.5, carbs: 25, fat: 0.3 }]); await wait(400)
await openRow('Apples')
const kcal0 = await value('Calories')
await realType('Name', 'yogurt from the market')
await realTap(`[...document.querySelectorAll('h2')].pop()`)
check('my text stays', (await value('Name')) === 'yogurt from the market')
check('my numbers stay', (await value('Calories')) === kcal0 && (await value('Amount')) === '182')
await click('Save changes'); await wait(250)
r = await rows()
check('renamed by hand is no longer a known food', r[0].includes('yogurt from the market') && !r[0].includes('Known food'), r[0])
await openRow('yogurt from the market')
await realType('Name', 'yogurt')
await realTap(`[...${LIST}.querySelectorAll('button')].find(b=>b.innerText==='Keep what I typed')`)
check('Keep what I typed closes the list', !(await listOpen()) && (await value('Name')) === 'yogurt')
await click('Close'); await wait(200)

// amounts on a new line
await click('Add another food'); await wait(300)
check('new line starts at 100', (await value('Amount')) === '100')
await realType('Name', 'yogurt'); await pick('Greek yogurt')
check('no amount set: uses my usual serving', (await value('Amount')) === '170' && (await value('Calories')) === '102', await value('Amount'))
await click('Close'); await wait(200)
await click('Add another food'); await wait(300)
await realType('Amount', '250'); await realType('Name', 'oats'); await pick('My oats')
check('an amount I typed first is kept', (await value('Amount')) === '250' && (await value('Calories')) === '950', await value('Amount'))
await click('Close'); await wait(200)
await openRow('yogurt from the market')
await realType('Amount', '0'); await ev(`(()=>{const i=${fieldSel('Amount')};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(100)
await realType('Name', 'oats'); await pick('My oats')
check('emptied amount: uses the usual serving', (await value('Amount')) === '40' && (await value('Calories')) === '152', await value('Amount'))
await click('Close'); await wait(200)
await click('Back'); await wait(300)

// ---- 4. Editing an entry
await tapRow('Second toast')
check('entry editor has a Name box with the name', (await value('Name')) === 'Second toast')
check('sheet has a plain title', (await text()).includes('Edit entry'))
await audit('edit entry name')
const untouched = (await entries()).find((x) => x.id === 3)
await click('Save'); await wait(300)
check('saving unchanged changes nothing', same((await entries()).find((x) => x.id === 3), untouched))
await tapRow('Second toast'); await realType('Name', 'Toast with jam'); await click('Save'); await wait(300)
e = (await entries()).find((x) => x.id === 3)
check('renamed by hand keeps numbers and amount', e.name === 'Toast with jam' && e.calories === 133 && e.grams === 50 && e.time === '08:05' && !e.foodId, JSON.stringify(e))

// the exact wrong entry from your log
await tapRow('Apples, dried')
await realType('Name', 'apple'); await wait(300)
l = await listed()
check('my dried apples still offered first', l[0].startsWith('Apples, dried'), l[0])
check('then the fresh ones', l[1].startsWith('Apples,') && l[1].includes('with skin, raw'), l[1])
const fresh = l[1].split(' | ')[0]
await pick(fresh)
await audit('entry after picking')
check('stats follow the fresh apple at 182 g', (await text()).includes('118') || (await text()).includes('111'), (await text()).slice(0, 300))
await click('Save'); await wait(350)
e = (await entries()).find((x) => x.id === 1)
const freshFood = (await foods()).find((x) => x.name === fresh)
check('the 442 kcal entry is fixed at the same amount, time and meal', e.name === fresh && e.grams === 182 && e.calories === Math.round(freshFood.per100g.calories * 1.82) && e.time === '12:00' && e.meal === 'lunch' && e.foodId === freshFood.id, JSON.stringify(e))
check('the picked food counts as used', !!freshFood.lastUsedAt)
await ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.startsWith('ESTToast')).click()`); await wait(300)
check('estimate note shows first', (await text()).includes('Estimate'))
await realType('Name', 'yogurt'); await pick('Greek yogurt')
check('estimate note goes after picking', !(await text()).includes('Estimate —'))
await click('Save'); await wait(300)
e = (await entries()).find((x) => x.id === 2)
check('estimate flag cleared, brand kept in the name', e.estimate === false && e.name === 'Greek yogurt (Fage)' && e.foodId === 5 && e.grams === 50 && e.calories === 30, JSON.stringify(e))
await tapRow('Third toast'); await ev(`(()=>{const i=[...document.querySelectorAll('.fixed input[type=number]')][0];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(100)
await realType('Name', 'yogurt'); await pick('Greek yogurt')
check('entry with no amount uses the usual serving', (await ev(`[...document.querySelectorAll('.fixed input[type=number]')][0].value`)) === '170')
await click('Close'); await wait(200)

// ---- 5. Recipe ingredients
await ev(`window.__recipe={name:'Fruit bowl',servings:2,sourceUrl:'',via:'text',ingredients:[{text:'1 banana',name:'Banana',grams:118,calories:105,protein:1,carbs:27,fat:0.4},{text:'2 scoops mystery',name:'Mystery scoop',grams:60,calories:200,protein:5,carbs:30,fat:5}]}`)
await click('More', false); await click('Recipe URL or text', false); await click('Paste text')
await ev(`(()=>{const i=document.querySelector('textarea[aria-label="Recipe text"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(i,'a recipe');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(100)
await click('Import'); await wait(900)
await audit('recipe preview')
await click('Edit Mystery scoop'); await wait(300)
check('ingredient editor opens', (await text()).includes('Edit ingredient') && (await value('Name')) === 'Mystery scoop' && (await value('Amount')) === '60')
await realType('Name', 'yogurt'); await pick('Greek yogurt')
check('ingredient keeps its amount, numbers follow', (await value('Amount')) === '60' && (await value('Calories')) === '36', await value('Calories'))
await audit('ingredient editor')
await click('Save changes'); await wait(300)
let t = await text()
check('list shows it as matched', t.includes('Greek yogurt (Fage)') && /60 g ✓/.test(t), t.slice(0, 400))
await click('Edit Banana'); await wait(300); await realType('Name', 'Plain banana'); await click('Save changes'); await wait(300)
t = await text(); check('typed ingredient name is kept, marked as not matched', t.includes('Plain banana') && /118 g ~/.test(t))
await click('Save recipe'); await wait(500)
let d = await dump()
const rec = d.recipes.find((x) => x.name === 'Fruit bowl')
check('recipe saved with the changed ingredients', rec?.ingredients.length === 2 && rec.ingredients[1].foodId === 5 && rec.ingredients[1].name === 'Greek yogurt (Fage)' && rec.ingredients[0].name === 'Plain banana' && !rec.ingredients[0].foodId, JSON.stringify(rec?.ingredients))
await ev(`document.querySelectorAll('.fixed button[aria-label=Close]').forEach(b=>b.click())`); await wait(250)

// hand-built recipe
await click('My Foods'); await wait(300)
await click('Create recipe'); await wait(300)
await fill('Name', 'Hand bowl'); await click('Add an ingredient'); await wait(300); await realType('Name', 'My oats'); await pick('My oats'); await click('Add ingredient'); await wait(300)
await click('Edit My oats'); await wait(300)
check('hand-built recipe ingredient opens', (await text()).includes('Edit ingredient') && (await value('Amount')) === '40')
await realType('Name', 'yogurt'); await pick('Greek yogurt'); await click('Save changes'); await wait(300)
check('line shows the picked food', (await text()).includes('Greek yogurt (Fage)') && (await text()).includes('24 kcal'), (await text()).slice(-300))
await click('Save recipe'); await wait(450)
d = await dump()
check('hand-built recipe saved with it', d.recipes.find((x) => x.name === 'Hand bowl')?.ingredients[0].foodId === 5 && d.recipes.find((x) => x.name === 'Hand bowl').perServing.calories === 24, JSON.stringify(d.recipes.at(-1)))

// foods inside a saved meal use the same editor
await click('Create meal'); await wait(300)
await fill('Name', 'Plain lunch'); await click('Add a food'); await wait(300); await realType('Name', 'My oats'); await pick('My oats'); await click('Add food'); await wait(300)
await click('Edit My oats'); await wait(300); await realType('Name', 'yogurt'); await pick('Greek yogurt'); await click('Save changes'); await wait(300)
await realType('Name', 'yogurt'); check('a meal name is not a food, so it does not search', !(await listOpen()))
await fill('Name', 'Plain lunch'); await click('Save meal'); await wait(450)
d = await dump()
check('saved meal keeps the picked food', d.meals.at(-1)?.items[0].foodId === 5 && d.meals.at(-1).items[0].calories === 24, JSON.stringify(d.meals.at(-1)))

// ---- 6. Creating and editing a saved food
const count = (await foods()).length
await click('Create food'); await wait(300)
check('new food starts at 100 g', (await value('Serving')) === '100')
await realType('Name', 'yogurt'); await audit('new food list')
await pick('Greek yogurt')
check('no serving set: uses the usual serving', (await value('Serving')) === '170' && (await value('Calories')) === '102' && (await value('Brand')) === 'Fage', [await value('Serving'), await value('Calories'), await value('Brand')].join())
await realType('Serving', '100')
check('a new serving rescales the picked numbers', (await value('Calories')) === '60')
await realType('Calories', '75'); await realType('Serving', '200')
check('a number I typed is not overwritten', (await value('Calories')) === '75')
await realType('Name', 'Yogurt for the kids'); await click('Save'); await wait(450)
let nf = (await foods()).at(-1)
check('saved as a new food, with my text', nf.name === 'Yogurt for the kids' && (await foods()).length === count + 1 && nf.defaultServingGrams === 200, JSON.stringify(nf))
check('the picked food itself is unchanged', same((await foods()).find((x) => x.id === 5).per100g, start.foods[4].per100g))
await click('Create food'); await wait(300)
await realType('Serving', '30'); await realType('Name', 'oats'); await pick('My oats')
check('a serving I typed is kept', (await value('Serving')) === '30' && (await value('Calories')) === '114', await value('Calories'))
await click('Close'); await wait(250)
await click('Foods'); await wait(300); await click('Edit Toast'); await wait(300)
check('editing shows no list at first', !(await listOpen()) && (await value('Name')) === 'Toast')
await realType('Name', 'yogurt'); await pick('Greek yogurt')
check('editing keeps its serving', (await value('Serving')) === '100' && (await value('Calories')) === '60', await value('Serving'))
await click('Close'); await wait(250)
check('closing without saving changes nothing', same((await foods()).find((x) => x.id === 6), start.foods[5]))
await click('All'); await wait(200)

// ---- 7. Quick add and the label form also create saved foods
await click('Today'); await wait(300)
await click('More', false); await click('Quick add', false); await wait(250)
await realType('Name', 'yogurt'); await pick('Greek yogurt')
check('quick add fills the usual serving', (await value('Name')) === 'Greek yogurt' && (await value('Calories')) === '102' && (await value('Protein')) === '8.5', await value('Calories'))
await click('Close'); await wait(250)
await click('Log food'); await wait(300); await click('Nutrition label', false); await wait(300); await click('Enter values manually'); await wait(300)
await realType('Name', 'yogurt'); await audit('label form list'); await pick('Greek yogurt')
check('label form fills name, brand and numbers', (await value('Name')) === 'Greek yogurt' && (await value('Brand')) === 'Fage' && (await value('Serving')) === '170' && (await value('Calories')) === '102', await value('Serving'))
await realType('Serving', '50')
await click('Close'); await wait(250)
await click('Today'); await wait(300)

// ---- 8. No food database reachable: my own foods still appear
await ev(`window.__U={}`)
await review([{ name: 'Plain thing', grams: 100, calories: 100, protein: 5, carbs: 5, fat: 5 }]); await wait(400)
await openRow('Plain thing'); await realType('Name', 'oats')
check('my foods appear with nothing from the database', (await listed())[0].startsWith('My oats'))
await click('Close'); await wait(200); await click('Back'); await wait(300)

// ---- 9. Smallest phone
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: true }); await wait(250)
await review([{ name: 'Plain thing', grams: 100, calories: 100, protein: 5, carbs: 5, fat: 5 }]); await wait(400)
await openRow('Plain thing'); await realType('Name', 'yogurt'); await audit('name search at 320')
const box320 = await ev(`(()=>{const r=${LIST}.getBoundingClientRect();return r.left>=0&&r.right<=320})()`)
check('list fits a small phone', box320)
await realType('Name', 'oats'); await pick('My oats')
check('picking works on a small phone', (await value('Amount')) === '100' && (await value('Calories')) === '380')
await click('Close'); await wait(200); await click('Back'); await wait(300)
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })

// ---- 10. Nothing of yours lost
d = await dump()
for (const old of start.foods.filter((x) => x.id !== 1 && x.id !== 3 && x.id !== 5 && x.id !== 6)) check('still saved: ' + old.name, same(d.foods.find((x) => x.id === old.id), old))
for (const old of start.foods) check('still there: ' + old.name, d.foods.some((x) => x.id === old.id))
check('every entry still there', start.entries.every((o) => d.entries.some((x) => x.id === o.id)))
check('same database version', d.version === start.version, d.version)

console.log(`\nRESULT ${pass} passed, ${fail} failed`)
console.log('problems:', JSON.stringify(problems))
chrome.kill(); process.exit(0)

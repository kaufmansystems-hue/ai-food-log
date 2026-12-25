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
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const RD=Date;const saved=sessionStorage.getItem('fakeNow');let off=saved?Number(saved):0;
  window.__setNow=(s)=>{off=new RD(s).getTime()-RD.now();sessionStorage.setItem('fakeNow',String(off))};
  class D extends RD{constructor(...a){if(a.length)super(...a);else super(RD.now()+off)}static now(){return RD.now()+off}}
  window.Date=D;
  window.__calls=[];const real=window.fetch.bind(window);
  window.fetch=async(u,o)=>{u=String(u);if(/localhost:4179/.test(u)||u.startsWith('/'))return real(u,o);window.__calls.push(u);return new Response(JSON.stringify({foods:[],products:[],items:[]}),{status:200})};
` })
await send('Page.addScriptToEvaluateOnNewDocument', { source: COMPAT + "" })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1200)
const TODAY = '2026-11-04'
const setNow = async (hhmm) => { await ev(`window.__setNow('${TODAY}T${hhmm}:00')`); await send('Page.reload'); await wait(1000) }
await setNow('08:00')
const food = (id, name, kcal, serving, uses, extra = {}) => ({ id, name, per100g: { calories: kcal, protein: 10, carbs: 10, fat: 5 }, defaultServingGrams: serving, source: 'user', lastUsedAt: Date.parse(TODAY) - 864e5, useCount: uses, ...extra })
const day = (n) => { const d = new Date(TODAY + 'T12:00:00'); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10) }
let eid = 1
const entry = (n, meal, f, grams = 100) => ({ id: eid++, date: day(n), meal, foodId: f.id, name: f.name, grams, calories: 100, protein: 5, carbs: 5, fat: 5, createdAt: Date.parse(day(n) + 'T12:00:00') + eid })
const eggs = food(1, 'Eggs', 150, 100, 4), toast = food(2, 'Toast', 260, 60, 4), coffee = food(3, 'Coffee', 2, 240, 1), pasta = food(4, 'Pasta', 150, 200, 9), rice = food(5, 'Rice', 130, 200, 8), soup = food(6, 'Soup', 50, 300, 7)
const seed = {
  settings: [{ id: 'main', calories: 2000, protein: 120, carbs: 200, fat: 60 }],
  foods: [eggs, toast, coffee, pasta, rice, soup],
  entries: [...[1, 2, 3, 4].flatMap((n) => [entry(n, 'breakfast', eggs), entry(n, 'breakfast', toast, 60)]), ...[1, 2, 3, 4, 5].map((n) => entry(n, 'dinner', pasta, 200)), entry(1, 'lunch', rice, 200), entry(2, 'lunch', soup, 300)],
  meals: [
    { id: 1, name: 'Morning plate', meal: 'breakfast', items: [{ foodId: 1, name: 'Eggs', grams: 100, calories: 150, protein: 10, carbs: 10, fat: 5 }], createdAt: 1 },
    { id: 2, name: 'Dinner plate', meal: 'dinner', items: [{ foodId: 4, name: 'Pasta', grams: 200, calories: 300, protein: 20, carbs: 20, fat: 10 }], createdAt: 2 },
  ],
  recipes: [],
}
await ev(`new Promise((res,rej)=>{const s=${JSON.stringify(seed)};const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names,'readwrite');names.forEach(n=>{const st=t.objectStore(n);st.clear();(s[n]||[]).forEach(r=>st.put(r))});t.oncomplete=()=>{d.close();res(true)};t.onerror=()=>rej(t.error)}})`)
await send('Page.reload'); await wait(1100)
const start = await dump()
const cards = () => ev(`[...document.querySelectorAll('main button[aria-label^="Log "]')].map(b=>b.getAttribute('aria-label')).filter(a=>!a.startsWith('Log shortcut')).map(a=>a.slice(4))`)
const shortcuts = () => ev(`[...document.querySelectorAll('main button[aria-label^="Log shortcut "]')].map(b=>b.getAttribute('aria-label').slice(13))`)
const foodRow = async (id) => (await dump()).foods.find((f) => f.id === id)
const todayEntries = async () => (await dump()).entries.filter((e) => e.date === TODAY)

// ---- Time of day
let c = await cards(), s = await shortcuts()
check('morning: breakfast foods first', c[0] === 'Eggs' && c[1] === 'Toast', c.join())
check('morning: says why', (await text()).includes('Your breakfast foods first'))
check('morning: combination offered', s.includes('Eggs + Toast'), s.join())
check('morning: usual breakfast meal offered', s.includes('Morning plate') && !s.includes('Dinner plate'), s.join())
await audit('habits morning')
check('nothing here cost an AI call', (await ev(`window.__calls.length`)) === 0)
await setNow('18:30')
c = await cards(); s = await shortcuts()
check('evening: dinner food first', c[0] === 'Pasta', c.join())
check('evening: meal changes, breakfast combo gone', s.includes('Dinner plate') && !s.includes('Eggs + Toast') && !s.includes('Morning plate'), s.join())
await setNow('12:30')
c = await cards(); check('one-off lunch is not a habit yet', !(await text()).includes('Your lunch foods first'), c.join())
await setNow('08:00')
check('seeing suggestions changes no data', same(start, await dump()))

// ---- Shortcuts
let before = await dump()
await click('Log shortcut Eggs + Toast'); await wait(300)
let te = await todayEntries()
check('combo logs both at usual amounts', te.length === 2 && te.some((e) => e.name === 'Eggs' && e.grams === 100) && te.some((e) => e.name === 'Toast' && e.grams === 60), JSON.stringify(te))
await shot('habit-combo-logged'); await click('Undo'); await wait(300)
check('combo Undo is exact', same(before, await dump()))
await click('Log shortcut Morning plate'); await wait(300); check('meal shortcut logs', (await todayEntries()).length === 1)
await click('Undo'); await wait(300); check('meal shortcut Undo is exact', same(before, await dump()))

// ---- Learning amounts
const tapEntry = async (name) => { await ev(`[...document.querySelectorAll('main li button')].filter(b=>b.innerText.includes(${JSON.stringify(name)})).pop().click()`); await wait(300) }
const correct = async (name, g) => { await tapEntry(name); await setInput(`document.querySelector('.fixed input[type=number]')`, String(g)); await wait(80); await click('Save'); await wait(300) }
await click('Log Eggs'); await wait(250); await correct('Eggs', 150)
await click('Log Eggs'); await wait(250); await correct('Eggs', 150)
let f1 = await foodRow(1)
check('two corrections do not change it yet', f1.usualGrams === undefined && f1.pendingCount === 2, JSON.stringify(f1))
await click('Log Eggs'); await wait(250)
check('one-tap logs still use the old amount', (await todayEntries()).at(-1).grams === 100)
check('one-tap logs do not reset learning', (await foodRow(1)).pendingCount === 2)
await correct('Eggs', 152)
f1 = await foodRow(1); check('third correction learns it (close amounts count)', f1.usualGrams === 152 && f1.pendingCount === undefined, JSON.stringify(f1))
await click('Log Eggs'); await wait(250)
check('next tap uses the learned amount', (await todayEntries()).at(-1).grams === 152 && (await text()).includes('152 g'))
const keepU = await dump(); await click('Undo'); await wait(250); check('Undo keeps what was learned', (await foodRow(1)).usualGrams === 152)
// Different one-offs must not teach anything
await click('My Foods'); await click('Foods')
const logAt = async (rowName, g) => { await ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes(${JSON.stringify(rowName)})).click()`); await wait(300); await setInput(`document.querySelector('.fixed input[type=number]')`, String(g)); await wait(80); await click('Log'); await wait(350) }
for (const g of [80, 300, 80]) await logAt('Pasta', g)
let f4 = await foodRow(4); check('mixed one-offs teach nothing', f4.usualGrams === undefined && f4.pendingGrams === 80 && f4.pendingCount === 1, JSON.stringify(f4))
for (const g of [80, 80]) await logAt('Pasta', g)
f4 = await foodRow(4); check('repeated choice in the log panel learns too', f4.usualGrams === 80, JSON.stringify(f4))
await click('All').catch(() => {}); await click('Create food'); await fill('Name', 'Fresh food'); await fill('Calories / serving', '100'); await click('Save'); await wait(300)
await click('Foods'); await logAt('Fresh food', 80)
check('a new food remembers its first amount', (await dump()).foods.find((f) => f.name === 'Fresh food').usualGrams === 80)
await click('Today'); await wait(300)

// ---- Controls
await click('Manage your usuals'); await audit('habits manage')
await click('Pin Toast'); await wait(200); check('pin from Manage', (await foodRow(2)).favorite === true)
const portion = `document.querySelector('input[aria-label="Usual amount of Toast in grams"]')`
await ev(`${portion}.focus()`); await setInput(portion, '90'); await ev(`${portion}.blur()`); await wait(300)
check('saved portion edited', (await foodRow(2)).usualGrams === 90, JSON.stringify(await foodRow(2)))
await ev(`${portion}.focus()`); await setInput(portion, '0'); await ev(`${portion}.blur()`); await wait(250)
check('zero portion refused', (await foodRow(2)).usualGrams === 90 && (await ev(`${portion}.value`)) === '90')
await click('Remove Rice'); await wait(250); check('removed goes to Removed list', (await text()).toLowerCase().includes('removed') && (await buttons()).includes('Bring back Rice'))
await audit('habits manage removed'); await click('Close')
c = await cards(); check('pinned leads, portion used, removed gone', c[0] === 'Toast' && !c.includes('Rice'), c.join())
const eCount = (await dump()).entries.length
await click('See all →').catch(() => {}); c = await cards(); check('removed food stays hidden in See all', !c.includes('Rice'), c.join())
check('removing changes neither food nor entries', !!(await foodRow(5)) && (await dump()).entries.length === eCount)
await click('Log Toast'); await wait(250); check('tap uses edited portion', (await todayEntries()).at(-1).grams === 90); await click('Undo'); await wait(250)
await click('Remove suggestion Eggs + Toast'); await wait(250)
check('combo removed', !(await shortcuts()).includes('Eggs + Toast'))
await shot('habit-removed'); await click('Undo'); await wait(300); check('remove has Undo', (await shortcuts()).includes('Eggs + Toast'))
await click('Remove suggestion Eggs + Toast'); await wait(250); await send('Page.reload'); await wait(1000)
check('removal survives reload', !(await shortcuts()).includes('Eggs + Toast'))
await click('Manage your usuals'); await click('Bring back Eggs + Toast'); await wait(250); await click('Bring back Rice'); await wait(250); await click('Close')
check('bring back works', (await shortcuts()).includes('Eggs + Toast') && (await cards()).length > 0)
await click('Log food'); await click('Your usuals', false); check('Log screen list follows suggestions', (await buttons()).includes('Log Toast')); await click('Close'); await click('Back')

// ---- Switch off
await click('Settings'); await audit('settings learning on')
check('switch starts on', (await ev(`document.querySelector('[role=switch][aria-label="Learn my habits"]').getAttribute('aria-checked')`)) === 'true')
await click('Learn my habits'); await wait(200); await audit('settings learning off')
check('switch saved off', (await dump()).settings[0].learning === false)
check('other settings kept', (await dump()).settings[0].calories === 2000)
await click('Today'); await wait(300)
s = await shortcuts(); check('off: no suggestions', !s.length && !(await text()).includes('foods first'), s.join())
check('off: pins still lead', (await cards())[0] === 'Toast')
await click('Log Eggs'); await wait(250); check('off: saved amount still used', (await todayEntries()).at(-1).grams === 152)
const offBefore = await foodRow(1)
for (let i = 0; i < 3; i++) await correct('Eggs', 400)
f1 = await foodRow(1); check('off: nothing learned', f1.usualGrams === 152 && f1.pendingGrams === offBefore.pendingGrams, JSON.stringify(f1))
await click('Settings'); await click('Learn my habits'); await wait(200); await click('Today'); await wait(300)
check('on again: suggestions return', (await shortcuts()).length > 0)

// ---- Nothing lost
const end = await dump()
check('every seeded entry intact', start.entries.every((e) => end.entries.some((x) => same(x, e))))
check('meals intact', same(start.meals, end.meals))
check('storage version unchanged', end.version === 20)
// Estimating a food's vitamins, once, is the one thing that may ask.
check('no AI calls in the whole run', (await ev(`window.__calls.filter(u=>u.includes('/ai/')&&!u.endsWith('/ai/estimate-micros')).length`)) === 0)
await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 740, deviceScaleFactor: 1, mobile: true }); await wait(250)
await audit('habits at 320')
check('no sideways scroll at 320', (await ev(`document.querySelector('main').scrollWidth`)) <= 320)

console.log(`\nRESULT ${pass} passed, ${fail} failed, ${audited.length} states scanned`)
console.log('problems:', JSON.stringify(problems, null, 1))
ws.close(); chrome.kill(); process.exit(fail ? 1 : 0)

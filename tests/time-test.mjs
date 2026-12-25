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
const PHOTO = process.env.REPO + '/public/icon-512.png'
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('DOM.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const RD=Date;const saved=sessionStorage.getItem('fakeNow');let off=saved?Number(saved):0;
  window.__setNow=(s)=>{off=new RD(s).getTime()-RD.now();sessionStorage.setItem('fakeNow',String(off))};
  class D extends RD{constructor(...a){if(a.length)super(...a);else super(RD.now()+off)}static now(){return RD.now()+off}}
  window.Date=D;
  const J=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{'Content-Type':'application/json'}});
  const real=window.fetch.bind(window);
  window.fetch=async(u,o)=>{u=String(u);if(/localhost:4179/.test(u)||u.startsWith('/'))return real(u,o);const p=new URL(u).pathname;
    if(p==='/ai/parse-food')return J({items:[{name:'Typed stew',grams:200,calories:300,protein:20,carbs:20,fat:10}]});
    if(p==='/ai/estimate-meal')return J({items:[{name:'Photo plate',grams:300,calories:500,protein:30,carbs:40,fat:20}]});
    if(p==='/recipe/import')return J({recipe:{name:'Pasted pie',servings:2,sourceUrl:'',via:'text',ingredients:[{text:'200 g x',name:'Zzz',grams:200,calories:400,protein:10,carbs:40,fat:20}]}});
    return J({foods:[],products:[],items:[]})};
  class FakeRec{start(){setTimeout(()=>{this.onresult?.({results:[[{transcript:'spoken soup'}]]});this.onend?.()},100)}stop(){}}
  window.webkitSpeechRecognition=FakeRec;window.SpeechRecognition=undefined;
` })
await send('Page.addScriptToEvaluateOnNewDocument', { source: COMPAT + "" })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1100)
const TODAY = '2026-11-04', YDAY = '2026-11-03'
const setNow = async (hhmm) => { await ev(`window.__setNow('${TODAY}T${hhmm}:00')`); await send('Page.reload'); await wait(900) }
await setNow('12:15')
const local = (date, hhmm) => ev(`new Date('${date}T${hhmm}:00').getTime()`)
const food = (id, name, extra = {}) => ({ id, name, per100g: { calories: 100, protein: 5, carbs: 5, fat: 5 }, defaultServingGrams: 100, source: 'user', lastUsedAt: Date.parse(TODAY) - 864e5, useCount: 3, ...extra })
const seed = {
  settings: [{ id: 'main', calories: 2000, protein: 120, carbs: 200, fat: 60, workerUrl: 'http://localhost:8787', appSecret: 't' }],
  foods: [food(1, 'Eggs'), food(2, 'Toast'), food(3, 'Barcoded bar', { barcode: '111222333' }), food(4, 'Chili', { source: 'recipe', defaultServingGrams: 300 })],
  entries: [
    { id: 1, date: TODAY, meal: 'breakfast', foodId: 1, name: 'Old eggs', grams: 100, calories: 100, protein: 5, carbs: 5, fat: 5, createdAt: await local(TODAY, '08:15') },
    { id: 2, date: TODAY, meal: 'breakfast', foodId: 2, name: 'Old toast', grams: 100, calories: 100, protein: 5, carbs: 5, fat: 5, createdAt: await local(TODAY, '07:05') },
    { id: 3, date: YDAY, meal: 'dinner', foodId: 2, name: 'Yesterday toast', grams: 100, calories: 100, protein: 5, carbs: 5, fat: 5, createdAt: await local(YDAY, '18:40') },
    { id: 4, date: TODAY, meal: 'lunch', foodId: 1, name: 'Late lunch left at breakfast time', grams: 100, calories: 100, protein: 5, carbs: 5, fat: 5, createdAt: await local(TODAY, '08:30') },
  ],
  meals: [{ id: 1, name: 'Breakfast bowl', meal: 'breakfast', items: [{ foodId: 1, name: 'Eggs', grams: 100, calories: 100, protein: 5, carbs: 5, fat: 5 }], createdAt: 1 }],
  recipes: [],
}
await ev(`new Promise((res,rej)=>{const s=${JSON.stringify(seed)};const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names,'readwrite');names.forEach(n=>{const st=t.objectStore(n);st.clear();(s[n]||[]).forEach(r=>st.put(r))});t.oncomplete=()=>{d.close();res(true)};t.onerror=()=>rej(t.error)}})`)
await send('Page.reload'); await wait(1000)
const start = await dump()
const entries = async () => (await dump()).entries
const newest = async () => (await entries()).at(-1)
const box = `document.querySelector('input[placeholder="What did you eat?"]')`
const area = `document.querySelector('textarea[aria-label="What did you eat?"]')`
const setBox = async (v) => { await setInput(box, v); await wait(120) }
const setDateTime = async (type, v) => { await setInput(`[...document.querySelectorAll('.fixed input[type=${type}]')].pop()`, v); await wait(120) }
const pressed = () => ev(`[...document.querySelectorAll('.fixed button[aria-pressed=true]')].map(b=>b.innerText.toLowerCase()).pop()`)
const tapRow = async (name) => { await ev(`[...document.querySelectorAll('main li button')].filter(b=>b.innerText.includes(${JSON.stringify(name)})).pop().click()`); await wait(280) }
const attach = async (sel) => { const { result: { root } } = await send('DOM.getDocument', { depth: 0 }); const { result: { nodeId } } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: sel }); await send('DOM.setFileInputFiles', { nodeId, files: [PHOTO] }); await wait(500) }

// ---- Old entries, untouched
let t = await text()
check('old entries show a time from what is saved', t.includes('8:15 AM') && t.includes('7:05 AM') , t.slice(300, 900))
check('rows in time order inside a meal', t.indexOf('Old toast') < t.indexOf('Old eggs'))
check('old meal kept even if the time disagrees', (await entries()).find((e) => e.id === 4).meal === 'lunch')
{ const n = await dump(); const diff = Object.keys(n).filter((k) => JSON.stringify(n[k]) !== JSON.stringify(start[k])); check('viewing changes no saved data', !diff.length, diff.map((k) => k + ': ' + JSON.stringify(start[k]).slice(0, 200) + ' => ' + JSON.stringify(n[k]).slice(0, 200))) }
await ev(`[...document.querySelectorAll('main li button')].pop().scrollIntoView({block:'center'})`); await audit('list with times')

// ---- The cutoffs
const matrix = [['04:59', 'snack'], ['05:00', 'breakfast'], ['09:59', 'breakfast'], ['10:00', 'snack'], ['11:00', 'lunch'], ['14:59', 'lunch'], ['15:00', 'snack'], ['17:00', 'dinner'], ['20:59', 'dinner'], ['21:00', 'snack'], ['23:30', 'snack'], ['03:00', 'snack']]
for (const [hhmm, meal] of matrix) {
  await setNow(hhmm); await click('Log Eggs'); await wait(220)
  const e = await newest(); check(`${hhmm} is ${meal}`, e.meal === meal, e.meal); await click('Undo'); await wait(180)
}
await setNow('12:15')

// ---- Every way of logging at lunchtime
const isLunch = async (name, n = 1) => { const all = await entries(); const list = all.filter((e) => (typeof e.id === 'string' || e.id > 4) && e.name.includes(name)); check(`${name} gets the meal from the time`, list.length >= n && list.every((e) => e.meal === 'lunch' && e.date === TODAY), JSON.stringify(list.map((e) => [e.name, e.meal]))) }
await setBox('typed stew'); await click('Review food →'); await wait(350); await click('✓ Log all foods'); await wait(450); await isLunch('Typed stew')
await click('Speak'); await wait(300); check('voice fills box', (await ev(`${box}.value`)) === 'spoken soup'); await click('Review food →'); await wait(350); await click('✓ Log all foods'); await wait(450); await isLunch('Typed stew', 2)
await click('Barcode'); await wait(350); await byAria('Barcode digits', '111222333'); await click('Look up'); await wait(450); check('barcode panel defaults to the time', (await pressed()) === 'lunch', await pressed()); await click('Log'); await wait(350); await isLunch('Barcoded bar')
await attach('input[capture]'); await wait(600); await click('✓ Log all foods'); await wait(450); await isLunch('Photo plate')
await click('Log Eggs'); await wait(250); await isLunch('Eggs');
await click('Breakfast bowl', false); await wait(300); check('saved meal follows the time, not its name', (await newest()).meal === 'lunch', (await newest()).meal)
await setBox('1 serving of chili'); await click('Review food →'); await wait(400); await isLunch('Chili')
await click('More', false); await click('Recipe URL or text', false); await click('Paste text'); await ev(`(()=>{const i=document.querySelector('textarea[aria-label="Recipe text"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(i,'pie 2 cups');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(100); await click('Import'); await wait(450); await click('Save & log 1 serving', false); await wait(450); await isLunch('Pasted pie')
await click('More', false); await click('Quick add', false); await fill('Name', 'Quick thing'); await fill('Calories', '100'); await fill('Protein', '5'); await click('Log it'); await wait(350); await isLunch('Quick thing')
await click('My Foods'); await click('Repeats'); await click('Log Toast'); await wait(300); await isLunch('Toast'); await click('Today'); await wait(250)

// ---- Edit time and meal
await tapRow('Old eggs'); await audit('edit entry when')
check('edit shows saved time and meal', (await ev(`document.querySelector('.fixed input[type=time]').value`)) === '08:15' && (await pressed()) === 'breakfast')
await setDateTime('time', '18:30'); check('meal follows the time', (await pressed()) === 'dinner', await pressed())
await setDateTime('time', '08:00'); check('and follows back', (await pressed()) === 'breakfast')
await click('Snack'); await setDateTime('time', '18:30'); check('my own pick stays when the time changes', (await pressed()) === 'snack', await pressed())
await click('Save'); await wait(300)
let e1 = (await entries()).find((e) => e.id === 1)
check('edit saved', e1.time === '18:30' && e1.meal === 'snack' && e1.createdAt === start.entries[0].createdAt && e1.calories === 100, JSON.stringify(e1))
t = await text(); check('row shows new time', t.includes('6:30 PM'))
await tapRow('Old toast'); await click('Save'); await wait(250)
check('saving with no changes changes nothing', same((await entries()).find((e) => e.id === 2), start.entries[1]), JSON.stringify((await entries()).find((e) => e.id === 2)))
await tapRow('Old toast'); await setDateTime('date', YDAY); await click('Save'); await wait(300)
check('entry can move day', (await entries()).find((e) => e.id === 2).date === YDAY && (await text()).includes('Moved to'))
await audit('moved toast')

// ---- Logging for an earlier time
await click('My Foods'); await click('Foods'); await ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Toast')).click()`); await wait(280)
check('log panel defaults to now', (await ev(`document.querySelector('.fixed input[type=time]').value`)) === '12:15' && (await pressed()) === 'lunch')
await setDateTime('time', '08:00'); check('"I had this at 8" moves to breakfast', (await pressed()) === 'breakfast'); await audit('log panel when'); await click('Log'); await wait(350)
let e = await newest(); check('earlier time saved', e.time === '08:00' && e.meal === 'breakfast' && e.date === TODAY, JSON.stringify(e))
await click('Today'); await wait(250)
await setBox('typed stew'); await click('Review food →'); await wait(350); await audit('review when')
await setDateTime('time', '19:00'); check('review meal follows time', (await pressed()) === 'dinner'); await click('✓ Log all foods'); await wait(450)
e = await newest(); check('review saves the time', e.time === '19:00' && e.meal === 'dinner', JSON.stringify(e))

// ---- Past day
await click('Previous day'); await wait(280); await click('Log Eggs'); await wait(280)
e = await newest(); check('past day: day I am viewing, meal for now', e.date === YDAY && e.meal === 'lunch', JSON.stringify(e)); await click('Undo'); await wait(200)
await setBox('rice'); await wait(80); await setBox('');
await click('Barcode'); await wait(300); await byAria('Barcode digits', '111222333'); await click('Look up'); await wait(450)
check('past day panel shows that day, meal for now', (await ev(`document.querySelector('.fixed input[type=date]').value`)) === YDAY && (await pressed()) === 'lunch')
await setDateTime('date', TODAY); await click('Log'); await wait(350); e = await newest(); check('day can be changed; view follows', e.date === TODAY && (await text()).includes('Your day.'), JSON.stringify(e))
await click('Previous day'); await wait(250); await setBox('typed stew'); await click('Review food →'); await wait(350)
check('review shows the viewed day', (await ev(`document.querySelector('.fixed input[type=date]').value`)) === YDAY); await click('✓ Log all foods'); await wait(450)
e = await newest(); check('review logs to viewed day', e.date === YDAY && e.meal === 'lunch', JSON.stringify(e))
await ev(`[...document.querySelectorAll('header button')].find(b=>b.innerText==='Today').click()`); await wait(250)

// ---- Copy yesterday keeps times
await click('Next day'); await wait(250); const n0 = (await entries()).filter((x) => x.date === '2026-11-05').length; await ev(`[...document.querySelectorAll('header button')].find(b=>b.innerText==='Today').click()`); await wait(200)
await click('Copy yesterday'); await wait(350)
const copied = (await entries()).filter((x) => x.date === TODAY && x.name === 'Yesterday toast')
check('copy keeps the original time and meal', copied.length === 1 && copied[0].time === '18:40' && copied[0].meal === 'dinner', JSON.stringify(copied))

// ---- Settings
await click('Settings'); await ev(`document.querySelector('input[type=time]').scrollIntoView({block:'center'})`); await audit('settings meal times')
check('time boxes wide enough for AM/PM', await ev(`[...document.querySelectorAll('input[type=time]')].every(i=>i.getBoundingClientRect().width>=140)`))
check('defaults shown', (await value('Breakfast starts')) === '05:00' && (await value('Lunch starts')) === '11:00' && (await value('Dinner starts')) === '17:00')
const mealInput = (m) => `[...document.querySelectorAll('input[type=time]')][${['breakfast', 'lunch', 'dinner'].indexOf(m) * 2}]`
await setInput(mealInput('lunch'), '13:00'); await wait(250)
check('my times saved', (await dump()).settings[0].mealStarts?.lunch === '13:00', JSON.stringify((await dump()).settings[0]))
check('other settings kept', (await dump()).settings[0].appSecret === 't' && (await dump()).settings[0].calories === 2000)
await send('Page.reload'); await wait(900)
await click('Log Eggs'); await wait(250); check('my times used after reload (12:15 is now a snack)', (await newest()).meal === 'snack', (await newest()).meal); await click('Undo'); await wait(200)
await click('Settings'); await setInput(mealInput('lunch'), '04:00'); await wait(200); check('out of order warned', (await text()).includes('overlap')); await audit('settings out of order')
await click('Use defaults'); await wait(250); check('defaults restored', (await ev(`${mealInput('lunch')}.value`)) === '11:00' && !(await dump()).settings[0].mealStarts)
await click('Today'); await click('Log Eggs'); await wait(250); check('default back in use', (await newest()).meal === 'lunch'); await click('Undo'); await wait(200)

// ---- Nothing lost
const end = await dump()
check('untouched entries identical', start.entries.filter((x) => ![1, 2].includes(x.id)).every((x) => end.entries.some((y) => same(x, y))))
check('edited entries kept their food data', [1, 2].every((id) => { const a = start.entries.find((x) => x.id === id), b = end.entries.find((x) => x.id === id); return a.name === b.name && a.calories === b.calories && a.createdAt === b.createdAt }))
check('storage version unchanged', end.version === 20)
for (const w of [320, 360]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 740, deviceScaleFactor: 1, mobile: true }); await wait(220)
  await click('Today'); check(`Today fits ${w}`, (await ev(`document.querySelector('main').scrollWidth`)) <= w)
  await tapRow('Old eggs'); check(`edit panel fits ${w}`, (await ev(`document.querySelector('.fixed .overflow-y-auto')?.scrollWidth ?? 0`)) <= w && (await ev(`[...document.querySelectorAll('.fixed input[type=time]')].pop().getBoundingClientRect().right`)) <= w)
  if (w === 320) await audit('edit panel at 320'); await click('Close')
  await click('Settings'); check(`Settings fits ${w}`, (await ev(`document.querySelector('main').scrollWidth`)) <= w); if (w === 320) await audit('settings at 320')
}
console.log(`\nRESULT ${pass} passed, ${fail} failed, ${audited.length} states scanned`)
console.log('problems:', JSON.stringify(problems, null, 1))
ws.close(); chrome.kill(); process.exit(fail ? 1 : 0)

import { COMPAT } from './compat.mjs'
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'

const S = process.env.TEST_OUT
const OUT = S + '/shots3'
mkdirSync(OUT, { recursive: true })
const PORT = 9355
const chrome = spawn(process.env.CHROME_BIN, [...(process.env.CI ? ['--no-sandbox'] : []), '--headless=new', '--incognito', '--disable-gpu', '--no-first-run', '--user-data-dir=' + S + '/chrome-l' + Date.now(), '--remote-debugging-port=' + PORT, 'about:blank'], { stdio: 'ignore' })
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
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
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

// Appended after head-inc.mjs: foods appear one by one, repeats are instant, failures midway are safe.
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const J=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{'Content-Type':'application/json'}});
  const nap=(ms)=>new Promise(r=>setTimeout(r,ms));window.__ai=0;window.__usda=0;window.__mode='ok';
  const F=[{name:'Eggs',grams:100,calories:150,protein:12,carbs:1,fat:10},{name:'Toast',grams:50,calories:130,protein:4,carbs:25,fat:1},{name:'Coffee',grams:200,calories:2,protein:0,carbs:0,fat:0}];
  const real=window.fetch.bind(window);
  window.fetch=async(u,o)=>{u=String(u);if(/localhost:4179/.test(u)||u.startsWith('/'))return real(u,o);const p=new URL(u).pathname;
    if(p==='/ai/parse-food-stream'){window.__ai++;
      if(window.__mode==='old')return J({error:'Not found'},404);
      if(window.__mode==='pass')return J({error:'x'},401);
      const m=window.__mode;const enc=new TextEncoder();const L=(v)=>enc.encode(JSON.stringify(v)+String.fromCharCode(10));
      return new Response(new ReadableStream({async start(c){for(const [i,item] of F.entries()){await nap(350);if(m==='cut'&&i===2){c.enqueue(L({error:'gone',code:'ai_busy'}));c.close();return}if(m==='drop'&&i===2){c.close();return}if(m==='none'){break}c.enqueue(L({item}))}c.enqueue(L({done:true}));c.close()}}),{status:200,headers:{'Content-Type':'application/x-ndjson'}})}
    if(p==='/ai/parse-food'){return J({items:F})}
    if(p==='/usda/search'){window.__usda++;return J({foods:window.__foods||[]})}
    return J({foods:[],products:[],items:[]})};
` })
await send('Page.addScriptToEvaluateOnNewDocument', { source: COMPAT + ";(()=>{const D=Date;const n=new D();n.setHours(12,30,0,0);const off=n.getTime()-D.now();class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.Date=F})();" })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1200)
await ev(`new Promise(res=>{const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const t=d.transaction('settings','readwrite');t.objectStore('settings').put({id:'main',calories:2000,protein:100,carbs:200,fat:60,workerUrl:'http://localhost:8787',appSecret:'t'});t.oncomplete=()=>{d.close();res()}}})`)
await send('Page.reload'); await wait(900)
const box = `document.querySelector('input[placeholder="What did you eat?"]')`
const rows = () => ev(`[...document.querySelectorAll('.fixed li button')].length`)
const logBtn = `[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Log all'))`
const go = async (t) => { await setInput(box, t); await wait(120); await click('Review food →'); }
await go('eggs toast coffee')
await wait(90)
check('first food shows while the rest are on their way', (await rows()) === 1, await rows())
check('says more are coming', (await text()).includes('Finding the rest'))
check('cannot log a half-finished list', await ev(`${logBtn}?.disabled === true`))
await audit('review while streaming')
await wait(1100)
check('all foods arrive', (await rows()) === 3, await rows())
check('and logging opens up', await ev(`${logBtn}?.disabled === false`))
check('the note goes away', !(await text()).includes('Finding the rest'))
await click('Back'); await wait(300)
const ai0 = await ev('window.__ai')
await go('Eggs   Toast  coffee'); await wait(200)
check('same words again: instant, even with different spacing', (await rows()) === 3, await rows())
check('and no AI call', (await ev('window.__ai')) === ai0)
await click('✓ Log all foods'); await wait(500)
check('a repeated meal logs normally', (await dump()).entries.length === 3)
await ev(`window.__mode='cut'`); await go('cut short one'); await wait(1400)
check('AI failing midway keeps the foods so far', (await rows()) === 2, await rows())
check('and says so', (await text()).includes('The AI stopped early'))
check('and I can still log them', await ev(`${logBtn}?.disabled === false`))
await audit('review cut short')
await click('Back'); await wait(250)
await ev(`window.__mode='drop'`); await go('connection lost'); await wait(1400)
check('connection dropping midway is handled the same', (await rows()) === 2 && (await text()).includes('stopped early'))
await click('Back'); await wait(250)
await ev(`window.__mode='none'`); await go('nothing here'); await wait(800)
check('no foods at all explains itself', (await text()).includes('No food found'))
await click('Close'); await wait(200)
await ev(`window.__mode='pass'`); await go('bad password'); await wait(500)
check('a refused password still explains itself', (await text()).includes('Wrong app password'))
await click('Close'); await wait(200)
await ev(`window.__mode='old'`); await go('old worker text'); await wait(500)
check('a Worker from before this still works', (await rows()) === 3, await rows())
await click('Back'); await wait(250)
const failedOnes = await ev(`JSON.parse(localStorage.getItem('cache:typed-meals')||'{}')`)
check('failed or partial answers are never remembered', !('cut short one' in failedOnes) && !('connection lost' in failedOnes), Object.keys(failedOnes).join())
// food lookups
await ev(`window.__mode='ok';window.__foods=[{fdcId:1,name:'Bananas, raw',per100g:{calories:89,protein:1,carbs:23,fat:0}}]`)
await go('eggs toast coffee'); await wait(300)
await click('Add another food'); await wait(250)
await fill('Name', 'banana'); await wait(800)
check('the Name box finds it', (await text()).includes('Bananas, raw'))
const n1 = await ev('window.__usda')
await click('Close'); await wait(200); await click('Add another food'); await wait(250)
await fill('Name', 'Banana'); await wait(800)
check('a repeated lookup is answered without asking the database', (await text()).includes('Bananas, raw') && (await ev('window.__usda')) === n1, `${n1} ${await ev('window.__usda')}`)
await click('Close'); await wait(200); await click('Back'); await wait(250)
const keep = await dump()
await ev(`localStorage.clear()`); await send('Page.reload'); await wait(900)
check('clearing the shortcut memory touches no saved data', same(keep.entries, (await dump()).entries) && same(keep.foods, (await dump()).foods))
console.log(`\nRESULT ${pass} passed, ${fail} failed`)
console.log('problems:', JSON.stringify(problems.filter((p) => !/401|404|Failed to load/.test(p))))
ws.close(); chrome.kill(); process.exit(fail ? 1 : 0)

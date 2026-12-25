import { OPEN_MEALS, PALETTE, makeWays } from './ways.mjs'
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
  await ways.ready(expr)
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500))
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
  const ALLOWED = ${JSON.stringify(PALETTE)};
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
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('DOM.enable')
await send('Page.addScriptToEvaluateOnNewDocument', { source: OPEN_MEALS })
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const J=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{'Content-Type':'application/json'}});
  window.__t={calls:[],delay:50,
    front:()=>J({front:{name:'Oat Crunch',brand:'Acme'}}),
    label:()=>J({label:{name:'Scanned product',servingGrams:40,calories:160,protein:4,carbs:28,fat:3,fiber:2}}),
    recipe:()=>J({recipe:{name:'Stew',servings:2,sourceUrl:'',via:'text',ingredients:[{text:'200 g oatmeal',name:'Oatmeal',grams:200,calories:760,protein:26,carbs:134,fat:14},{text:'100 g mystery',name:'Mystery',grams:100,calories:100,protein:1,carbs:1,fat:1}]}}),
    speech:{said:'two eggs',error:null,hold:false,lastRec:null}};
  const real=window.fetch.bind(window);
  window.fetch=async(u,o)=>{u=String(u);if(/localhost:4179/.test(u)||u.startsWith('/'))return real(u,o);const p=new URL(u).pathname;window.__t.calls.push(p);await new Promise(r=>setTimeout(r,window.__t.delay));
    if(p==='/ai/read-front')return window.__t.front();if(p==='/ai/read-label')return window.__t.label();if(p==='/recipe/import')return window.__t.recipe(JSON.parse(o.body));
    if(p==='/ai/parse-food')return J({items:[{name:'Mystery stew',grams:200,calories:300,protein:20,carbs:20,fat:10}]});
    if(p==='/ai/estimate-meal')return J({items:[{name:'Plate of food',grams:300,calories:500,protein:30,carbs:40,fat:20}]});
    return J({foods:[],products:[],items:[]})};
  class FakeRec{start(){window.__t.speech.lastRec=this;if(window.__t.speech.hold)return;setTimeout(()=>this.finish(),150)}
    finish(){const s=window.__t.speech;if(s.error)this.onerror?.({error:s.error});else if(s.said)this.onresult?.({results:[[{transcript:s.said}]]});this.onend?.()}
    stop(){setTimeout(()=>this.finish(),900)}}
  window.webkitSpeechRecognition=FakeRec;window.SpeechRecognition=undefined;
` })
await send('Page.addScriptToEvaluateOnNewDocument', { source: COMPAT + ";(()=>{const D=Date;const n=new D();n.setHours(12,30,0,0);const off=n.getTime()-D.now();class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.Date=F})();" })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1300)
const now = Date.now()
const seed = {
  settings: [{ id: 'main', calories: 1800, protein: 120, carbs: 200, fat: 60, workerUrl: 'http://localhost:8787', appSecret: 't' }],
  foods: [
    { id: 1, name: 'Oatmeal', per100g: { calories: 380, protein: 13, carbs: 67, fat: 7 }, defaultServingGrams: 40, usualGrams: 60, source: 'user', lastUsedAt: now - 36e5, useCount: 9 },
    { id: 2, name: 'Barcoded bar', barcode: '111222333', per100g: { calories: 400, protein: 10, carbs: 50, fat: 15 }, defaultServingGrams: 50, source: 'user' },
    { id: 3, name: 'Stew', per100g: { calories: 100, protein: 5, carbs: 5, fat: 5 }, defaultServingGrams: 300, source: 'recipe', lastUsedAt: now - 864e5, useCount: 1 },
  ],
  entries: [], meals: [], recipes: [{ id: 1, name: 'Stew', servings: 2, ingredients: [{ text: 'x', name: 'x', grams: 1 }], perServing: { calories: 300, protein: 15, carbs: 15, fat: 15 }, servingGrams: 300, foodId: 3 }],
}
await ev(`new Promise((res,rej)=>{const s=${JSON.stringify(seed)};const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names,'readwrite');names.forEach(n=>{const st=t.objectStore(n);st.clear();(s[n]||[]).forEach(r=>st.put(r))});t.oncomplete=()=>{d.close();res(true)};t.onerror=()=>rej(t.error)}})`)
await send('Page.reload'); await wait(1200)

const attach = async (sel) => {
  const { result: { root } } = await send('DOM.getDocument', { depth: 0 })
  const { result: { nodeId } } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: sel })
  await send('DOM.setFileInputFiles', { nodeId, files: [PHOTO] }); await wait(350)
}
const labelInput = 'input[aria-label="Photo"]'
const calls = (p) => ev(`window.__t.calls.filter(c=>c===${JSON.stringify(p)}).length`)
const area = `document.querySelector('input[aria-label="What did you eat?"]')`
const setArea = async (v) => { await ev(`(()=>{const i=${area};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(120) }
const active = () => ev(`document.querySelector('[aria-current=page]')?.getAttribute('aria-label')||document.querySelector('[aria-current=page]')?.innerText.trim()`)

// ---- 1. Screen
await click('Ways to log')
let t = await text()
check('Log food opens with its box', t.includes('Log food') && (await ev(`!!${area}`)), t.slice(0, 80))
check('all parts there', ['Speak', 'Photo', 'Barcode', 'Check it', 'More ways', 'Scan a label', 'Recipe from a link', 'Find a food', 'Type just the numbers', 'Your usuals', 'Chat'].every((x) => t.includes(x)), t)
check('every way to log shows without scrolling', await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.innerText.startsWith('Type just the numbers'));return b.getBoundingClientRect().bottom<=document.querySelector('nav').getBoundingClientRect().top})()`))
await audit('log screen')
await click('Back'); check('Back returns to Today', (await active()) === 'Today')
await click('Ways to log')

// ---- Typing, review, length limit
check('text box capped for the AI', (await ev(`${area}.maxLength`)) === 600)
await setArea('x'.repeat(540)); check('warns near the limit', (await text()).includes('60 characters left'))
await setArea('stew for dinner'); await click('Check it'); await wait(350)
check('opens the review check', (await text()).includes('Does this look right?'))
await click('Back'); check('Back keeps the text on Log', (await ev(`${area}?.value`)) === 'stew for dinner')
await click('Check it'); await wait(350); await click('✓ Log all foods'); await wait(500)
t = await text(); check('logs then shows Today', (await active()) === 'Today' && t.includes('Mystery stew') && t.includes('Logged 1 food'), t.slice(0, 150))

// ---- Photo, Scan, Usuals, Search
await click('Ways to log'); await attach('input[capture]:not([aria-label])'); await wait(500)
check('a meal photo opens the check first, with the photo, and saves nothing yet', (await text()).includes('Does this look right?') && (await text()).includes('every food is an estimate') && (await ev(`!!document.querySelector('img[alt="Your meal photo"]')`)) && !(await dump()).entries.some((e) => e.name === 'Plate of food'))
await click('✓ Log all foods'); await wait(500)
check('meal photo goes to Today', (await active()) === 'Today' && (await text()).includes('Plate of food'), (await text()).slice(0, 200))
await click('Ways to log'); await click('Scan'); await wait(400); check('Scan opens scanner', (await buttons()).includes('Close scanner')); await click('Close scanner')
await click('Ways to log'); await click('Scan a barcode'); await wait(400); check('the scanner from the small button in the box covers the tabs', await ev(`(()=>{const r=document.querySelector('nav').getBoundingClientRect();return !document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('nav')})()`)); await click('Close scanner')
await audit('usuals'); const n0 = (await dump()).entries.length
await click('Log Oatmeal'); await wait(350); t = await text()
check('usual logs, shows Today with Undo', (await dump()).entries.length === n0 + 1 && (await active()) === 'Today' && (await buttons()).includes('Undo'))
await click('Undo'); await wait(300); check('Undo works from there', (await dump()).entries.length === n0)
await click('Ways to log'); await click('Food search', false); check('Find a food opens the search', await ev(`!!document.querySelector('input[aria-label="Search for a food"]')`)); await click('Today')
await click('Previous day'); await click('Log food'); check('warns when logging to another day', (await text()).includes('This will be logged to')); check('and the chat, which only logs to today, is not offered', !/(^| \| )Chat/.test(await buttons())); await click('Back'); await ev(`[...document.querySelectorAll('header button')].find(b=>b.innerText==='Today').click()`); await wait(200)

// ---- 2. Two-photo label
await click('Ways to log'); await click('Nutrition label', false); await audit('label empty')
check('both steps shown', (await text()).includes('Product front') && (await text()).includes('Nutrition Facts'))
await ev(`window.__t.delay=500`); await attach(labelInput.replace(']', ']')); // front (default slot is front only after tapping)
await ev(`window.__t.delay=50`); await wait(600)
await click('Take Nutrition Facts photo'); await attach(labelInput); await wait(400)
await audit('label review')
check('front and label both read', (await value('Name')) === 'Oat Crunch' && (await value('Brand')) === 'Acme' && (await value('Calories / serving')) === '160' && (await value('Serving (g)')) === '40', [await value('Name'), await value('Calories / serving')].join())
check('label placeholder name not used', !(await value('Name')).includes('Scanned'))
await fill('Fat (g)', '3.5'); await fill('Name', 'Oat Crunch Bar')
const before = [await calls('/ai/read-front'), await calls('/ai/read-label')]
await click('Retake Product front photo'); await attach(labelInput); await wait(300)
check('retaking front reads only the front', (await calls('/ai/read-front')) === before[0] + 1 && (await calls('/ai/read-label')) === before[1])
check('retaking front keeps my number fixes', (await value('Fat (g)')) === '3.5')
await fill('Name', 'My bar')
await ev(`window.__t.label=()=>new Response(JSON.stringify({label:{name:'Scanned product',servingGrams:50,calories:200,protein:5,carbs:30,fat:6}}),{status:200})`)
await click('Retake Nutrition Facts photo'); await attach(labelInput); await wait(300)
check('retaking label reads only the label', (await calls('/ai/read-front')) === before[0] + 1 && (await calls('/ai/read-label')) === before[1] + 1)
check('retaking label updates numbers, keeps name', (await value('Calories / serving')) === '200' && (await value('Name')) === 'My bar' && (await value('Brand')) === 'Acme', await value('Name'))
await ev(`window.__t.label=()=>new Response(JSON.stringify({error:'Could not read a nutrition label from that photo'}),{status:502})`)
await click('Retake Nutrition Facts photo'); await attach(labelInput); await wait(300)
check('failed retake says so, keeps numbers', (await text()).includes('Could not read a nutrition label') && (await value('Calories / serving')) === undefined || (await value('Calories / serving')) === '200', await value('Calories / serving'))
await audit('label failed')
await ev(`window.__t.label=()=>new Response(JSON.stringify({label:{name:'Scanned product',servingGrams:50,calories:200,protein:5,carbs:30,fat:6}}),{status:200})`)
await click('Retake Nutrition Facts photo'); await attach(labelInput); await wait(300)
await fill('Barcode', '111222333'); await click('Save food'); await wait(350)
check('duplicate barcode refused', (await text()).includes('already saved on "Barcoded bar"') && !(await dump()).foods.some((f) => f.name === 'My bar'), (await text()).slice(-300))
await audit('label duplicate barcode')
await fill('Barcode', '999888777'); await click('Save food'); await wait(450)
let d = await dump(); const saved = d.foods.find((f) => f.name === 'My bar')
check('saved with barcode, brand and label source', saved?.barcode === '999888777' && saved?.brand === 'Acme' && saved?.source === 'label' && saved?.defaultServingGrams === 50 && saved?.per100g.calories === 400, JSON.stringify(saved))
t = await text(); check('save confirms and offers logging', t.includes('Saved My bar') && t.includes('grams'))
await click('Close')

// Skip the front; label alone must work, and asks for a name
await click('Nutrition label', false); await click('Skip this photo'); check('skip shows Skipped', (await text()).includes('Skipped'))
await click('Take Nutrition Facts photo'); await attach(labelInput); await wait(300)
check('label alone fills numbers, asks for name', (await value('Calories / serving')) === '200' && (await value('Name')) === '' && (await text()).includes("Type the product's name") && (await isDisabled('Save food')))
await fill('Name', 'Plain label'); await click('Save food'); await wait(450)
check('label alone saves', (await dump()).foods.some((f) => f.name === 'Plain label' && !f.brand && !f.barcode)); await click('Close')

// Front fails, old worker, typing during a read
await ev(`window.__t.front=()=>new Response(JSON.stringify({error:'Not found'}),{status:404})`)
await click('Nutrition label', false); await click('Take Product front photo'); await attach(labelInput); await wait(300)
check('older worker explained, label still possible', (await text()).includes('worker needs updating') && (await buttons()).includes('Take Nutrition Facts photo'))
await ev(`window.__t.front=()=>new Response(JSON.stringify({front:{name:'Late name',brand:'Late brand'}}),{status:200})`)
await click('Enter values manually'); await fill('Name', 'Typed name'); await ev(`window.__t.delay=500`)
await click('Retake Product front photo'); await attach(labelInput); await fill('Name', 'Typed during read'); await wait(700); await ev(`window.__t.delay=50`)
check('typing during a read is not overwritten', (await value('Name')) === 'Typed during read' && (await value('Brand')) === 'Late brand', await value('Name'))
await click('Scan a barcode'); await wait(400); await byAria('Barcode digits', '555444333'); await click('Look up'); await wait(300)
check('barcode can be scanned into the form', (await value('Barcode')) === '555444333', await value('Barcode'))
await click('Close')

// Barcode-not-found path still reaches this flow with the code filled in
await click('Scan'); await wait(400); await byAria('Barcode digits', '123123123'); await click('Look up'); await wait(600)
t = await text(); check('unknown barcode uses the same flow', t.includes('Not in the food databases') && t.includes('123123123'))
await click('Enter values manually'); check('barcode prefilled', (await value('Barcode')) === '123123123'); await click('Close')

// ---- 3. Pasted recipe
await click('Recipe URL or text', false); await audit('recipe link mode')
await click('Paste text'); await audit('recipe paste mode')
const setRecipe = async (v) => { await ev(`(()=>{const i=document.querySelector('textarea[aria-label="Recipe text"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(100) }
await ev(`window.__t.recipe=()=>new Response(JSON.stringify({error:"Couldn't find a recipe with ingredients in that text"}),{status:422})`)
await setRecipe('this is not a recipe'); const r0 = await dump(); await click('Import'); await wait(350)
t = await text(); check('failure says so clearly', t.includes("Couldn't find a recipe") && !t.includes('Saved') && !t.includes('Check this recipe'))
check('failure saves nothing', same(r0.recipes, (await dump()).recipes) && same(r0.foods, (await dump()).foods))
check('pasted text kept after failure', (await ev(`document.querySelector('textarea[aria-label="Recipe text"]').value`)) === 'this is not a recipe')
await audit('recipe failed')
await ev(`window.__t.recipe=()=>new Response(JSON.stringify({recipe:{name:'Empty',servings:1,sourceUrl:'',ingredients:[]}}),{status:200})`)
await click('Import'); await wait(350); check('empty result never counts as success', (await text()).includes("Couldn't find a recipe") && !(await text()).includes('Check this recipe'))
await ev(`window.__t.recipe=()=>new Response(JSON.stringify({error:'url must be a string'}),{status:400})`)
await click('Import'); await wait(350); check('older worker explained', (await text()).includes('worker needs updating to read pasted recipes'))
await ev(`window.__t.recipe=()=>new Response(JSON.stringify({recipe:{name:'Stew',servings:2,sourceUrl:'',via:'text',ingredients:[{text:'200 g oatmeal',name:'Oatmeal',grams:200,calories:760,protein:26,carbs:134,fat:14},{text:'100 g mystery',name:'Mystery',grams:100,calories:100,protein:1,carbs:1,fat:1}]}}),{status:200})`)
await setRecipe('Stew\n200 g oatmeal\n100 g mystery'); await click('Import'); await wait(500)
t = await text(); check('review shown with matching marks', t.includes('Check this recipe') && t.includes('200 g ✓') && t.includes('100 g ~'), t.slice(-400))
check('warns before replacing my recipe', t.includes('Saving will replace it'))
await audit('recipe preview pasted')
await fill('Name', ''); check('blank name cannot save', await isDisabled('Save recipe'))
await fill('Name', 'Pasted stew'); await wait(200); check('new name clears warning', !(await text()).includes('Saving will replace it'))
await click('Save recipe'); await wait(450); d = await dump()
check('saved under new name, my old recipe kept', d.recipes.some((r) => r.name === 'Pasted stew') && d.recipes.some((r) => r.name === 'Stew') && d.foods.some((f) => f.id === 3), JSON.stringify(d.recipes.map((r) => r.name)))
check('success message after real save', (await text()).includes('Saved Pasted stew'))

// ---- 4. Voice, on the Log screen and Today
const voiceBox = await ev(`!!${area}`); check('still on Log', voiceBox)
await ev(`window.__t.speech.hold=true`); await click('Speak')
t = await text(); check('listening state', t.includes('Listening… say what you ate') && (await buttons()).includes('Listening'))
await audit('voice listening')
await click('Listening'); t = await text()
check('working state', t.includes('Working on what you said') && (await isDisabled('Working')), t.slice(0, 300))
await audit('voice working'); await wait(900)
check('words land in the box', (await ev(`${area}.value`)) === 'two eggs', await ev(`${area}.value`))
check('status clears', !(await text()).includes('Working on'))
await ev(`window.__t.speech.hold=false`)
for (const [err, words] of [['not-allowed', 'microphone is blocked'], ['service-not-allowed', 'microphone is blocked'], ['audio-capture', 'No microphone'], ['network', 'internet connection'], ['no-speech', "Didn't catch that"], ['something-odd', "didn't work"]]) {
  await ev(`window.__t.speech.error=${JSON.stringify(err)}`); await click('Speak'); await wait(350)
  check('voice error ' + err, (await text()).includes(words), (await text()).slice(0, 200))
}
await audit('voice error')
await ev(`window.__t.speech.error=null;window.__t.speech.said=''`); await click('Speak'); await wait(350); check('heard nothing message', (await text()).includes("Didn't catch that"))
await ev(`window.__t.speech.said='toast'`); await click('Speak'); await wait(350)
check('retry clears error and adds text', !(await text()).includes("Didn't catch") && (await ev(`${area}.value`)) === 'two eggs toast', await ev(`${area}.value`))
await ev(`window.__t.speech.said='y'.repeat(700)`); await click('Speak'); await wait(350); await click('Check it'); await wait(250)
check('over-long dictation explained, not blamed on AI', (await text()).includes("That's too long") && !(await text()).includes("Couldn't reach AI"))
await setArea('')
await ev(`window.webkitSpeechRecognition=undefined`); await click('Speak'); await wait(100)
t = await text(); check('unsupported said plainly', t.includes("Voice input doesn't work in this browser or on this phone"), t.slice(0, 300))
await audit('voice unsupported'); await click('Back'); await click('Speak'); await wait(100)
check('same message on Today', (await text()).includes("Voice input doesn't work"))

// ---- Layout
for (const w of [320, 360, 430]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 740, deviceScaleFactor: 1, mobile: true }); await wait(200)
  await click('Ways to log'); await wait(100)
  check(`Log screen no sideways scroll at ${w}`, (await ev(`document.querySelector('.fixed.overflow-y-auto').scrollWidth`)) <= w)
  if (w === 320) await audit('log screen at 320')
  await click('Back')
}

console.log(`\nRESULT ${pass} passed, ${fail} failed, ${audited.length} states scanned`)
console.log('problems:', JSON.stringify(problems, null, 1))
ws.close(); chrome.kill(); process.exit(fail ? 1 : 0)

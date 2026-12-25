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

// Appended after head-inc.mjs.
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('DOM.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const J=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{'Content-Type':'application/json'}});
  const real=window.fetch.bind(window);window.__mode='ok';
  window.fetch=async(u,o)=>{u=String(u);if(/localhost:4179/.test(u)||u.startsWith('/'))return real(u,o);const p=new URL(u).pathname;
    if(p.startsWith('/ai/')||p==='/recipe/import'){const m=window.__mode;
      if(m==='down')throw new TypeError('Failed to fetch');
      if(m==='slow')throw new DOMException('t','TimeoutError');
      if(m==='pass')return J({error:'Bad or missing X-App-Secret'},401);
      if(m==='key')return J({error:'Anthropic API error 401',code:'ai_key'},502);
      if(m==='credit')return J({error:'Anthropic API error 400',code:'ai_credit'},502);
      if(m==='busy')return J({error:'Anthropic API error 429',code:'ai_busy'},502);
      if(m==='junk')return J({error:'Model returned no JSON',code:'bad_reply'},502);
      if(m==='none')return J({items:[]});
      return J({items:[{name:'Typed stew',grams:200,calories:300,protein:20,carbs:20,fat:10}]})}
    return J({foods:[],products:[],items:[]})};
  const url=URL.createObjectURL.bind(URL);const blobs=new Map();URL.createObjectURL=(b)=>{const k=url(b);blobs.set(k,b);return k};
  window.__file=null;HTMLAnchorElement.prototype.click=function(){const b=blobs.get(this.href);if(b)b.text().then(t=>{window.__file={name:this.download,text:t}})};
` })
await send('Page.addScriptToEvaluateOnNewDocument', { source: COMPAT + ";(()=>{const D=Date;const n=new D();n.setHours(12,30,0,0);const off=n.getTime()-D.now();class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.Date=F})();" })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1200)
const DAY = 864e5
const now = Date.now()
const TODAY = await ev(`new Date().toLocaleDateString('en-CA')`)
const food = (id, name, kcal, x = {}) => ({ id, name, per100g: { calories: kcal, protein: 5, carbs: 10, fat: 2 }, defaultServingGrams: 100, source: 'user', lastUsedAt: now - DAY, useCount: 3, ...x })
const entry = (id, name, foodId, x = {}) => ({ id, date: TODAY, meal: 'lunch', foodId, name, grams: 100, calories: 100, protein: 5, carbs: 5, fat: 5, createdAt: now - 10 * DAY + id, time: '12:00', ...x })
const seed = {
  settings: [{ id: 'main', calories: 1800, protein: 120, carbs: 200, fat: 60, workerUrl: 'http://localhost:8787', appSecret: 'secret-on-this-phone', learning: false }],
  foods: [food(1, 'Eggs', 140), food(2, 'Toast', 265), food(3, 'Chili', 110, { source: 'recipe', brand: undefined })],
  entries: [entry(1, 'Eggs', 1), entry(2, 'Toast', 2)],
  meals: [{ id: 1, name: 'Breakfast bowl', meal: 'breakfast', items: [{ foodId: 1, name: 'Eggs', grams: 100, calories: 140, protein: 5, carbs: 5, fat: 5 }], createdAt: 1 }],
  recipes: [{ id: 1, name: 'Chili', servings: 2, ingredients: [{ text: '100 g eggs', name: 'Eggs', grams: 100, foodId: 1 }], perServing: { calories: 70, protein: 2, carbs: 2, fat: 2 }, servingGrams: 50, foodId: 3 }],
}
const put = (s) => ev(`new Promise((res,rej)=>{const s=${JSON.stringify(s)};const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const names=[...d.objectStoreNames];const t=d.transaction(names,'readwrite');names.forEach(n=>{const st=t.objectStore(n);st.clear();(s[n]||[]).forEach(r=>st.put(r))});t.oncomplete=()=>{d.close();res()};t.onerror=()=>rej(t.error)}})`)
await put(seed); await send('Page.reload'); await wait(1000)
const noSecretWord = (s) => !s.includes('secret-on-this-phone')
const attachText = async (name, text) => {
  const p = `${S}/${name}`; writeFileSync(p, text)
  // Restoring is on the Import screen now, which replaced the Restore button.
  if (!(await ev(`!!document.querySelector('input[aria-label="Import file"]')`))) await click('Import')
  const { result: { root } } = await send('DOM.getDocument', { depth: 0 })
  const { result: { nodeId } } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[aria-label="Import file"]' })
  await send('DOM.setFileInputFiles', { nodeId, files: [p] }); await wait(500)
}

// ---- no reminder card: nightly backups run on their own, and trouble shows as a red dot on the gear instead
let t = await text()
check('Today shows no backup card, even with no backup and a week-old entry', !t.includes("It's been a while") && !t.includes('since your last backup'), t.slice(0, 300))
await audit('today without a backup card')

// ---- export
await click('Settings'); await wait(400)
await ev('window.__file=null'); await click('Download a copy'); await wait(500)
t = await text()
check('settings shows last backup', t.includes('Last backup:'), t.slice(-500))
await audit('settings backup')
const file = await ev('window.__file')
const b = JSON.parse(file.text)
check('file has everything', b.foods.length === 3 && b.entries.length === 2 && b.recipes.length === 1 && b.meals.length === 1 && b.settings.calories === 1800 && b.settings.learning === false)
check('file never has the app password', noSecretWord(file.text) && !('appSecret' in b.settings) && !('workerUrl' in b.settings))
check('says it is saved', (await text()).includes('Backup saved'))

// ---- bad files change nothing
const before = await dump()
await attachText('bad1.json', 'not json at all')
check('junk refused', (await text()).includes("bad1.json isn't one of the files Import accepts, so nothing was imported from it."))
await attachText('bad2.json', JSON.stringify({ app: 'other', exportedAt: 1 }))
check('other file refused', (await text()).includes("bad2.json isn't one of the files Import accepts"))
await attachText('bad3.json', JSON.stringify({ ...b, entries: [{ name: 'x' }] }))
check('damaged file refused', (await text()).includes('damaged'))
await attachText('bad4.json', JSON.stringify({ ...b, version: 2 }))
check('newer file explained', (await text()).includes('newer version'))
check('bad files changed nothing', same(before, await dump()))

// ---- ask first, merge
const extra = {
  ...b, exportedAt: now - DAY,
  foods: [...b.foods, food(9, 'Yogurt', 60), food(10, 'Toast', 265)].filter((f) => f.id !== 2 || true),
  entries: [...b.entries, entry(7, 'Yogurt', 9, { createdAt: now - 3 * DAY })],
  meals: [...b.meals, { id: 5, name: 'Snack box', meal: 'snack', items: [{ foodId: 9, name: 'Yogurt', grams: 100, calories: 60, protein: 5, carbs: 5, fat: 5 }], createdAt: 2 }],
  recipes: [...b.recipes, { id: 4, name: 'Yogurt bowl', servings: 1, ingredients: [{ text: 'y', name: 'Yogurt', grams: 100, foodId: 9 }], perServing: { calories: 60, protein: 5, carbs: 5, fat: 5 }, servingGrams: 100 }],
}
await attachText('extra.json', JSON.stringify(extra))
t = await text()
check('shows what is in the file and asks', t.includes('This backup is from') && t.includes("Add to what's here") && t.includes('Replace everything'), t.slice(-500))
await audit('restore choices')
check('choosing a file changes nothing yet', same(before, await dump()))
await click('Cancel'); await wait(250)
check('cancel changes nothing', same(before, await dump()))
await attachText('extra.json', JSON.stringify(extra))
await click("Add to what's here"); await wait(500)
let d = await dump()
check('merge adds only what is new', d.foods.length === 4 && d.entries.length === 3 && d.meals.length === 2 && d.recipes.length === 2, JSON.stringify([d.foods.length, d.entries.length, d.meals.length, d.recipes.length]))
check('merge says what it added', (await text()).includes('Added') && (await text()).includes('kept'))
check('everything already here is unchanged', before.foods.every((f) => same(d.foods.find((x) => x.id === f.id), f)) && before.entries.every((e) => same(d.entries.find((x) => x.id === e.id), e)))
const yog = d.foods.find((f) => f.name === 'Yogurt')
check('links are kept when numbers change', d.entries.find((e) => e.name === 'Yogurt').foodId === yog.id && d.meals.at(-1).items[0].foodId === yog.id && d.recipes.at(-1).ingredients[0].foodId === yog.id)
check('merge leaves my settings', same(d.settings[0].appSecret, 'secret-on-this-phone') && d.settings[0].calories === 1800)
await attachText('extra.json', JSON.stringify(extra))
await click("Add to what's here"); await wait(500)
const d2 = await dump()
check('merging twice adds nothing', d2.foods.length === 4 && d2.entries.length === 3 && (await text()).includes('Nothing new'))

// ---- replace needs a second yes
const small = { ...b, exportedAt: now - DAY, foods: [food(1, 'Only food', 50)], entries: [entry(1, 'Only food', 1, { createdAt: now - DAY })], meals: [], recipes: [], settings: { ...b.settings, calories: 2500, learning: true } }
await attachText('small.json', JSON.stringify(small))
await click('Replace everything'); await wait(300)
t = await text()
check('replace warns with real numbers', t.includes("can't be undone") && t.includes('3 logged entries') && t.includes('are kept'), t.slice(-500))
await audit('replace confirm')
check('still nothing replaced', same(d2.foods, (await dump()).foods))
await ev('window.__file=null'); await click("Back up what's here first"); await wait(500)
check('can back up first', JSON.parse((await ev('window.__file')).text).entries.length === 3)
check('and is still asked', (await text()).includes('Yes, replace everything'))
await click('Cancel'); await wait(250)
check('cancel at the last step changes nothing', same(d2.foods, (await dump()).foods))
await attachText('small.json', JSON.stringify(small))
await click('Replace everything'); await wait(250); await click('Yes, replace everything'); await wait(600)
d = await dump()
check('replace swaps my diary and saved meals', d.entries.length === 1 && d.meals.length === 0)
check('replace never removes the family food library', d.foods.length >= before.foods.length && d.recipes.length >= before.recipes.length, [d.foods.length, before.foods.length, d.recipes.length])
check('settings come back', d.settings[0].calories === 2500 && d.settings[0].learning === true)
check('this device keeps its password and Worker', d.settings[0].appSecret === 'secret-on-this-phone' && d.settings[0].workerUrl === 'http://localhost:8787')
check('same storage version', d.version === before.version)

// ---- full round trip
await attachText('all.json', file.text)
await click('Replace everything'); await wait(250); await click('Yes, replace everything'); await wait(600)
d = await dump()
const noId = (l) => l.map(({ id, ...r }) => r)
const byName = (l) => [...l].sort((a, b) => a.name.localeCompare(b.name))
check('a backup brings everything back exactly', same(byName(d.foods.filter((f) => before.foods.some((b) => b.id === f.id))), byName(before.foods)) && same(noId(d.entries), noId(before.entries)) && same(noId(d.meals), noId(before.meals)) && before.recipes.every((r) => d.recipes.some((x) => same(x, r))), JSON.stringify([d.foods.length, before.foods.length, d.entries.length, before.entries.length]))

// ---- plain failure messages
await click('Today'); await wait(300)
const box = `document.querySelector('input[placeholder="What did you eat?"]')`
const failWith = async (mode, online = true) => {
  await ev(`window.__mode=${JSON.stringify(mode)};Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>${online}})`)
  await setInput(box, 'stew'); await wait(120); await click('Review food →'); await wait(500)
  return text()
}
const CASES = [
  ['down', false, 'No internet', ['Enter by hand', 'Try again']],
  ['down', true, "Can't reach your AI Worker", ['Enter by hand', 'Try again', 'Open Settings']],
  ['slow', true, 'That took too long', ['Enter by hand', 'Try again']],
  ['pass', true, 'Wrong app password', ['Enter by hand', 'Open Settings']],
  ['key', true, 'AI key problem', ['Enter by hand']],
  ['credit', true, 'AI credit has run out', ['Enter by hand']],
  ['busy', true, 'The AI is busy', ['Enter by hand', 'Try again']],
  ['junk', true, "Couldn't read the AI's answer", ['Enter by hand', 'Try again']],
  ['none', true, 'No food found', ['Enter by hand']],
]
for (const [mode, online, title, wanted] of CASES) {
  t = await failWith(mode, online)
  check(`${mode}${online ? '' : ' offline'}: says "${title}"`, t.includes(title), t.slice(-300))
  const b2 = await buttons()
  for (const w of wanted) check(`${title}: offers ${w}`, b2.includes(w), b2)
  if (mode === 'pass') await audit('problem sheet')
  await click('Close'); await wait(200)
}
await ev(`new Promise(res=>{const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const t=d.transaction('settings','readwrite');const s=t.objectStore('settings');s.get('main').onsuccess=(e)=>{const v=e.target.result;delete v.appSecret;s.put(v)};t.oncomplete=()=>{d.close();res()}}})`)
t = await failWith('pass'); check('no password says so', t.includes('App password missing'), t.slice(-300))
await click('Open Settings'); await wait(300)
check('Open Settings goes there', (await text()).includes('Your data'))
await click('Today'); await wait(300)
await ev(`new Promise(res=>{const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const t=d.transaction('settings','readwrite');const s=t.objectStore('settings');s.get('main').onsuccess=(e)=>{const v=e.target.result;v.appSecret='x';s.put(v)};t.oncomplete=()=>{d.close();res()}}})`)
t = await failWith('down')
await click('Enter by hand'); await wait(300)
check('by hand keeps what I typed', (await value('Name')) === 'stew')
await click('Close'); await wait(200)
t = await failWith('busy')
await ev(`window.__mode='ok'`); await click('Try again'); await wait(600)
check('Try again works when the AI is back', (await text()).includes('Typed stew'))
await click('Back'); await wait(250)
await ev(`window.__mode='pass'`)
const n0 = (await dump()).entries.length
await click('Photo', false)
await ev(`0`)
const { result: { root } } = await send('DOM.getDocument', { depth: 0 })
const { result: { nodeId } } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[capture]' })
await send('DOM.setFileInputFiles', { nodeId, files: [process.env.REPO + '/public/icon-512.png'] }); await wait(800)
t = await text()
check('meal photo explains too', t.includes('Wrong app password') && t.includes('Enter by hand'), t.slice(-300))
check('a failed photo leaves nothing behind', (await dump()).entries.length === n0)
console.log(`\nRESULT ${pass} passed, ${fail} failed`)
console.log('problems:', JSON.stringify(problems.filter((p) => !/401|502|Failed to load/.test(p))))
ws.close(); chrome.kill(); process.exit(fail ? 1 : 0)

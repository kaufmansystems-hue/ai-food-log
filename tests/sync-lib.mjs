// Two separate browsers (own storage each) using the real website against the private Worker.
import { OPEN_MEALS, makeWays } from './ways.mjs'
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { PEOPLE, googleToken } from './google.mjs'
export const S = process.env.TEST_OUT
// The sign-in screen. Without ?signin, someone not signed in is sent to the landing page first.
export const SITE = 'http://localhost:4178/?signin'
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
mkdirSync(S + '/shots-sync', { recursive: true })
const PORT = 9411
const chrome = spawn(process.env.CHROME_BIN, [...(process.env.CI ? ['--no-sandbox'] : []), '--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + S + '/chrome-s' + Date.now(), '--remote-debugging-port=' + PORT, 'about:blank'], { stdio: 'ignore' })
let version
for (let i = 0; i < 120; i++) { try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); if (version) break } catch {} await wait(250) }
const ws = new WebSocket(version.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pend = new Map()
export const problems = []
const IGNORE = /401|403|429|409|Failed to load resource|ERR_/
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id) }
  if (d.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300))
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') { const t = d.params.args.map((a) => a.value ?? a.description).join(' '); if (!IGNORE.test(t)) problems.push('error ' + t.slice(0, 300)) }
}
const raw = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId })) })

/** A new, separate browser. */
export async function device(name, width = 390, height = 844) {
  const { result: { browserContextId } } = await raw('Target.createBrowserContext')
  const { result: { targetId } } = await raw('Target.createTarget', { url: 'about:blank', browserContextId })
  const { result: { sessionId } } = await raw('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => raw(m, p, sessionId)
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const ev = async (expr) => {
    await ways.ready(expr)
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error(name + ': ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400))
    return r.result.result.value
  }
  await send('Page.addScriptToEvaluateOnNewDocument', { source: OPEN_MEALS })
  const ways = makeWays(ev)
  const dev = {
    name, send, ev,
    open: async (ms = 1500) => { await send('Page.navigate', { url: SITE }); await wait(ms) },
    reload: async (ms = 1500) => { await send('Page.reload'); await wait(ms) },
    text: () => ev('document.body.innerText'),
    shot: async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${S}/shots-sync/${n}.png`, Buffer.from(r.result.data, 'base64')) },
    click: async (label, exact = true) => {
      const press = (q) => ev(`(()=>{const q=${JSON.stringify(q)},ex=${exact};const t=b=>(b.getAttribute('aria-label')||b.innerText).trim();const b=[...document.querySelectorAll('button')].reverse().find(b=>(ex?t(b)===q:t(b).includes(q)));if(!b)return false;if(b.disabled)return 'disabled';b.click();return true})()`)
      let ok = await press(label)
      // Anything not on this screen: go to where it lives now.
      if (ok === false && (await ways.walk(label, exact))) ok = true
      if (ok !== true) throw new Error(`${name}: button "${label}" ${ok === 'disabled' ? 'disabled' : 'missing'} :: ` + await ev(`[...document.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.innerText).trim()).join(' | ')`))
      await wait(400)
    },
    fill: async (label, value) => {
      const ok = await ev(`(()=>{const l=[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}));const i=l?.querySelector('input');if(!i)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
      if (!ok) throw new Error(`${name}: no field ${label}`)
      await wait(80)
    },
    box: async (sel, value) => { await ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(i.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(120) },
    /** Settings, then the page for one setting, such as 'Family' or 'Backups'. */
    page: async (label, ms = 800) => {
      await dev.click('Settings')
      if (!(await ways.press(label))) throw new Error(`${name}: no setting ${label}`)
      await wait(ms)
    },
    tick: (label, on = true) => ev(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.innerText.includes(${JSON.stringify(label)}));const c=l?.querySelector('input');if(c&&c.checked!==${on})c.click();return !!c})()`),
    /** Go to the screen, which also starts a sync on return. */
    sync: async (ms = 1400) => { await ev(`document.dispatchEvent(new Event('visibilitychange'))`); await wait(ms) },
    offline: (off) => send('Network.emulateNetworkConditions', { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    store: (dbName, table) => ev(`new Promise(async (res)=>{const names=(await indexedDB.databases()).map(d=>d.name);if(!names.includes(${JSON.stringify(dbName)}))return res(null);const q=indexedDB.open(${JSON.stringify(dbName)});q.onsuccess=()=>{const d=q.result;if(![...d.objectStoreNames].includes(${JSON.stringify(table)})){d.close();return res(null)}const g=d.transaction(${JSON.stringify(table)}).objectStore(${JSON.stringify(table)}).getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`),
    databases: () => ev(`indexedDB.databases().then(l=>l.map(d=>d.name))`),
    device: async () => (await dev.store('food-log-shared', 'device'))?.[0],
    /** The tab closed and the browser quit: the sign-in cookie is gone. */
    closeBrowser: async () => { await ev(`document.cookie='food-log-open=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'`) },
  }
  return dev
}

/** Quick add a food from Today. */
export async function quickAdd(d, name, calories = 100) {
  await d.click('Today')
  await d.click('Quick add')
  await d.fill('Name', name); await d.fill('Calories', String(calories)); await d.fill('Protein', '5')
  await d.click('Log it'); await wait(300)
}

export const stopChrome = () => chrome.kill()

/** Sign in with a made-up Google account, as Google's button or the phone's account picker would. */
export async function googleSignIn(d, who) {
  const person = typeof who === 'string' ? PEOPLE[who] : who
  // On the website this happens on the landing page, which then opens the app.
  // The page may still be opening when this computer is busy.
  for (let i = 0; i < 50 && !(await d.ev(`typeof window.__testGoogleSignIn === 'function'`).catch(() => false)); i++) await wait(200)
  await d.ev(`void window.__testGoogleSignIn(${JSON.stringify(googleToken(person))})`)
  for (let i = 0; i < 40; i++) {
    await wait(200)
    try { if ((await d.ev('location.pathname')) === '/') break } catch {}
  }
  await wait(1500)
}

/** On the website, sign-in is a window on the landing page. */
export const asksToSignIn = async (d) => {
  // Up to 4 seconds, for a page still opening on a busy computer.
  for (let i = 0; i < 20; i++) {
    try { if ((await d.ev(`location.pathname==='/landing.html' && !!document.querySelector('dialog.signin')?.open`)) && (await d.text()).includes('Sign in to Fuel Log')) return true } catch {}
    await wait(200)
  }
  return false
}

/** Sign in and start a family. Gives the join code. */
export async function startFamily(d, who, name = 'Our family') {
  await googleSignIn(d, who)
  await d.click('Start a new family'); await wait(200)
  await d.fill('Family name', name); await d.click('Start family'); await wait(2000)
  await d.click('Settings'); await d.click('Family'); await wait(800)
  return d.ev(`document.querySelector('[aria-label="Join code"]')?.innerText`)
}

/** Sign in and join a family with its code. */
export async function joinWithCode(d, who, code) {
  await googleSignIn(d, who)
  await d.click('Join a family with a code'); await wait(200)
  await d.fill('Join code', code); await d.click('Join'); await wait(2500)
}


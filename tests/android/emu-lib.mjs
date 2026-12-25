import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
export const S = process.env.TEST_OUT
const ADB = S + '/tools/sdk/platform-tools/adb.exe'
export const PKG = 'com.example.foodlog'
export const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8', timeout: 120000, maxBuffer: 1e8 })
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export const snap = (name) => writeFileSync(`${S}/shots-emu/${name}.png`, execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }))
export const launch = () => adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`)
export const stop = () => adb('shell', 'am', 'force-stop', PKG)
export const key = (k) => adb('shell', 'input', 'keyevent', String(k))
export let pass = 0, fail = 0
export const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + String(extra).slice(0, 240)}`) }

let ws, id = 0
const pend = new Map()
export const errors = []
/** Connect to the app's page inside the phone. */
export async function connect(port = 9877) {
  ws?.close()
  let pid = ''
  for (let i = 0; i < 40 && !pid; i++) { pid = adb('shell', 'pidof', PKG).trim(); if (!pid) await wait(250) }
  try { adb('forward', '--remove', `tcp:${port}`) } catch {}
  adb('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid.split(' ')[0]}`)
  let page
  for (let i = 0; i < 60 && !page; i++) {
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page') } catch {}
    if (!page) await wait(300)
  }
  if (!page) throw new Error('no page in the app')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id) }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)
  }
  await send('Runtime.enable'); await send('Page.enable')
}
export const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
export const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400))
  return r.result.result.value
}
export const text = () => ev('document.body.innerText')
export const buttons = () => ev(`[...document.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.innerText).trim()).join(' | ')`)
export const click = async (name, exact = true) => {
  const ok = await ev(`(()=>{const q=${JSON.stringify(name)},ex=${exact};const t=b=>(b.getAttribute('aria-label')||b.innerText).trim();const b=[...document.querySelectorAll('button')].reverse().find(b=>ex?t(b)===q:t(b).includes(q));if(!b)return false;b.click();return true})()`)
  if (!ok) throw new Error(`no button ${name}: ${await buttons()}`)
  await wait(400)
}
export const setBox = (sel, v) => ev(`(()=>{const i=${sel};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
export const field = (label) => `[...document.querySelectorAll('label')].reverse().find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)})).querySelector('input')`
export const screenText = () => { adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); return adb('shell', 'cat', '/sdcard/ui.xml') }
export const seeOnPhone = (xml) => [...xml.matchAll(/text="([^"]+)"/g)].map((m) => m[1]).join(' | ')

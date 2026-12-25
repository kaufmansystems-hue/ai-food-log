// A small shared toolkit for tests that drive a real Chrome: start it, run code in the page, click and check.
import { OPEN_MEALS, makeWays } from './ways.mjs'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

export const S = process.env.TEST_OUT
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export async function openChrome(port, shotsDir) {
  mkdirSync(shotsDir, { recursive: true })
  const chrome = spawn(process.env.CHROME_BIN, [...(process.env.CI ? ['--no-sandbox'] : []), '--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + S + '/chrome-' + port + '-' + Date.now(), '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore' })
  let tabs
  for (let i = 0; i < 120; i++) {
    try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.length) break } catch {}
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
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') problems.push('error ' + d.params.args.map((a) => a.value ?? a.description).join(' '))
  }
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = async (expr) => {
    await ways.ready(expr)
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500))
    return r.result.result.value
  }
  const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${shotsDir}/${n}.png`, Buffer.from(r.result.data, 'base64')) }
  const buttons = () => ev(`[...document.querySelectorAll('button')].map(b=>(b.getAttribute('aria-label')||b.innerText).trim()).join(' | ')`)
  const ways = makeWays(ev)
  const click = async (name, exact = true) => {
    const ok = await ev(`(()=>{const q=${JSON.stringify(name)},ex=${exact};const t=b=>(b.getAttribute('aria-label')||b.innerText).trim();const bs=[...document.querySelectorAll('button')].reverse();const b=bs.find(b=>ex?t(b)===q:t(b).includes(q));if(!b)return false;if(b.disabled)return 'disabled';b.click();return true})()`)
    // Anything not on this screen: go to where it lives now.
    if (ok === false && (await ways.walk(name, exact))) return void (await wait(300))
    if (ok !== true) throw new Error(`button "${name}" ${ok === 'disabled' ? 'disabled' : 'missing'} :: ` + (await buttons()))
    await wait(300)
  }
  const setInput = (sel, val) => ev(`(()=>{const i=${sel};if(!i)return false;const p=i.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(i,${JSON.stringify(val)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
  const byAria = async (a, val) => { if (!(await setInput(`document.querySelector('${['input', 'textarea'].map((tag) => `${tag}[aria-label=${JSON.stringify(a).replace(/'/g, "\\'")}]`).join()}')`, val))) throw new Error('no input ' + a); await wait(150) }
  const text = () => ev('document.body.innerText')
  /** Put files into a file picker, as if chosen by hand. */
  const chooseFiles = async (selector, paths) => {
    const { result: { root } } = await send('DOM.getDocument', { depth: -1 })
    const { result: { nodeId } } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
    if (!nodeId) throw new Error('no file input ' + selector)
    await send('DOM.setFileInputFiles', { nodeId, files: paths })
    await wait(400)
  }
  let pass = 0, fail = 0
  const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + String(extra).slice(0, 400)}`) }
  const finish = () => {
    if (problems.length) check('no errors in the page', false, problems.slice(0, 5).join(' / '))
    console.log(`RESULT ${pass} passed, ${fail} failed`)
    chrome.kill()
    process.exit(fail ? 1 : 0)
  }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: OPEN_MEALS })
  return { send, ev, shot, click, setInput, byAria, text, chooseFiles, check, finish, problems }
}

export const PHONE = { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }
export const DESKTOP = { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }

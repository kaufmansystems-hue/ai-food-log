// The sync badge on Today: "waiting to sync", "All synced" with the time, the reason in plain words when syncing has been
// failing for a while, and Sync now. Uses a private test Worker; nothing real is touched.
import { startWorker } from './mf.mjs'
import { device, quickAdd, wait, stopChrome, problems, googleSignIn, startFamily, joinWithCode } from './sync-lib.mjs'
const w = await startWorker(8799)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 300)}`) }
const badge = (d) => d.ev(`document.querySelector('button[aria-label^="Sync status"]')?.innerText ?? ''`)

try {
  const A = await device('A')
  await A.open(3500)
  const code = await startFamily(A, 'alex', 'Millers')
  await A.click('Today'); await wait(500)
  check('Today stays quiet while everything is synced', !(await badge(A)))
  await A.click('Settings')
  check('the badge shows in Settings once signed in', !!(await badge(A)))
  check('all synced, with the time', /^All synced, \d/.test(await badge(A)), await badge(A))

  await quickAdd(A, 'Badge toast', 120); await A.click('Settings')
  check('a change shows as waiting at once', /^\d+ waiting to sync$/.test(await badge(A)), await badge(A))
  // The food is sent, and a moment later its estimated vitamins are too.
  await wait(10_000)
  check('and goes back to All synced once sent', /^All synced/.test(await badge(A)), await badge(A))
  await A.shot('20-badge-synced')

  // No internet for a while
  await A.offline(true)
  await quickAdd(A, 'Offline toast', 90); await A.click('Today')
  await A.ev(`Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});window.dispatchEvent(new Event('offline'))`)
  await A.sync(4500)
  check('offline: Today says the change waits', /^\d+ waiting to sync$/.test(await badge(A)), await badge(A))
  await A.ev(`document.querySelector('button[aria-label^="Sync status"]').click()`); await wait(300)
  let t = await A.text()
  check('tapping it shows the last sync time', /Last synced today at/.test(t), t.slice(-500))
  check('and why, in plain words', t.includes('This device has no internet connection'))
  check('and Sync now', await A.ev(`[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Sync now')`))
  await A.click('Close')
  // Long enough to count as "for a while".
  await wait(62_000); await A.sync(2000); await wait(16_000)
  check('after a while the badge says why', (await badge(A)) === 'Not syncing: no internet', await badge(A))
  await A.shot('21-badge-offline')

  await A.offline(false)
  await A.ev(`Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true})`)
  await A.ev(`document.querySelector('button[aria-label^="Sync status"]').click()`); await wait(300)
  await A.click('Sync now'); await wait(3000)
  check('Sync now sends it', /^All synced/.test(await badge(A)) || (await A.text()).includes('Nothing is waiting'), await badge(A))
  await A.click('Close'); await A.click('Settings')
  check('all synced again', /^All synced/.test(await badge(A)), await badge(A))
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)

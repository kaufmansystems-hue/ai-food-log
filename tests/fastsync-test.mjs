// Fasting across devices, through the real screens and a private test Worker: a fast started on one device shows on
// the same person's other device, ending it there reaches the first, and no one else ever sees it.
import { startWorker } from './mf.mjs'
import { asksToSignIn, device, wait, stopChrome, problems, googleSignIn, startFamily, joinWithCode } from './sync-lib.mjs'
const w = await startWorker(8799)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 400)}`) }
const fasts = async (d) => ((await d.store(`food-log-profile-${(await d.device()).profileId}`, 'fasting')) ?? []).filter((r) => r.kind === 'fast' && !r.removed)

try {
  const A = await device('A')
  await A.open(3500)
  const code = await startFamily(A, 'alex', 'Millers')

  // Start a fast on A.
  await A.click('Ways to log'); await wait(400)
  await A.click('Fasting', false); await wait(800)
  await A.click('36 h'); await A.click('Start fast'); await wait(3800); await A.sync(2000)
  const onA = (await fasts(A))[0]
  check('a fast started on one device', onA && onA.goalHours === 36 && onA.end === undefined, onA)

  // A device with only the family code sees nothing of it.
  const B = await device('B')
  await B.open()
  // It is on the landing page with sign-in open (whose own words mention fasting), and holds nobody's data.
  check('a device nobody has signed in to shows no fast', (await asksToSignIn(B)) && !(await B.ev(`!!document.querySelector('[aria-label*="fast" i][role="timer"], [aria-label="Fasting"]')`)) && !(await B.databases()).some((n) => n.startsWith('food-log-profile-')), (await B.text()).slice(0, 300))

  // The same person on B, signed in with the same Google account.
  await googleSignIn(B, 'alex'); await wait(2000)
  let t = await B.text()
  check('it shows on the same person\'s other device', /Fasting, 36-hour fast/i.test(t), t.slice(0, 500))
  check('with the same start time', (await fasts(B))[0]?.start === onA.start, await fasts(B))
  await B.click('Open fasting'); await wait(700)
  check('the Fasting screen there is live too', (await B.text()).includes("You're fasting"))
  await B.click('End fast'); await wait(3800); await B.sync(2000)
  await A.sync(2500)
  check('ending it on B reaches A', (await fasts(A))[0]?.end !== undefined, await fasts(A))

  // Someone else on B sees none of it.
  await B.click('Settings'); await B.click('Sign out'); await wait(2000)
  await joinWithCode(B, 'riley', code)
  await B.click('Ways to log'); await wait(400)
  await B.click('Fasting', false); await wait(800)
  t = await B.text()
  check("another profile can't see the fast", t.includes("You're not fasting") && !t.includes('Recent fasts') && !t.includes('Last fast'), t.slice(0, 500))
  check('and has no fasting records at all', (await fasts(B)).length === 0)
  await B.shot('40-fasting-other-profile')

  // ---------- The guide's private settings: Alex's mode, ticks and logs never reach Riley ----------
  const settingsOf = async (d) => ((await d.store(`food-log-profile-${(await d.device()).profileId}`, 'settings')) ?? []).find((r) => r.id === 'main') ?? {}
  const recordsOf = async (d) => (await d.store(`food-log-profile-${(await d.device()).profileId}`, 'fasting')) ?? []
  await A.click('Fasting'); await wait(600)
  await A.click('Electrolytes: log Salt pinch'); await A.click('Electrolytes: log Pickle juice'); await wait(300)
  await A.click('Guide'); await A.click('Switch to Fat fast'); await wait(300)
  await A.click('Prepare', false); await A.click('Pick your plan'); await A.click('Tell the family'); await wait(300)
  await A.click('Back to the guide'); await A.click('Eating', false); await A.click('Food dots in search'); await wait(3800); await A.sync(2500)
  const aSet = await settingsOf(A)
  check("Alex's mode, dots, ticks and electrolyte logs are saved", aSet.fatFastMode === true && aSet.foodDots === true && (await recordsOf(A)).some((r) => r.kind === 'prep' && r.ticks.length === 2) && (await recordsOf(A)).some((r) => r.kind === 'drinks' && r.counts['Salt pinch'] === 1), { aSet, rec: await recordsOf(A) })
  await B.sync(2500)
  await B.click('Fasting'); await wait(700)
  await B.click('Drinks and salt', false)
  const salt = await B.ev(`document.querySelector('[aria-label="Electrolytes: log Salt pinch"] [data-count]')?.innerText`)
  check("Riley doesn't see Alex's electrolyte logs", salt === '0', salt)
  await B.click('Close')
  await B.click('Guide'); await wait(400)
  check("Riley's mode is her own: Normal days", (await B.text()).includes('Mode: Normal days'))
  await B.click('Prepare', false); await wait(500)
  check("Riley doesn't see Alex's Prepare ticks", (await B.ev(`document.querySelector('[aria-label="Pick your plan"]').getAttribute('aria-checked')`)) === 'false' && (await B.text()).includes('0 of 7 ready'))
  await B.click('Back to the guide'); await B.click('Eating', false); await wait(400)
  check("Riley's food dots are off", (await B.ev(`document.querySelector('[aria-label="Food dots in search"]').getAttribute('aria-checked')`)) === 'false')
  const bSet = await settingsOf(B)
  check("and none of Alex's guide records are on Riley's profile", bSet.fatFastMode !== true && bSet.foodDots !== true && !(await recordsOf(B)).some((r) => r.kind === 'prep' || r.kind === 'drinks'), { bSet, rec: await recordsOf(B) })
  // Alex goes back to Normal days; then Riley turns Fat fast on. Each keeps their own.
  await A.click('Back to the guide'); await A.click('Switch to Normal days'); await wait(3800); await A.sync(2500)
  await B.click('Back to the guide'); await B.click('Switch to Fat fast'); await wait(3800); await B.sync(2500)
  await A.sync(2500)
  check("Riley's Fat fast mode doesn't change Alex's", (await settingsOf(A)).fatFastMode === false && (await settingsOf(B)).fatFastMode === true && (await A.text()).includes('Mode: Normal days'))
  await B.shot('41-guide-other-profile')
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
if (problems.length) { fail++; console.log('FAIL  no errors in the page') }
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)

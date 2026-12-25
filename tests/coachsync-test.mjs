// The coach across devices and people, through the real screens and a private test Worker: Alex's typed weights, coach answers,
// past check-ins and week plan reach his own other device, and never anyone else's profile.
import { startWorker } from './mf.mjs'
import { device, wait, stopChrome, problems, googleSignIn, startFamily, joinWithCode } from './sync-lib.mjs'
const w = await startWorker(8799)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 400)}`) }
const mine = async (d, table) => (await d.store(`food-log-profile-${(await d.device()).profileId}`, table)) ?? []
const settingsOf = async (d) => (await mine(d, 'settings')).find((r) => r.id === 'main') ?? {}
const pick = (d, group, label) => d.ev(`(()=>{const b=[...document.querySelectorAll('[aria-label=${JSON.stringify(group)}] button')].find(b=>b.innerText.trim().startsWith(${JSON.stringify(label)}));b.click();return true})()`)

try {
  const A = await device('A')
  await A.open(3500)
  const code = await startFamily(A, 'alex', 'Millers')

  // Alex sets up his coach on A, with a typed weight.
  await A.click('Set up your coach'); await wait(600)
  await pick(A, 'Your goal', 'Lose fat'); await pick(A, 'How fast?', 'Steady')
  await A.fill('Height (ft)', '5'); await A.fill('Height (in)', '10'); await A.fill('Age', '40')
  await pick(A, 'Sex', 'Male'); await A.fill('Your weight', '200'); await wait(700)
  await A.click('Start coaching'); await wait(800)
  await A.click('Today'); await A.click('Log weight'); await A.fill('Weight (lb)', '199'); await A.click('Save weight'); await wait(500)
  await A.click("Today's target", false); await wait(700)
  await A.ev(`[...document.querySelectorAll('[aria-label="Days of the week"] button:not([disabled])')].at(-1).click()`); await wait(200)
  await A.ev(`document.querySelector('[aria-label^="Bigger "]').click()`); await wait(400)
  await A.click('Done'); await wait(3800); await A.sync(2500)
  const aSet = await settingsOf(A)
  check("Alex's coach, typed weights, past check-ins and week plan are saved on A", aSet.coach?.on && (await mine(A, 'weights')).length === 2 && (await mine(A, 'coach')).some((r) => r.kind === 'checkin') && (await mine(A, 'coach')).some((r) => r.kind === 'week'), { aSet, w: await mine(A, 'weights'), c: await mine(A, 'coach') })

  // Alex's own other device, signed in with his Google account: it's all there.
  const B = await device('B')
  await B.open()
  check('a device nobody has signed in to shows no coach and no weights', !(await B.databases()).some((n) => n.startsWith('food-log-profile-')))
  await googleSignIn(B, 'alex'); await wait(2500)
  check("Alex's other device gets his coach, weights, check-ins and week plan", (await settingsOf(B)).coach?.on && (await mine(B, 'weights')).length === 2 && (await mine(B, 'coach')).length >= 2, { s: await settingsOf(B), w: await mine(B, 'weights') })
  let t = await B.text()
  check("and Today there uses his coach's target", t.includes("Today's target") && t.includes('How much can I have?'), t.slice(0, 500))

  // Riley, on B: none of Alex's.
  await B.click('Settings'); await B.click('Sign out'); await wait(2000)
  await joinWithCode(B, 'riley', code)
  t = await B.text()
  check("Riley's Today has no coach", !t.includes("Today's target") && !t.includes('How much can I have?') && !t.includes('Log weight'))
  check("and none of Alex's weights, coach answers, check-ins or week plan are on her profile", (await mine(B, 'weights')).length === 0 && (await mine(B, 'coach')).length === 0 && !(await settingsOf(B)).coach, { w: await mine(B, 'weights'), c: await mine(B, 'coach'), s: await settingsOf(B) })
  await B.click('Settings'); await wait(500)
  check('her Settings offers "Set up your coach"', (await B.text()).includes('Set up your coach'))
  await B.shot('50-coach-other-profile')

  // Riley sets up her own coach and types a weight; Alex never gets them.
  await B.click('Set up your coach'); await wait(500)
  await pick(B, 'Your goal', 'Stay the same'); await pick(B, 'Units', 'kg')
  await B.fill('Height (cm)', '165'); await B.fill('Age', '35'); await pick(B, 'Sex', 'Female'); await B.fill('Your weight', '60'); await wait(700)
  await B.click('Start coaching'); await wait(3800); await B.sync(2500)
  await A.sync(2500)
  check("Riley's own coach is hers", (await settingsOf(B)).coach?.goal === 'maintain' && (await mine(B, 'weights')).length === 1)
  check("and Alex's device never gets Riley's weight or coach", (await mine(A, 'weights')).length === 2 && (await settingsOf(A)).coach.goal === 'lose' && !(await mine(A, 'weights')).some((x) => Math.abs(x.kg - 60) < 0.1))
  check('no weight is ever kept in settings (Health Connect weight is never saved)', !/weightKg|weighedAt|burned/.test(JSON.stringify([await settingsOf(A), await settingsOf(B)])))
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
if (problems.length) { fail++; console.log('FAIL  no errors in the page') }
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)

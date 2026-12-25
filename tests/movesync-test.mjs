// Moving from the old PIN app to Google sign-in, through the real screens and a private test Worker that already holds
// an old family (made-up people). Nobody loses anything: each person claims their old profile once with their old PIN.
import { startWorker } from './mf.mjs'
import { asksToSignIn, device, googleSignIn, quickAdd, wait, stopChrome, problems } from './sync-lib.mjs'
import { OLD, seedOldFamily } from './oldfamily.mjs'
const w = await startWorker(8799)
seedOldFamily(w)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 400)}`) }
const has = async (d, text) => (await d.text()).includes(text)
const put = (d, db, table, rows) => d.ev(`new Promise((res)=>{const q=indexedDB.open('${db}');q.onsuccess=()=>{const x=q.result;const t=x.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{x.close();res()}}})`)

try {
  // Alex's phone, as the old app left it: its old login, with Alex's profile open.
  const A = await device('A')
  await A.open(3000)
  await put(A, 'food-log-shared', 'device', [{ id: 'main', token: OLD.alexPhone, deviceId: 'd-alex', isMain: true, profileId: OLD.alex.id, opened: [OLD.alex.id], people: [{ id: OLD.alex.id, name: 'Alex', isMain: true }] }])
  await A.open(3000)
  let t = await A.text()
  check('after the update, the old app asks to sign in with Google, on the landing page', await asksToSignIn(A) && t.includes('Google'), t.slice(0, 300))
  check("the old login is kept only as proof for moving", (await A.device())?.oldToken === OLD.alexPhone && !(await A.device())?.token)
  await googleSignIn(A, { sub: 'g-alex', email: 'alex@example.com', name: 'Alex Miller' }); await wait(1500)
  t = await A.text()
  check('with old profiles waiting, it offers to move one', t.includes('Move your profile.') && t.includes('Alex') && t.includes('Riley') && t.includes('Drew'), t.slice(0, 500))
  check("this phone was in the old family, so it doesn't ask for the old family code", !t.includes('Old family code'))
  await A.shot('20-move-profile')
  await A.click('Alex', false); await wait(300)
  await A.fill('Old PIN', '0000'); await A.click('Move my profile'); await wait(1000)
  check('a wrong old PIN says so', await has(A, "That PIN isn't right"), (await A.text()).slice(0, 300))
  await A.fill('Old PIN', OLD.alex.pin); await A.click('Move my profile'); await wait(3500)
  t = await A.text()
  check('the right old PIN brings back his diary', t.includes('Your day') || t.includes('Today'), t.slice(0, 300))
  check('his data is the same as before: same place, same diary and targets', (await A.device()).profileId === OLD.alex.id && (await A.store(`food-log-profile-${OLD.alex.id}`, 'entries')).some((e) => e.id === 'e-alex') && (await A.store(`food-log-profile-${OLD.alex.id}`, 'settings')).some((s) => s.calories === 2100))
  check("and the family's foods", ((await A.store('food-log-shared', 'foods')) ?? []).some((f) => f.name === 'Old oats'))
  await A.click('Settings'); await wait(800)
  t = await A.text()
  check('he owns the old family now, with a join code, and no PIN anywhere', /^[A-Z]+-\d{4}$/.test((await A.ev(`document.querySelector('[aria-label="Join code"]')?.innerText`)) ?? '') && !/\bPIN\b/.test(t), t.slice(0, 600))
  await A.shot('21-moved-settings')
  await quickAdd(A, 'After the move', 99); await wait(3600); await A.sync(2000)

  // Riley, on a new computer that was never in the old family: she needs the old family code.
  const B = await device('B', 1280, 800)
  await B.open()
  await googleSignIn(B, { sub: 'g-riley', email: 'riley@example.com', name: 'Riley Miller' }); await wait(1000)
  t = await B.text()
  check('a device that was never in the old family asks for the old family code first', t.includes('Old family code') && !t.includes('Drew'), t.slice(0, 400))
  await B.fill('Old family code', 'WRONG-0000-CODE'); await B.click('Show the old profiles'); await wait(800)
  check('a wrong code says so', await has(B, "That code isn't right"))
  await B.fill('Old family code', OLD.code.toLowerCase()); await B.click('Show the old profiles'); await wait(800)
  t = await B.text()
  check("then it lists the old profiles not moved yet, and not Alex's", t.includes('Riley') && t.includes('Drew') && !/^Alex$/m.test(t), t.slice(0, 400))
  await B.click('Riley', false); await B.fill('Old PIN', OLD.riley.pin); await B.click('Move my profile'); await wait(3500)
  check('Riley gets her diary and her typed weight back', (await B.store(`food-log-profile-${OLD.riley.id}`, 'entries')).some((e) => e.id === 'e-riley') && (await B.store(`food-log-profile-${OLD.riley.id}`, 'weights')).some((x) => x.id === 'w-riley'))
  check("she's in the old family, not its owner, with the same foods", ((await B.store('food-log-shared', 'foods')) ?? []).some((f) => f.name === 'Old oats') && (await B.device()).family?.isOwner === false)
  check("and none of Alex's diary", !(await B.databases()).includes(`food-log-profile-${OLD.alex.id}`) && !(await has(B, 'After the move')))
  await B.shot('22-riley-moved')

  // Someone new joins the old family with Alex's join code.
  await A.click('Settings'); await wait(500)
  const code = await A.ev(`document.querySelector('[aria-label="Join code"]')?.innerText`)
  const C = await device('C')
  await C.open()
  await googleSignIn(C, { sub: 'g-new', email: 'new@example.com', name: 'New person' })
  await C.click("I'm new here"); await wait(300); await C.click('Join a family with a code'); await C.fill('Join code', code); await C.click('Join'); await wait(3000)
  check('someone new joins with the join code and sees the family foods, with an empty diary of their own', ((await C.store('food-log-shared', 'foods')) ?? []).some((f) => f.name === 'Old oats') && (await has(C, 'Your day')) && !(await has(C, 'After the move')))
  await A.sync(2000); await A.click('Settings'); await wait(800)
  t = await A.text()
  check('the owner sees all three', t.includes('Alex Miller') && t.includes('Riley Miller') && t.includes('New person'), t.slice(0, 700))
  check('no weight is ever kept in settings', !/weightKg|weighedAt|burned/.test(JSON.stringify(await A.store(`food-log-profile-${OLD.alex.id}`, 'settings'))))
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
if (problems.length) { fail++; console.log('FAIL  no errors in the page') }
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)

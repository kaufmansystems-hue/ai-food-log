// A coach's meal plans: who may read and write them, then planning, copying, logging and undoing through the real screens.
import { startWorker } from './mf.mjs'
import { googleToken } from './google.mjs'
import { device, wait, stopChrome, problems, googleSignIn } from './sync-lib.mjs'
const w = await startWorker(8799)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 600)}`) }
const call = async (path, token, body) => {
  const res = await fetch(w.url + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(token && { 'X-Device-Token': token }) }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, json: await res.json().catch(() => ({})) }
}
const ALEX = { sub: 'g-alex', email: 'alex@example.com', name: 'Alex Kay' }, NORA = { sub: 'g-nora', email: 'nora@example.com', name: 'Nora Green' }
const signIn = async (p) => (await call('/auth/google', null, { idToken: googleToken(p), deviceName: 'Phone' })).json
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const today = day(0), now = Date.now()
const salmon = { name: 'Salmon', grams: 150, calories: 312, protein: 30, carbs: 0, fat: 20 }
const mine = async (d, table) => (await d.store(`food-log-profile-${(await d.device()).profileId}`, table)) ?? []

try {
  // ---------- The Worker's rules ----------
  const coach = await signIn(ALEX), nora = await signIn(NORA), eve = await signIn({ sub: 'g-eve', email: 'eve@example.com', name: 'Eve' })
  await call('/family/create', coach.token, { name: 'Coach family' })
  await call('/coaching/accept', nora.token, { code: (await call('/coaching/invite', coach.token, {})).json.code })
  const id = (await call('/coaching/clients', coach.token, { today })).json.clients[0].id
  for (const [who, p, status] of [['nobody signed in', null, 401], ['a stranger', eve.token, 403], ['the client', nora.token, 403]]) {
    check(`${who}: no reading a plan as a coach`, (await call('/coaching/plan', p, { id, from: today, to: day(6) })).status === status)
    check(`${who}: no writing a plan`, (await call('/coaching/plan/save', p, { id, dates: [today], meals: { dinner: [salmon] } })).status === status)
  }
  const bad = async (body) => (await call('/coaching/plan/save', coach.token, { id, dates: [today], meals: {}, ...body })).status
  check('plans that make no sense are refused', (await Promise.all([bad({ meals: { dinner: [{ ...salmon, grams: 'x' }] } }), bad({ meals: { dinner: [{ ...salmon, calories: -5 }] } }), bad({ meals: { dinner: [{ ...salmon, name: '' }] } }), bad({ meals: { dinner: [null] } }), bad({ meals: null }), bad({ dates: [] }), bad({ dates: ['soon'] }), bad({ meals: { dinner: Array(31).fill(salmon) } })])).every((s) => s === 400))
  await call('/coaching/plan/save', coach.token, { id, dates: [today, day(1), day(30)], meals: { dinner: [{ ...salmon, foodId: 'coach-food', extra: 1 }], supper: [salmon] } })
  let r = await call('/me', nora.token)
  check('the client gets the days around now, with only what a planned food needs', JSON.stringify(r.json.coach.plans) === JSON.stringify({ [today]: { dinner: [salmon] }, [day(1)]: { dinner: [salmon] } }), r.json.coach)
  check("a plan puts nothing in the client's diary", !(await call('/sync/pull', nora.token, { screens: 3, since: { [nora.scope]: 0 } })).json.scopes[nora.scope].records.length)
  await call('/coaching/plan/save', coach.token, { id, dates: [today, day(1), day(30)], meals: { dinner: [] } })
  check('an empty plan clears the day', Object.keys((await call('/coaching/plan', coach.token, { id, from: today, to: day(60) })).json.plans).length === 0)
  await call('/coaching/targets', coach.token, { id, calories: 1800, protein: 140, carbs: 160, fat: 67 })
  await call('/sync/push', coach.token, { screens: 3, changes: [{ scope: coach.scope, table: 'meals', id: 'm1', value: { id: 'm1', name: 'Salmon plate', meal: 'dinner', createdAt: now, items: [{ ...salmon, foodId: 'coach-food' }, { name: 'Potatoes', grams: 200, calories: 174, protein: 4, carbs: 40, fat: 0.2 }] }, updatedAt: now, updatedBy: coach.scope }] })

  // ---------- The coach plans ----------
  const A = await device('A'), B = await device('B')
  await Promise.all([A.open(3000), B.open(3000)])
  await googleSignIn(A, ALEX); await googleSignIn(B, NORA)
  await A.click('Today'); await A.click('My clients'); await wait(900)
  await A.click('Open Nora Green'); await wait(1000)
  await A.click('Plan meals'); await wait(900)
  let t = await A.text()
  check('the plan starts empty, for today, with the client named', t.includes('Meal plan for Nora') && (t.match(/Nothing planned/g) ?? []).length === 4, t)
  await A.click('Add dinner'); await wait(400)
  await A.click('Salmon plate'); await wait(200)
  await A.shot('70-plan-meal')
  await A.click('Save for Nora'); await wait(900)
  t = await A.ev(`document.querySelector('[data-plan]').innerText`)
  check('a saved meal fills dinner, added up against the client\'s macros', t.includes('Saved dinner for Nora.') && t.includes('Potatoes, 200 g') && t.includes('486 of 1,800 kcal') && t.includes('34 of 140 g protein'), t)
  await A.shot('71-plan')
  check('the plan fits a phone', await A.ev(`(()=>{const e=document.querySelector('[data-plan]');return e.scrollWidth<=e.clientWidth})()`))
  await A.click('Copy to other days'); await wait(300)
  await A.ev(`[...document.querySelectorAll('button[aria-pressed="false"]')].find((b)=>b.textContent.trim()===new Date('${day(1)}T12:00').toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}))?.click()`); await wait(200)
  await A.click('Copy to 1 day'); await wait(900)
  r = await call('/coaching/plan', coach.token, { id, from: today, to: day(6) })
  check('copied to tomorrow, and no coach food ids are sent', r.json.plans[today]?.dinner.length === 2 && r.json.plans[day(1)]?.dinner.length === 2 && !JSON.stringify(r.json).includes('coach-food'), r.json)

  // ---------- The client logs ----------
  await B.click('Today'); await B.sync(2200)
  t = await B.text()
  check('the client sees the plan on Today, not yet in the diary', t.includes('Alex planned for today') && t.includes('Salmon, 150 g') && t.includes('1,800\nof 1,800 kcal'), t.slice(0, 900))
  await B.shot('72-client-plan')
  await B.click('Log dinner'); await wait(700)
  let e = await mine(B, 'entries')
  check('Log it adds the foods as dinner', e.length === 2 && e.every((x) => x.meal === 'dinner' && x.date === today) && (await B.text()).includes('Logged ✓'), e)
  await B.click('Undo'); await wait(600)
  check('Undo takes them out, and it can be logged again', (await mine(B, 'entries')).length === 0 && !(await B.text()).includes('Logged ✓'))
  await B.click('Change and log dinner'); await wait(400)
  await B.ev(`(()=>{const i=document.querySelector('[aria-label="Amount of Salmon in grams"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'100');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(200)
  await B.shot('73-client-change')
  await B.click('Log 2 foods'); await wait(3800); await B.sync(2000)
  e = await mine(B, 'entries')
  check('changed first, the diary has what was really eaten', e.find((x) => x.name === 'Salmon')?.calories === 208 && (await B.text()).includes('Logged ✓'), e)
  r = await call('/coaching/plan', coach.token, { id, from: today, to: today })
  check("and the coach's plan stays the same", r.json.plans[today].dinner[0].grams === 150)
  await B.click('Next day'); await wait(500)
  check("tomorrow's plan shows on tomorrow", (await B.text()).includes('Alex planned for this day'))

  await A.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }); await wait(400)
  check('the plan fits a computer', await A.ev(`(()=>{const e=document.querySelector('[data-plan]');return e.scrollWidth<=e.clientWidth})()`))
  await A.shot('75-plan-desk')
  await A.click('Back to Nora Green'); await wait(300); await A.sync(1500)
  t = await A.text()
  check('the coach sees it was logged from the plan', t.includes('from your plan') && t.includes('208 kcal'), t.slice(0, 900))

  await B.send('Page.navigate', { url: 'http://localhost:4178/?chat' }); await wait(2500)
  await B.click('Meal plan'); await wait(500)
  check('the plan opens from the chat too', (await B.text()).includes('Alex planned for today') && (await B.text()).includes('Logged ✓'))
  await B.shot('74-chat-plan')

  await call('/coaching/remove', coach.token, { id })
  { const d = w.db(); check('when it ends, the plans go', d.prepare('SELECT COUNT(*) AS n FROM coach_plans').get().n === 0); d.close() }
  await B.click('Close'); await B.sync(2500)
  check("and the client's app drops the plan but keeps the diary", !(await B.text()).includes('Meal plan') && (await mine(B, 'entries')).length === 2)
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 700)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
if (problems.length) { fail++; console.log('FAIL  no errors in the page') }
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)

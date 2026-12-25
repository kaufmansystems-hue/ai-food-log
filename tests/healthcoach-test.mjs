// Health coaches: first the Worker's rules on their own (who may see whom), then a coach and a client through the real screens.
import { startWorker } from './mf.mjs'
import { googleToken } from './google.mjs'
import { device, wait, stopChrome, problems, googleSignIn, startFamily } from './sync-lib.mjs'
// Only Alex may start families, as on the real Worker, so a client from outside must still get in with a coach's code.
const w = await startWorker(8799, { creators: 'alex@example.com' })
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 500)}`) }
const call = async (path, token, body, ip = '1.1.1.1') => {
  const res = await fetch(w.url + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...(token && { 'X-Device-Token': token }) }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, json: await res.json().catch(() => ({})) }
}
const signIn = async (id, name) => (await call('/auth/google', null, { idToken: googleToken({ sub: 'g-' + id, email: id + '@example.com', name }), deviceName: 'Phone' })).json
const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return local(d) }
const today = day(0)
const now = Date.now()
const put = (p, table, id, value) => call('/sync/push', p.token, { screens: 3, changes: [{ scope: p.scope, table, id, value: { id, ...value }, updatedAt: now, updatedBy: p.scope }] })
const entry = (name, date, calories, protein, extra = {}) => ({ name, date, meal: 'lunch', grams: 100, calories, protein, carbs: 10, fat: 5, createdAt: now, ...extra })
const settingsOf = async (p) => (await call('/sync/pull', p.token, { screens: 3, since: { [p.scope]: 0 } })).json.scopes[p.scope].records.find((r) => r.table === 'settings')?.value

try {
  // ---------- The Worker's rules ----------
  const coach = await signIn('alex', 'Alex Kay'), sam = await signIn('sam', 'Sam Rose'), eve = await signIn('eve', 'Eve'), mia = await signIn('mia', 'Mia')
  let r = await call('/coaching/invite', eve.token, {})
  check('someone in no family makes no codes', r.status === 403, r)
  await call('/family/create', coach.token, { name: 'Coach family' })
  r = await call('/coaching/invite', coach.token, {})
  const code = r.json.code
  check('a coach gets a code', /^COACH-[A-Z]+-\d{4}$/.test(code), r)
  for (const p of ['invite', 'look', 'accept', 'stop', 'share', 'remove', 'clients', 'client', 'targets']) check(`/coaching/${p} needs someone signed in`, (await call('/coaching/' + p, null, {})).status === 401)
  r = await call('/coaching/accept', coach.token, { code })
  check("a coach can't use their own code", r.json.code === 'own_code', r)
  r = await call('/coaching/look', sam.token, { code: code.toLowerCase().replaceAll('-', ' ') })
  check('a client sees whose code it is, however they type it', r.json.name === 'Alex Kay', r)
  r = await call('/coaching/clients', coach.token, { today })
  check('looking at a code shares nothing', r.json.clients.length === 0, r)
  r = await call('/coaching/accept', sam.token, { code })
  check('a client from outside gets in, on their own, with no join code', r.status === 200 && r.json.coach.name === 'Alex Kay' && r.json.family.members.length === 1 && !r.json.family.code, r)
  check("and can't open the app to others", (await call('/family/code', sam.token, {})).status === 403)
  r = await call('/coaching/accept', mia.token, { code })
  check('a code works once', r.json.code === 'bad_coach_code', r)
  const again = (await call('/coaching/invite', coach.token, {})).json.code
  check('one coach at a time', (await call('/coaching/accept', sam.token, { code: again })).json.code === 'has_coach')

  await put(coach, 'entries', 'c1', entry('Coach lunch', today, 999, 9))
  await put(coach, 'weights', 'cw', { at: now, date: today, kg: 90 })
  await put(coach, 'foods', 'x', {})
  await call('/sync/push', coach.token, { screens: 3, changes: [{ scope: 'shared', table: 'foods', id: 'f1', value: { id: 'f1', name: 'Family soup' }, updatedAt: now, updatedBy: coach.scope }] })
  await put(sam, 'settings', 'main', { calories: 2000, protein: 100, carbs: 200, fat: 80, usualBrands: [{ key: 'secret brand' }], coach: { on: false, age: 44 } })
  await put(sam, 'entries', 's1', entry('Eggs', today, 300, 20, { note: 'hidden' }))
  await put(sam, 'entries', 's2', entry('Rice', today, 200.4, 4.2))
  await put(sam, 'entries', 's3', entry('Soup', day(3), 400, 30))
  await put(sam, 'weights', 'w1', { at: now - 9 * 864e5, date: day(9), kg: 80 })
  await put(sam, 'fasting', 'fa', { kind: 'fast', start: now })
  r = await call('/coaching/clients', coach.token, { today })
  const c = r.json.clients[0]
  check("the coach's list has the client's day and own macros", r.json.clients.length === 1 && c.name === 'Sam Rose' && Math.abs(c.eaten.calories - 500.4) < 0.01 && c.targets.calories === 2000 && c.lastDate === today, r)
  r = await call('/coaching/client', coach.token, { id: c.id, date: today, today })
  check("the coach sees the client's food, days and weight", r.json.entries.length === 2 && r.json.days.length === 2 && r.json.weights[0].kg === 80, r)
  // How much of their weight the coach sees is up to the client.
  await put(sam, 'weights', 'w2', { at: Date.now() + 1000, date: today, kg: 78.5 })
  const seen = async () => (await call('/coaching/client', coach.token, { id: c.id, date: today, today })).json
  check('screens from before the choice share the weights, as they said', (await call('/me', sam.token)).json.coach.weight === 'all' && (await seen()).weightShare === 'all')
  const share = await call('/coaching/share', sam.token, { weight: 'change' })
  const moved = await seen()
  check('only the change: how far from the start, and never a weight', share.json.coach.weight === 'change' && moved.weightShare === 'change' && moved.weights.map((x) => x.kg).join() === '0,-1.5' && !/80|78\.5/.test(JSON.stringify(moved.weights.map((x) => x.kg))), moved.weights)
  // Body stats from a Bluetooth scale: only if the client picks that, and only the results.
  await put(sam, 'weights', 'w3', { at: Date.now() + 2000, date: today, kg: 74.5, ohms: 524 })
  await call('/sync/push', sam.token, { screens: 3, changes: [{ scope: sam.scope, table: 'settings', id: 'main', value: { ...(await settingsOf(sam)), body: { heightCm: 170, bornYear: new Date().getFullYear() - 43, sex: 'male' } }, updatedAt: Date.now(), updatedBy: sam.scope }] })
  const leaks = async (weight) => { await call('/coaching/share', sam.token, { weight }); return /ohms|stats|524|bornYear|heightCm|"male"/.test(JSON.stringify(await seen())) }
  check('showing the weight, the change or nothing never sends body stats', !(await leaks('all')) && !(await leaks('change')) && !(await leaks('none')))
  await call('/coaching/share', sam.token, { weight: 'body' })
  const whole = await seen()
  check('choosing body stats sends them, with the weight', whole.weightShare === 'body' && whole.weights.at(-1).kg === 74.5 && whole.weights.at(-1).stats.fat === 20.7 && !whole.weights[0].stats, whole.weights)
  check('but not the height, age, sex or raw reading behind them', !/ohms|524|bornYear|heightCm|"male"/.test(JSON.stringify(whole)), whole.weights)
  await call('/sync/push', sam.token, { screens: 3, changes: [{ scope: sam.scope, table: 'weights', id: 'w3', value: null, updatedAt: Date.now() + 1, updatedBy: sam.scope }] })
  await call('/coaching/share', sam.token, { weight: 'none' })
  const off = await seen()
  check('nothing: no weights at all', off.weightShare === 'none' && off.weights.length === 0, off)
  check("a coach can't change what a client shares", (await call('/coaching/share', coach.token, { weight: 'all' })).status === 200 && (await seen()).weightShare === 'none')
  check('a choice that makes no sense is refused', (await call('/coaching/share', sam.token, { weight: 'everything' })).status === 400)
  await call('/coaching/share', sam.token, { weight: 'all' })
  check('and back to showing it', (await seen()).weights[1].kg === 78.5)
  await put(sam, 'pills', 'p1', { kind: 'taken', pillId: 'x', date: today, name: 'Zinc gummies', micros: { zinc: 5 }, at: now })
  check('vitamin pills are saved as mine, and never reach the coach', (await call('/sync/pull', sam.token, { screens: 3, since: { [sam.scope]: 0 } })).json.scopes[sam.scope].records.some((x) => x.table === 'pills') && !/gummies/.test(JSON.stringify(await seen())))
  check('and nothing else about them', !/secret brand|hidden|age|sam@|fast/.test(JSON.stringify(r.json)), r)
  check('a past day works', (await call('/coaching/client', coach.token, { id: c.id, date: day(3), today })).json.entries[0].name === 'Soup')
  check('a nonsense day is refused', (await call('/coaching/client', coach.token, { id: c.id, date: "x' OR 1", today })).status === 400)

  for (const [who, p] of [['a stranger', eve], ['the client', sam]]) {
    check(`${who} can't see a client`, (await call('/coaching/client', p.token, { id: c.id, date: today, today })).status === 403)
    check(`${who} can't set a client's macros`, (await call('/coaching/targets', p.token, { id: c.id, calories: 1500, protein: 1, carbs: 1, fat: 1 })).status === 403)
    check(`${who} can't end it by its id`, (await call('/coaching/remove', p.token, { id: c.id })).status === 403)
    check(`${who} has no clients`, (await call('/coaching/clients', p.token, { today })).json.clients.length === 0)
  }
  check("the coach can't read the client's records through syncing", (await call('/sync/pull', coach.token, { screens: 3, since: { [sam.scope]: 0 } })).status === 403)
  check("or change the client's diary", (await call('/sync/push', coach.token, { screens: 3, changes: [{ scope: sam.scope, table: 'entries', id: 's1', value: null, updatedAt: now + 1 }] })).status === 403)
  check("the client can't read the coach's diary", (await call('/sync/pull', sam.token, { screens: 3, since: { [coach.scope]: 0 } })).status === 403)
  r = await call('/sync/pull', sam.token, { screens: 3, since: { shared: 0 } })
  check("or the coach's family foods", !JSON.stringify(r.json).includes('Family soup'), r)
  check("the client's answer about themselves never holds the coach's data", !/alex@|Coach lunch/.test(JSON.stringify((await call('/me', sam.token)).json)))

  check('macros that make no sense are refused', (await call('/coaching/targets', coach.token, { id: c.id, calories: 300, protein: 1, carbs: 1, fat: 1 })).json.code === 'bad_targets' && (await call('/coaching/targets', coach.token, { id: c.id, calories: 1800, protein: 'x', carbs: 1, fat: 1 })).status === 400)
  r = await call('/coaching/targets', coach.token, { id: c.id, calories: 1800, protein: 140, carbs: 160, fat: 67 })
  r = await call('/me', sam.token)
  check('the client gets the macros their coach set', r.json.coach.targets.calories === 1800, r)
  check("their own settings aren't touched meanwhile", (await settingsOf(sam)).calories === 2000)
  r = await call('/coaching/stop', sam.token, {})
  check('the client can stop sharing', r.json.coach === null, r)
  check('and the coach sees nothing from then on', (await call('/coaching/client', coach.token, { id: c.id, date: today, today })).status === 403 && (await call('/coaching/clients', coach.token, { today })).json.clients.length === 0)
  const kept = await settingsOf(sam)
  check('the client keeps those macros, and every other setting', kept.calories === 1800 && kept.protein === 140 && kept.usualBrands.length === 1 && kept.coach.age === 44, kept)
  // Mia never saved any settings, and her coach ends it.
  await call('/coaching/accept', mia.token, { code: again })
  const l = (await call('/coaching/clients', coach.token, { today })).json.clients[0]
  check('a client with no macros yet has none shown', l.targets === null && l.lastDate === null, l)
  await call('/coaching/targets', coach.token, { id: l.id, calories: 1600, protein: 110, carbs: 150, fat: 60 })
  r = await call('/coaching/remove', coach.token, { id: l.id })
  check('a coach can end it too, and the client keeps the macros', r.json.clients === 0 && (await settingsOf(mia)).calories === 1600, r)
  { const d = w.db(); d.prepare('UPDATE coach_invites SET expires_at = 1 WHERE used_at IS NULL').run(); d.close() }
  const old = (await call('/coaching/invite', coach.token, {})).json.code
  { const d = w.db(); d.prepare('UPDATE coach_invites SET expires_at = 1 WHERE used_at IS NULL').run(); d.close() }
  check('an old code stops working', (await call('/coaching/look', eve.token, { code: old })).json.code === 'bad_coach_code')
  for (let i = 0; i < 5; i++) r = await call('/coaching/look', eve.token, { code: 'COACH-NOPE-000' + i }, '9.9.9.9')
  r = await call('/coaching/look', eve.token, { code: 'COACH-NOPE-0009' }, '9.9.9.9')
  check('nobody can keep guessing codes', r.json.code === 'too_many_tries', r)
  { const d = w.db(); d.prepare('DELETE FROM tries').run(); d.close() }

  // ---------- The real screens ----------
  const A = await device('A'), B = await device('B')
  await A.open(3000)
  await googleSignIn(A, { sub: 'g-alex', email: 'alex@example.com', name: 'Alex Kay' })
  await A.click('Today')
  check('no My clients switch for someone who has none', !(await A.text()).includes('My clients'))
  await A.click('Settings'); await wait(500)
  // The database can't read the clients for a moment, and then can't write the "last seen" note.
  const sql = (q) => { const d = w.db(); d.exec('PRAGMA busy_timeout = 3000'); d.exec(q); d.close() }
  sql("ALTER TABLE coaching RENAME TO coaching_away")
  await A.click('Coach someone'); await wait(4500)
  check('a fault says what kind, with a way to try again', (await A.text()).includes('Internal error (database setup)') && (await A.text()).includes('Try again'), await A.text())
  await A.shot('59-try-again')
  sql('ALTER TABLE coaching_away RENAME TO coaching')
  sql("UPDATE sessions SET last_seen = 0; CREATE TRIGGER stuck BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'pretend fault'); END")
  await A.click('Try again'); await wait(1500)
  check("a last-seen note that can't be written stops nothing", !(await A.text()).includes('Something went wrong'), await A.text())
  sql('DROP TRIGGER stuck')
  check('an empty list says what to do', (await A.text()).includes('No clients yet'))
  await A.click('Invite a client'); await A.click('Make a code'); await wait(800)
  const typed = await A.ev(`document.querySelector('[aria-label="Client code"]').innerText`)
  await A.shot('60-invite')
  await A.click('Close')

  // A new client from outside the family, on their own phone.
  await B.open(3000)
  await googleSignIn(B, { sub: 'g-nora', email: 'nora@example.com', name: 'Nora Green' })
  await B.click("I have a health coach's code"); await wait(300)
  await B.fill("Coach's code", 'COACH-WRONG-1'); await B.click('Next'); await wait(700)
  check('a wrong code says so plainly', (await B.text()).includes("That code isn't right"), await B.text())
  await B.fill("Coach's code", typed); await B.click('Next'); await wait(900)
  let t = await B.text()
  check('before agreeing, the client sees who it is and what they will see', t.includes('Alex Kay wants to be your health coach') && t.includes('Your calories, macros and progress') && t.includes('Only show the change'), t)
  check('the client must choose about their weight first', await B.ev(`[...document.querySelectorAll('button')].find(b=>b.innerText==='First choose about your weight')?.disabled`))
  check('showing body stats is a choice of its own, and nothing is picked for them', t.includes('Show my weight and body stats') && !(await B.ev(`!!document.querySelector('[role=radio][aria-checked=true]')`)))
  await B.shot('61-agree')
  await B.click('Only show the change', false); await wait(200)
  await B.shot('61b-agree-picked')
  sql("CREATE TRIGGER full BEFORE UPDATE ON coach_invites BEGIN SELECT RAISE(ABORT, 'Your account has exceeded D1''s free tier daily row write limit.'); END")
  await B.click('Agree and connect'); await wait(900)
  check('at the daily limit, it says so and when to try again', (await B.text()).includes("The app's server has reached its limit for today") && /starts again at \d/.test(await B.text()), await B.text())
  { const d = w.db(); check('and the code is not used up', d.prepare('SELECT (SELECT COUNT(*) FROM coaching) AS n, (SELECT COUNT(*) FROM coach_invites WHERE used_at IS NOT NULL) AS u').get().n === 0); d.close() }
  await B.shot('58-limit')
  sql('DROP TRIGGER full')
  await B.click('Agree and connect'); await wait(2500)
  await B.click('Today'); await wait(500)
  await B.click('Quick add')
  await B.fill('Name', 'Chicken bowl'); await B.fill('Calories', '560'); await B.fill('Protein', '45'); await B.click('Log it'); await wait(500)
  await B.click('Log weight'); await wait(300)
  check('the weight box says what the coach sees', (await B.text()).includes('Your health coach, Alex Kay, sees only how much your weight changes, never your weight'))
  await B.fill('Weight (lb)', '180'); await B.click('Save weight'); await wait(3800); await B.sync(2000)
  await B.page('Health coach')
  check('Settings says who the coach is', (await B.text()).includes('Alex Kay is your health coach'), (await B.text()).slice(0, 800))

  await A.sync(2500)
  t = await A.text()
  check('the coach sees the new client and their day', t.includes('Nora Green') && /560/.test(t) && t.includes('Last logged at'), t)
  await A.shot('62-clients')
  await A.click('Open Nora Green'); await wait(1200)
  t = await A.text()
  check("the client's page shows whose it is and the food, and only the weight change", t.includes("You're viewing a client") && t.includes('Chicken bowl') && t.includes('Weight change') && !t.includes('180'), t)
  await B.shot('69-settings-choice')
  await B.click('Show my weight', false); await wait(900)
  await A.click('Back to my clients'); await wait(900); await A.click('Open Nora Green'); await wait(1200)
  check('the client can change it in Settings, and the coach then sees the weight', (await A.text()).includes('180 lb'), await A.text())
  await B.click("Don't show my weight", false); await wait(900)
  await A.click('Back to my clients'); await wait(900); await A.click('Open Nora Green'); await wait(1200)
  check('or hide it', (await A.text()).includes('Nora chose not to share their weight') && !(await A.text()).includes('180 lb'), await A.text())
  await A.click('Set macros'); await wait(300)
  await A.fill('Calories', '1800'); await A.fill('Protein (g)', '140'); await A.fill('Carbs (g)', '160'); await A.fill('Fat (g)', '20'); await wait(150)
  check("macros that don't add up are pointed out", (await A.text()).includes('add up to 1,380 calories, not 1,800'), await A.text())
  await A.fill('Fat (g)', '67'); await wait(150)
  await A.shot('63-macros')
  await A.click('Save for Nora'); await wait(1200)
  t = await A.text()
  check('saved, and shown at once', t.includes('Saved. Nora sees') && t.includes('of 1,800') && t.includes('These are the macros you set.'), t)
  await A.shot('64-client')
  check('the page fits a phone', await A.ev(`(()=>{const e=document.querySelector('[data-clients]');return e.scrollWidth<=e.clientWidth})()`))
  check("nothing about the client is saved on the coach's device", !(JSON.stringify([await A.store(`food-log-profile-${(await A.device()).profileId}`, 'entries'), await A.store(`food-log-profile-${(await A.device()).profileId}`, 'weights'), await A.device()])).includes('Chicken bowl') && (await A.databases()).filter((n) => n.startsWith('food-log-profile-')).length === 1)

  await B.sync(2500)
  await B.page('Daily targets')
  t = await B.text()
  check("the client's Settings show the coach's macros, not to be changed there", (await B.ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Calories (kcal)')).querySelector('input').disabled`)) && t.includes('Macros set by your coach, Alex'), t.slice(0, 600))
  await B.click('Today'); await wait(500)
  t = await B.text()
  check("and the client's Today uses them", t.includes('of 1,800') && t.includes('Macros set by your coach, Alex') && t.includes('1,240'), t.slice(0, 600))
  await B.shot('65-client-today')

  // The coach's own day is their own.
  await A.click('Back to my clients'); await wait(900)
  await A.click('My day'); await wait(500); await A.click('Today'); await wait(500)
  t = await A.text()
  check("the coach's own Today is their own, with the switch", t.includes('My clients') && t.includes('of 2,200') && !t.includes('Chicken bowl') && !t.includes('Macros set by'), t.slice(0, 600))
  await A.shot('66-coach-today')
  await A.click('My clients'); await wait(900)
  check('the switch opens the clients', (await A.text()).includes('Nora Green'))
  await A.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }); await wait(400)
  await A.click('Open Nora Green'); await wait(1000); await A.shot('67-client-desk')

  // The chat, for the client.
  await B.send('Page.navigate', { url: 'http://localhost:4178/?chat' }); await wait(2500)
  t = await B.text()
  check('the chat shows the coach set the macros, what is left, and Log weight', t.includes('Macros set by your coach, Alex') && t.includes('1,240') && t.includes('Log weight'), t)
  await B.shot('68-client-chat')
  await B.send('Page.navigate', { url: 'http://localhost:4178/' }); await wait(2500)

  await B.page('Health coach'); await B.click('Stop sharing'); await wait(300)
  await B.click('Stop sharing'); await wait(3000)
  t = await B.text()
  const offered = t
  await B.page('Daily targets')
  check('the client stops sharing and keeps the macros as their own', offered.includes("I have a coach's code") && (await B.ev(`(()=>{const i=[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Calories (kcal)')).querySelector('input');return !i.disabled&&i.value})()`)) === '1800', t.slice(0, 900))
  await A.sync(1500)
  check("the coach's open page says they stopped sharing", (await A.text()).includes("They aren't sharing with you now"), (await A.text()).slice(0, 400))
  check("and their data is gone from it", !(await A.text()).includes('Chicken bowl'))

} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 700)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
if (problems.length) { fail++; console.log('FAIL  no errors in the page') }
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)

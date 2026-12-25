// The coach, through the real screens with made-up people, weights and meals: Today with the coach off and on, setting up,
// typed weights, the week's calories, How much can I have?, the Fits? line, the weekly check-in, past check-ins,
// and every new screen at phone and desktop sizes.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, text, check, finish } = await openChrome(9436, S + '/shots-coach')
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1800)

const DB = 'food-log-profile-test'
const put = (db, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${db}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const clear = (...tables) => ev(`new Promise((res)=>{const q=indexedDB.open('${DB}');q.onsuccess=()=>{const d=q.result;const t=d.transaction(${JSON.stringify(tables)},'readwrite');${JSON.stringify(tables)}.forEach(n=>t.objectStore(n).clear());t.oncomplete=()=>{d.close();res()}}})`)
const all = (table, db = DB) => ev(`new Promise((res)=>{const q=indexedDB.open('${db}');q.onsuccess=()=>{const d=q.result;if(![...d.objectStoreNames].includes('${table}')){d.close();return res([])}const r=d.transaction('${table}').objectStore('${table}').getAll();r.onsuccess=()=>{d.close();res(r.result)}}})`)
const settings = async () => (await all('settings')).find((r) => r.id === 'main') ?? {}
const setSettings = async (patch) => put(DB, 'settings', [{ ...(await settings()), ...patch, id: 'main' }])
const reload = async (ms = 1500) => { await send('Page.reload'); await wait(ms) }
const has = async (words) => (await text()).includes(words)
const typeIn = (sel, value) => ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});if(!i)throw new Error('no box ${sel}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
const fill = (label, value) => ev(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}));const i=l?.querySelector('input');if(!i)throw new Error('no box ${label}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
const fits = async (what) => {
  const w = await ev('window.innerWidth')
  const sw = await ev(`Math.max(document.documentElement.scrollWidth, document.querySelector('main')?.scrollWidth ?? 0)`)
  check(`${what} fits at ${w} px with no sideways scroll`, sw <= w, `${sw} > ${w}`)
}
const pick = (group, label) => ev(`(()=>{const b=[...document.querySelectorAll('[aria-label=${JSON.stringify(group)}] button')].find(b=>b.innerText.trim().startsWith(${JSON.stringify(label)}));if(!b)throw new Error('no choice ${label} in ${group}');b.click();return true})()`)
const bars = () => ev(`[...document.querySelectorAll('[aria-label="Days of the week"] button')].map(b=>({label:b.getAttribute('aria-label'),kind:b.querySelector('[data-kind]').dataset.kind}))`)
const calOf = (label) => Number(label.match(/: ([\d,]+) calories/)[1].replace(/,/g, ''))

const H = 3_600_000, D = 24 * H
const now0 = Date.now()
const pad = (n) => String(n).padStart(2, '0')
const ymd = (at) => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const TODAY = ymd(now0)
const dow = new Date(now0).getDay()
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const entry = (id, date, name, calories, p = 30, c = 50, f = 20, extra = {}) => ({ id, date, time: '12:00', meal: 'lunch', name, grams: 300, calories, protein: p, carbs: c, fat: f, createdAt: new Date(`${date}T12:00`).getTime(), ...extra })
const food = (id, name, per) => ({ id, name, per100g: per, defaultServingGrams: 100, source: 'user', shared: true })
const kcal = (t) => t.protein * 4 + t.carbs * 4 + t.fat * 9

try {
  await clear('entries', 'fasting', 'weights', 'coach', 'settings')
  await put('food-log-shared', 'foods', [food('c-chk', 'Chicken breast, cooked', { calories: 165, protein: 31, carbs: 0, fat: 3.6 }), food('c-rice', 'White rice, cooked', { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 }), { ...food('c-egg', 'Egg, boiled', { calories: 155, protein: 13, carbs: 1.1, fat: 11 }), servings: [{ label: '1 large egg', grams: 50 }] }])
  await reload()

  // ---------- Coach off: Today exactly as before ----------
  let t = await text()
  check('coach off: Today has no coach pieces', !t.includes('How much can I have?') && !t.includes('Coach check-in') && !t.includes("Today's target") && !t.includes('Log weight'), t.slice(0, 600))
  check('coach off: the calories card uses my own target', t.includes('of 2,200'))
  await shot('01-today-coach-off')

  // ---------- Set up your coach ----------
  await click('Settings'); await click('Weekly coach'); await wait(500)
  check('Settings has a Coach page: Set up your coach', (await has('Weekly coach')) && (await has('Set up your coach')))
  await click('Set up your coach'); await wait(600)
  t = await text()
  check('Setup: goal, pace, about you, eating style, check-in day', ['Your goal', 'Lose fat', 'Stay the same', 'Build muscle', 'Eat more again', 'How fast?', 'Gentle 0.5 lb/wk', 'Steady 1 lb/wk', 'Faster 1.5 lb/wk', 'About you', 'How you like to eat', 'Balanced', 'High protein', 'Low carb', 'Keto', 'Low fat', 'Plant-based', 'Check-in day'].every((x) => t.includes(x)), t.slice(0, 800))
  await pick('Your goal', 'Build muscle'); await wait(200)
  check('Build muscle: Gentle 0.25 or Steady 0.5', (await has('Gentle 0.25 lb/wk')) && (await has('Steady 0.5 lb/wk')) && !(await has('Faster')))
  await pick('Your goal', 'Stay the same'); await wait(200)
  check('Stay the same: no pace question', !(await has('How fast?')))
  await pick('Your goal', 'Lose fat'); await pick('How fast?', 'Steady')
  await fill('Height (ft)', '5'); await fill('Height (in)', '10'); await fill('Age', '40')
  await pick('Sex', 'Male'); await pick('How active', 'Some walking')
  check('with no weight yet, it asks for one', await has('Your weight (lb)'))
  await fill('Your weight', '200'); await pick('How you like to eat', 'Balanced')
  await pick('Check-in day', DAYS[(dow + 3) % 7].slice(0, 3)); await wait(700)
  const kg = 200 / 2.20462
  const burn = Math.round((10 * kg + 6.25 * 178 - 5 * 40 + 5) * 1.375)
  const want = Math.round((burn - 500) / 10) * 10
  const shownCal = Number((await ev(`document.querySelector('[aria-label="Starting calories"]').innerText`)).replace(/\D/g, ''))
  check('starting targets: burn − 1 lb × 500, rounded to 10', shownCal === want, `${shownCal} vs ${want}`)
  check('and says it is a starting estimate', await has('An estimate to start. After a few weekly check-ins the coach learns what your body actually burns.'))
  check('"Prefer your own numbers?"', await has('Prefer your own numbers?'))
  await fits('Setup'); await shot('02-setup')
  await click('Start coaching'); await wait(900)
  let s = await settings()
  check('the coach is on, with the starting targets', s.coach?.on && s.coach.goal === 'lose' && s.coach.pace === 1 && s.calories === want && Math.abs(kcal(s) - s.calories) <= 10, s)
  check('my typed weight is saved as my own private weight', (await all('weights')).length === 1 && Math.abs((await all('weights'))[0].kg - kg) < 0.05)
  const started = (await all('coach')).filter((r) => r.kind === 'checkin')
  check('Past check-ins: Started', started.length === 1 && started[0].started && !JSON.stringify(started).match(/kg|weight/i), started)
  check('Settings shows the plan with Change', (await has('Lose fat · 1 lb a week')) && (await has('Change')))

  // ---------- Today with the coach on ----------
  await click('Today'); await wait(700)
  t = await text()
  check("Today's calories card uses today's number from the week's budget, with a link", t.includes("Today's target") && t.includes(`of ${want.toLocaleString('en-US')}`), t.slice(0, 700))
  await click('More options'); const menu = await ev(`document.querySelector('[role=menu]').innerText`); await ev(`document.querySelector('[data-menu-outside]').click()`); await wait(300)
  check('How much can I have? and Log weight are under the three dots', menu.includes('How much can I have?') && menu.includes('Log weight'), menu)
  check('no check-in card before its day', !t.includes('check-in'))
  await click('Settings'); check('Settings says which day the check-in is', new RegExp(`check-in on ${DAYS[(dow + 3) % 7]}`).test(await text()), (await text()).match(/[^\n]*check-in[^\n]*/)?.[0]); await click('Today')
  await fits('Today with the coach'); await shot('03-today-coach-on')

  // ---------- Log weight ----------
  await click('Log weight'); await wait(400)
  check('Log weight says it stays private', await has('Private to you, like your diary. Never shown to anyone else, and never sent to the AI.'))
  await fill('Weight (lb)', '199.4'); await click('Save weight'); await wait(600)
  check('a typed weight is saved', (await all('weights')).length === 2)

  // ---------- This week's calories ----------
  await click(`Today's target ${want.toLocaleString('en-US')}`); await wait(700)
  t = await text()
  check("This week's calories: the week budget is the daily target × 7", (await ev(`document.querySelector('[aria-label="Week budget"]').innerText`)).replace(/\D/g, '') === String(want * 7))
  let b = await bars()
  const sum = (list) => list.reduce((s2, x) => s2 + calOf(x.label), 0)
  check('the week adds up', sum(b) === want * 7, [sum(b), want * 7, b.map((x) => x.label)])
  check('days before today are done (the week began on the check-in day, 4 days ago)', b.filter((x) => x.kind === 'done').length === 4, b)
  await fits("This week's calories"); await shot('04-budget')
  // Make the last day of the week bigger.
  await ev(`[...document.querySelectorAll('[aria-label="Days of the week"] button')].at(-1).click()`); await wait(200)
  await click(`Bigger ${ymd(now0 + 2 * D)}`); await click(`Bigger ${ymd(now0 + 2 * D)}`); await wait(600)
  b = await bars()
  check('a bigger day: +200 over a normal day, amber, and the other days share it', b.at(-1).kind === 'big' && calOf(b.at(-1).label) === want + 200 && calOf(b[4].label) === want - 100 && calOf(b[5].label) === want - 100 && sum(b) === want * 7, b.map((x) => x.label))
  check('it says so', await has('+200 over a normal day'))
  check('the plan is saved privately', (await all('coach')).some((r) => r.kind === 'week' && Object.values(r.extra).includes(200)))
  await shot('05-budget-bigger')
  for (let i = 0; i < 40; i++) { if (await ev(`document.querySelector('[aria-label="Bigger ${ymd(now0 + 2 * D)}"]').disabled`)) break; await click(`Bigger ${ymd(now0 + 2 * D)}`); await wait(150) }
  b = await bars()
  check("no day goes below the floor, and it says when a day can't move further", b.filter((x) => x.kind !== 'done').every((x) => calOf(x.label) >= 1500) && (await has("Other days can't go below 1,500")), b.map((x) => x.label))
  check('the week still adds up at the floor', sum(b) === want * 7, sum(b))
  await click('Reset to even days'); await wait(500)
  b = await bars()
  check('Reset to even days', b.every((x) => x.kind !== 'big') && sum(b) === want * 7)
  check('keep protein the same is on by default', (await ev(`document.querySelector('[aria-label="Keep protein the same every day"]').getAttribute('aria-checked')`)) === 'true')
  check('fast days: leave their calories out by default', (await ev(`document.querySelector('[aria-label="Fast days"] button[aria-pressed=true]').innerText`)) === 'Leave their calories out')
  await click('Done'); await wait(400)

  // ---------- The Fits? line on a food's amount box ----------
  await typeIn('input[aria-label="What did you eat?"]', 'white rice')
  await wait(1200)
  const opened = await ev(`(()=>{const b=[...document.querySelectorAll('[aria-label="Matching foods"] button')].find(b=>b.innerText.includes('White rice'));if(!b)return false;b.click();return true})()`)
  await wait(700)
  t = await text()
  check("every food's amount box: \"Fits? … fills your …\"", opened && /Fits\? \d+ g fills your (carbs|calories|protein|fat)/.test(t), t.match(/Fits\?[^\n]*/)?.[0] ?? opened)
  await shot('07-fits-line')
  await ev(`document.querySelector('[role=dialog] [aria-label="Close"], [aria-label="Close"]')?.click()`); await reload()

  // ---------- How much can I have? ----------
  await click('How much can I have?'); await wait(500)
  await typeIn('main input', 'chicken'); await wait(1200)
  await ev(`[...document.querySelectorAll('main button')].find(b=>b.innerText.includes('Chicken breast, cooked')).click()`); await wait(600)
  const leftCal = want - 0, leftP = s.protein, leftF = s.fat
  t = await text()
  check('How much can I have?: the food, and what is left today', t.includes('Chicken breast, cooked') && t.includes('Per 100 g: 165 cal') && /left today/i.test(t), t.slice(0, 500))
  const g = Math.floor(((leftP / 31) * 100) / 5) * 5
  check('fit to protein: the amount, rounded down to 5 g', (await ev(`document.querySelector('[aria-label="You can have"]').innerText`)) === `${g} g`, [await ev(`document.querySelector('[aria-label="You can have"]')?.innerText`), g])
  check('with ounces, as I use lb', t.includes(`About ${(g / 28.35).toFixed(1)} oz`))
  await shot('06-solver-protein')
  await pick('Fit it to my', 'Carbs'); await wait(300)
  check('a food with none of it: says so', await has('Chicken breast has no carbs. Fit it to something else.'))
  await pick('Fit it to my', 'Fat'); await wait(300)
  const over = await ev(`[...document.querySelectorAll('[data-over=yes]')].map(x=>[x.innerText,getComputedStyle(x).color])`)
  check('going past what is left shows "over" in red', over.length > 0 && over.every(([w, col]) => w.endsWith('over') && col === 'rgb(179, 38, 30)'), over)
  await pick('Fit it to my', 'Calories'); await wait(300)
  const gc = Math.floor(((leftCal / 165) * 100) / 5) * 5
  check('fit to calories', (await ev(`document.querySelector('[aria-label="You can have"]').innerText`)) === `${gc} g`)
  await fits('How much can I have?')
  await pick('Fit it to my', 'Protein'); await wait(200)
  await click(`Log ${g} g`); await wait(800)
  const logged = (await all('entries')).find((e) => e.name.startsWith('Chicken breast'))
  check('"Log 150 g" logs it like any other entry', logged && logged.grams === g && logged.date === TODAY, logged)
  // Pieces
  await click('How much can I have?'); await wait(400)
  await typeIn('main input', 'egg'); await wait(1200)
  await ev(`[...document.querySelectorAll('main button')].find(b=>b.innerText.includes('Egg, boiled')).click()`); await wait(500)
  await pick('Fit it to my', 'Calories'); await wait(300)
  check('whole pieces when the food has a piece size', /\d+ × large egg/.test(await text()), (await text()).match(/About[^\n]*/)?.[0])
  await click('Back to Back'); await wait(400)

  // ---------- The weekly check-in ----------
  // Made-up: 5 weeks of weights losing 0.5 lb a week from 200 lb, and 3 weeks of meals at 2,100 a day.
  await clear('entries', 'weights', 'coach')
  const weights = Array.from({ length: 35 }, (_, i) => ({ id: `w${i}`, at: now0 - (35 - i) * D + 7 * H, date: ymd(now0 - (35 - i) * D), kg: (200 - (0.5 / 7) * i) / 2.20462 }))
  const meals = Array.from({ length: 21 }, (_, i) => entry(`m${i}`, ymd(now0 - (21 - i) * D), 'Dinner', 2100))
  await put(DB, 'weights', weights); await put(DB, 'entries', meals)
  const T = { calories: 2100, protein: 180, carbs: 200, fat: 70 }
  await setSettings({ ...T, coach: { ...(await settings()).coach, checkInDay: dow, startedOn: ymd(now0 - 30 * D) } })
  await reload(); await wait(500)
  t = await text()
  check('on check-in day, Today says it is time for the check-in', t.includes('Time for your check-in'))
  await click('Progress'); await wait(800)
  check('and Progress shows the check-in card too', await has('Time for your check-in'))
  await click('Time for your check-in'); await wait(900)
  t = await text()
  check('the check-in: did you log everything?', t.includes('Did you log everything you ate?') && t.includes('Every day') && t.includes('Most days') && t.includes('Not really'))
  check('the app saw food on 7 of 7 days', t.includes('The app saw food logged on 7 of 7 days.'))
  check('the weight trend card: losing about 0.5 lb a week, the goal, and the average eaten', /Losing\s*0\.[45] lb a week/.test(t) && /Your goal\s*1\.0 lb a week/.test(t) && t.includes('Average eaten: 2,100 calories a day (target 2,100)'), t.match(/Weight trend[\s\S]{0,300}/)?.[0])
  check('with dots, a trend line and the goal pace', (await ev(`document.querySelectorAll('svg[aria-label^="Weight trend"] circle').length`)) >= 20 && (await ev(`!!document.querySelector('svg[aria-label^="Weight trend"] polyline') && !!document.querySelector('svg[aria-label^="Weight trend"] line[stroke-dasharray]')`)))
  await click('Most days'); await wait(500)
  t = await text()
  check('"Most days": targets stay the same, and it says why', t.includes('Targets stay the same this week') && t.includes('A few days were missing') && t.includes('OK') && !t.includes('Use my new targets'))
  await click('Every day'); await wait(600)
  t = await text()
  check('"Every day", losing slower than the goal: calories down 150', t.includes('Calories down 150') && t.includes('losing a little slower than your goal') && t.includes('Use my new targets') && t.includes('Keep my targets this week'), t.match(/THE COACH SAYS[\s\S]{0,400}/i)?.[0])
  check('the four new targets, with the change on each', /Calories\s*1,950\s*−150/.test(t) && /Protein\s*180 g\s*same/.test(t) && /Carbs\s*163 g\s*−37/.test(t) && /Fat\s*70 g\s*same/.test(t), await ev(`document.querySelector('[aria-label=Targets]')?.innerText`))
  check('it says where the weight came from', t.includes('Weights you type in stay private to you, like your diary.'))
  await fits('Check-in'); await shot('08-checkin')
  await click('Use my new targets'); await wait(800)
  s = await settings()
  check('"Use my new targets" saves them', s.calories === 1950 && s.protein === 180 && s.carbs === 163 && s.fat === 70, s)
  const hist = (await all('coach')).filter((r) => r.kind === 'checkin')
  check('the check-in is kept: date, change, reason and targets', hist.length === 1 && hist[0].date === TODAY && hist[0].change === -150 && hist[0].reason && hist[0].after.calories === 1950, hist)
  check('history never holds a weight or a burn estimate', !/kg|weight|burn|rate/i.test(JSON.stringify(hist.map(({ id, updatedAt, updatedBy, ...rest }) => rest))), hist)
  check('the check-in is no longer waiting', !(await has('Time for your check-in')))
  // Past check-ins
  await click('Settings'); await click('Weekly coach'); await click('Past check-ins'); await wait(800)
  t = await text()
  check('Past check-ins: the change chip, the reason and the targets after', t.includes('−150 cal') && t.includes('Targets after: 1,950 · P 180 · C 163 · F 70') && t.includes('History keeps the changes and reasons only, never your weight.'))
  check('your body burns about X a day, worked out here and not saved', /Your body burns about\s*2,3\d\d a day/.test(t) && t.includes('Worked out on this phone from your trend and logs. Not saved.'), t.match(/Your body burns about[^\n]*\n[^\n]*/)?.[0])
  await fits('Past check-ins'); await shot('09-history')

  // ---------- Fewer than 2 weeks of weights ----------
  await clear('weights', 'coach')
  await put(DB, 'weights', weights.slice(-8))
  await reload(); await click('Time for your check-in'); await wait(800); await click('Every day'); await wait(500)
  check('fewer than 2 weeks of weights: targets stay, and it says why', (await has('Targets stay the same this week')) && (await has('two weeks of weigh-ins')))
  await click('OK'); await wait(500)

  // ---------- Turning it off ----------
  await click('Settings'); await click('Weekly coach'); await click('Change'); await wait(500)
  await click('Turn the coach off'); await wait(600)
  s = await settings()
  check('turning the coach off keeps the targets and the history', s.coach && !s.coach.on && s.calories === 1950 && (await all('coach')).length >= 1)
  await click('Today'); await wait(500)
  t = await text()
  check('coach off again: Today is as before', !t.includes('How much can I have?') && !t.includes("Today's target") && t.includes('of 1,950'))

  // ---------- Desktop ----------
  await setSettings({ coach: { ...s.coach, on: true } })
  await send('Emulation.setDeviceMetricsOverride', DESKTOP); await reload(1500)
  await fits('Today with the coach on a computer'); await shot('10-desk-today')
  await click('How much can I have?'); await wait(500); await fits('How much can I have? on a computer'); await shot('11-desk-solver')
  await click('Back to Back'); await wait(400)
  await click("Today's target", false); await wait(600); await fits("This week's calories on a computer"); await shot('12-desk-budget')
  await click('Settings'); await click('Weekly coach'); await click('Change'); await wait(500); await fits('Setup on a computer'); await shot('13-desk-setup')
  await click('Settings'); await click('Weekly coach'); await click('Past check-ins'); await wait(500); await fits('Past check-ins on a computer'); await shot('14-desk-history')
  await click('Back to Settings'); await wait(400); await click('Today'); await click('Progress'); await wait(500)
  await click('More options'); await click('Check in now'); await wait(800); await fits('Check-in on a computer'); await shot('15-desk-checkin')
  await click('See past check-ins', false); await wait(500)
  check('from the check-in, Back on Past check-ins goes back to the check-in', await ev(`!!document.querySelector('[aria-label="Back to Check-in"]')`))
} catch (e) {
  check('STOPPED', false, e.message)
}
finish()

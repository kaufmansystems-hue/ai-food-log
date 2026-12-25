// The Fasting tab with the guide, through the real screens with made-up data: the new bottom bar and the Settings gear,
// Now · Plans · Guide, the plans and "Use this plan", how do you feel and the salt note, electrolyte logs,
// the guide search, every guide page, Break your fast, Fat fasting, Eating and the food dots, the Prepare ticks,
// and every new screen at phone and desktop sizes.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, text, check, finish } = await openChrome(9434, S + '/shots-guide')
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1800)

const DB = 'food-log-profile-test'
const put = (db, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${db}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const clear = (...tables) => ev(`new Promise((res)=>{const q=indexedDB.open('${DB}');q.onsuccess=()=>{const d=q.result;const t=d.transaction(${JSON.stringify(tables)},'readwrite');${JSON.stringify(tables)}.forEach(n=>t.objectStore(n).clear());t.oncomplete=()=>{d.close();res()}}})`)
const all = (table, db = DB) => ev(`new Promise((res)=>{const q=indexedDB.open('${db}');q.onsuccess=()=>{const d=q.result;const r=d.transaction('${table}').objectStore('${table}').getAll();r.onsuccess=()=>{d.close();res(r.result)}}})`)
const settings = async () => (await all('settings')).find((r) => r.id === 'main') ?? {}
const setSettings = async (patch) => put(DB, 'settings', [{ calories: 2200, protein: 150, carbs: 220, fat: 70, ...(await settings()), ...patch, id: 'main' }])
const fasts = async () => (await all('fasting')).filter((r) => r.kind === 'fast' && !r.removed).sort((a, b) => a.start - b.start)
const reload = async (ms = 1500) => { await send('Page.reload'); await wait(ms) }
const has = async (words) => (await text()).includes(words)
const aria = (sel, attr) => ev(`document.querySelector(${JSON.stringify(sel)})?.getAttribute(${JSON.stringify(attr)})`)
const fits = async (what) => {
  const w = await ev('window.innerWidth')
  const sw = await ev(`Math.max(document.documentElement.scrollWidth, document.querySelector('main')?.scrollWidth ?? 0)`)
  check(`${what} fits at ${w} px with no sideways scroll`, sw <= w, `${sw} > ${w}`)
}
const typeIn = (sel, value) => ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
const count = (label) => ev(`document.querySelector('[aria-label="Electrolytes: log ${label}"] [data-count]')?.innerText`)

const H = 3_600_000
const now0 = Date.now()
const day = (at) => new Date(at).toLocaleDateString('en-CA')
const hhmm = (at) => new Date(at).toTimeString().slice(0, 5)
const TODAY = day(now0)
/** A moment earlier today: never before midnight, so it stays today's food however late the test runs. */
const earlierToday = Math.max(new Date(now0).setHours(0, 5, 0, 0), now0 - H)
const entry = (id, at, name, calories, fat, extra = {}) => ({ id, date: day(at), time: hhmm(at), meal: 'lunch', name, grams: 100, calories, protein: 5, carbs: 5, fat, createdAt: at, ...extra })
const food = (id, name, kcal, fat = 1) => ({ id, name, per100g: { calories: kcal, protein: 5, carbs: 5, fat }, defaultServingGrams: 100, source: 'user', shared: true })
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** The Sunday a week begins on, plus some days. */
const sundayOf = (at, plus = 0) => { const d = new Date(at); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - d.getDay() + plus); return ymd(d) }

try {
  await clear('entries', 'fasting')
  await put('food-log-shared', 'foods', [food('g-psy', 'Psyllium husk', 200, 0.5), food('g-chk', 'Chicken breast, roasted', 165, 3.6), food('g-broc', 'Broccoli, cooked', 35, 0.4), food('g-ched', 'Cheddar cheese', 400, 33), food('g-bread', 'White bread', 265, 3), food('g-mys', 'Mystery mix', 300, 10), food('g-spin', 'Spinach, raw', 23, 0.4)])
  await reload()

  // ---------- Part 1: the bottom bar and the Settings gear ----------
  const bar = await ev(`[...document.querySelector('nav').querySelectorAll('button')].map(b=>b.innerText.trim()||b.getAttribute('aria-label'))`)
  check('the phone bar is Today, Fasting, Log, Progress, My foods', JSON.stringify(bar) === JSON.stringify(['Today', 'Fasting', 'Log', 'Progress', 'My foods']), bar)
  check('Settings is no longer on the bar', !bar.includes('Settings'))
  await click('Today'); await wait(300)
  check('Today has a gear labeled Settings at the top right', (await ev(`!!document.querySelector('main [aria-label="Settings"]')`)) === true)
  await shot('01-today-gear')
  await click('Settings'); await wait(600)
  check('the gear opens the same Settings screen', (await has('Daily targets')) && (await has('Fasting')), (await text()).slice(0, 200))
  await click('Today'); await click('Fasting'); await wait(700)
  check('Fasting on the bar opens on Now', (await aria('[role=tab][aria-selected=true]', 'aria-selected')) === 'true' && (await ev(`document.querySelector('[role=tab][aria-selected=true]').innerText`)) === 'Now')
  check('the three sections: Now, Plans, Guide', JSON.stringify(await ev(`[...document.querySelectorAll('[aria-label="Fasting sections"] [role=tab]')].map(b=>b.innerText)`)) === '["Now","Plans","Guide"]')
  await fits('Now, not fasting')
  await shot('02-now-not-fasting')

  // ---------- Part 4: Plans ----------
  await click('Plans'); await wait(500)
  let t = await text()
  check('Plans: filter chips', ['All', 'Starter', 'Intermittent', 'Extended'].every((x) => t.includes(x)))
  check('Plans: six cards with name, how and tag', ['12:12 starter', '24 hours, 3× a week', '36 hours, 3× a week', '42 hours, 3× a week', '48 hours, 2× a week', '72 hours, once a week'].every((x) => t.includes(x)) && t.includes('Dinner to breakfast two days later. Fast all of Mon, Wed and Fri.'), t.slice(0, 600))
  check('a legend above the cards', t.includes('Meal') && t.includes('Fasting') && t.includes('Each day: breakfast, lunch, dinner'))
  const grid = await ev(`[...document.querySelector('[aria-label="36 hours, 3× a week: week grid"]').querySelectorAll('[data-meal]')].map(x=>x.dataset.meal).join('')`)
  check('each card has a week grid of 7 days × 3 meals from its pattern, Sunday first', grid === 'eeefffeeefffeeefffeee', grid)
  check('the grid reads S M T W T F S', (await ev(`[...document.querySelector('[aria-label="36 hours, 3× a week: week grid"]').children].map(c=>c.firstChild.innerText).join('')`)) === 'SMTWTFS')
  check('longer fasts card', t.includes('Longer fasts') && ['66 h + 48 h', '84 h', '120 h', '7 day', '14 day'].every((x) => t.includes(x)))
  await fits('Plans'); await shot('03-plans')
  await click('Extended'); await wait(300)
  check('the Extended filter shows only extended plans', (await ev(`document.querySelectorAll('[aria-label="Plans"] > li').length`)) === 2)
  await click('All'); await wait(300)

  // Use this plan: the week planner, from next Monday.
  const thisSun = sundayOf(now0)
  await click('Use this plan: 36 hours, 3× a week'); await wait(900)
  t = await text()
  check('"Use this plan" opens the week planner on next week, from Sunday', t.includes('Coming week') && t.includes('3 fasts planned, 108 hours'), t.slice(0, 400))
  const rows = await ev(`[...document.querySelectorAll('[aria-label="Days of the week"] > li')].map(l=>l.innerText.replace(/\\s+/g,' '))`)
  check('with the right days: 36-hour fasts on Mon, Wed and Fri, in a week from Sunday', rows.length === 7 && rows[0].startsWith('Sun') && [1, 3, 5].every((i) => rows[i].includes('36-hour fast')) && [0, 2, 4, 6].every((i) => rows[i].includes('Eating day')), rows)
  check('the plan is saved as a new plan id', (await settings()).fastPlan === '3x36')
  check('this week is kept as it was', (await all('fasting')).some((r) => r.kind === 'week' && r.monday === thisSun))
  await shot('04-planner-from-plan')
  // A week changed by hand before weeks began on Sunday was saved from its Monday. Its changes still show.
  const oldMon = sundayOf(now0, 15)
  // Monday 8 pm for 20 hours: a fast for Tuesday.
  await put(DB, 'fasting', [{ id: `week-${oldMon}`, kind: 'week', monday: oldMon, fasts: [{ id: 'old-hand', start: `${oldMon}T20:00`, hours: 20, type: '20:4' }] }])
  await reload(); await click('Fasting'); await wait(500)
  await click('Week plan', false); await click('Next week'); await click('Next week'); await wait(700)
  const oldRows = await ev(`[...document.querySelectorAll('[aria-label="Days of the week"] > li')].map(l=>l.innerText.replace(/\\s+/g,' '))`)
  check('a week saved the old way, from Monday, still shows its changes in the Sunday week', oldRows[0].includes('Eating day') && oldRows[2].includes('20:4') && !oldRows.some((r) => r.includes('36-hour fast')), oldRows)
  await clear('fasting'); await setSettings({ fastPlan: '3x36' }); await reload()
  await click('Fasting'); await click('Plans'); await wait(400)
  check("the current plan's card says so instead of the button", (await has('Your plan this week')) && !(await ev(`!!document.querySelector('[aria-label="Use this plan: 36 hours, 3× a week"]')`)))
  // Older saved ids still load.
  await setSettings({ fastPlan: '3x24' }); await reload(); await click('Fasting'); await click('Plans'); await wait(400)
  const planInMenu = async (words) => { await click('More options'); const ok = await ev(`[...document.querySelectorAll('[role=menuitem]')].some(b=>b.innerText.includes(${JSON.stringify(words)}))`); await ev(`document.querySelector('[data-menu-outside]').click()`); await wait(300); return ok }
  check('an older saved plan (3 × 24 h) still loads and shows as current', (await planInMenu('3 × 24 h')) && (await has('Your plan this week')) && !(await ev(`!!document.querySelector('[aria-label="Use this plan: 24 hours, 3× a week"]')`)), (await text()).slice(0, 300))
  await setSettings({ fastPlan: '2x36' }); await reload(); await click('Fasting'); await click('Plans'); await wait(400)
  check('2 × 36 h still loads too', await planInMenu('2 × 36 h'))
  // A longer fast opens the planner, ready to set that length.
  await click('84 h'); await wait(700)
  check('a longer fast opens the planner with that length ready', (await ev(`document.querySelector('input[type=number]')?.value`)) === '84' && (await has('84-hour fast')), (await text()).slice(-400))
  await click('Add'); await wait(600)
  check('and adds it to the week', (await has('84-hour fast')) && (await all('fasting')).some((r) => r.kind === 'week' && r.fasts.some((p) => p.hours === 84)))
  await click('Fasting'); await click('Plans'); await click('66 h + 48 h'); await wait(600)
  check('66 h + 48 h: the 66 first, then the 48', (await ev(`document.querySelector('input[type=number]')?.value`)) === '66' && (await has('Then add the 48 h fast.')))
  await click('Add'); await wait(600)
  check('then the 48 is ready', (await ev(`document.querySelector('input[type=number]')?.value`)) === '48' || (await has('48-hour fast')))
  await shot('05-planner-longer')
  await click('Close', false).catch(() => undefined)
  await setSettings({ fastPlan: 'none' })
  await clear('fasting')

  // ---------- Part 3: Now, with a fast running ----------
  await put(DB, 'fasting', [{ id: 'live', kind: 'fast', start: Date.now() - 20 * H, goalHours: 36, type: '36' }])
  await reload(); await click('Fasting'); await wait(700)
  t = await text()
  check('Now keeps the ring, the stages and the check-in', t.includes("You're fasting") && t.includes('Now: stores running low') && t.includes('How do you feel?'), t.slice(0, 500))
  await click('How do you feel?', false); await wait(400); t = await text()
  check('How do you feel? has Cramps and Dizzy, and the old ones', ['Feel great', 'Headache', 'Cramps', 'Tired', 'Dizzy', 'Focused', 'Cold', 'Irritable'].every((x) => t.includes(x)))
  check('no salt note before a feeling is tapped', !t.includes('Often a sign of low salt.'))
  await click('Headache'); await wait(300)
  check('Headache shows the salt note', await has('Often a sign of low salt. Try a cup of broth or a pinch of salt in water.'))
  check('with an Electrolytes link', await has('Electrolytes'))
  await ev(`document.querySelector('[role=note]').scrollIntoView({block:'center'})`); await shot('06-now-salt-note')
  await click('Headache'); await click('Cramps'); await wait(200)
  check('Cramps shows it too', await has('Often a sign of low salt.'))
  await click('Cramps'); await click('Feel great'); await wait(200)
  check('Feel great does not', !(await has('Often a sign of low salt.')))
  await click('Feel great'); await click('Dizzy'); await wait(200)
  await click('Electrolytes'); await wait(500)
  t = await text()
  check('the Electrolytes link opens the Electrolytes page', t.includes('Electrolytes') && t.includes('Headache, dizziness, tiredness or cramps in the first week or two usually mean you need more salt.'), t.slice(0, 300))
  await click('Back to my fast'); await wait(400)

  // Electrolytes today, one tap in
  await click('Drinks and salt', false); await wait(400); t = await text()
  check('Electrolytes today: four buttons with counts', ['Broth', 'Pickle juice', 'Salt pinch', 'Magnesium'].every((x) => t.includes(x)) && (await count('Salt pinch')) === '0')
  check('fine to drink line', await has('Fine to drink: water, sparkling water, tea, coffee, broth.'))
  await click('Electrolytes: log Salt pinch'); await click('Electrolytes: log Salt pinch'); await click('Electrolytes: log Pickle juice'); await click('Electrolytes: log Magnesium'); await click('Electrolytes: log Broth'); await wait(700)
  check('electrolyte logs count up', (await count('Salt pinch')) === '2' && (await count('Pickle juice')) === '1' && (await count('Magnesium')) === '1' && (await count('Broth')) === '1', [await count('Salt pinch'), await count('Pickle juice'), await count('Broth')])
  check("and don't end the running fast", (await fasts())[0].end === undefined && !(await has('End your fast now?')))
  const broth = (await all('entries')).find((e) => /broth/i.test(e.name))
  check('broth still logs its entry to the diary, as a fasting drink', broth && broth.fastingDrink && broth.calories > 0, broth)
  check('the other three only count, with no diary entry', (await all('entries')).length === 1)
  await ev(`document.querySelector('[aria-label="Electrolytes today"]').scrollIntoView({block:'center'})`); await shot('07-now-electrolytes'); await click('Close')
  await fits('Now, fasting')

  // ---------- Part 5: the Guide list and search ----------
  await ev(`document.querySelector('main').scrollTo(0,0)`)
  await click('Guide'); await wait(400)
  t = await text()
  check('Guide: search box with its hint', (await aria('[aria-label="Search the guide"]', 'placeholder')) === 'Search the guide: salt, coffee, hunger…')
  check('Guide: the mode card', t.includes('Mode: Normal days') && t.includes('Food lists and dots follow this'))
  check('Guide: six rows', ['Start here', 'Prepare', 'During', 'Break your fast', 'Fat fasting', 'Eating'].every((x) => t.includes(x)) && (await ev(`document.querySelectorAll('[aria-label="Guide pages"] li').length`)) === 6)
  check('Guide: tip of the day and footer', t.includes('Hunger comes in waves and passes. Sip a hot tea or coffee slowly and let it go by.') && t.includes('Based on The Fasting Method'))
  check('no health warnings anywhere in the guide', !/doctor|consult|medical|warning|pregnan|diabet/i.test(t))
  await fits('Guide'); await shot('08-guide')
  await typeIn('[aria-label="Search the guide"]', 'salt'); await wait(400)
  const first = await ev(`document.querySelector('[aria-label="Guide search results"] button')?.innerText`)
  check('searching "salt" finds Electrolytes first', first?.startsWith('Electrolytes'), first)
  await shot('09-guide-search')
  await ev(`document.querySelector('[aria-label="Guide search results"] button').click()`); await wait(400)
  check('and opens it', (await has('Headache, dizziness, tiredness or cramps')))
  await click('Back to the guide'); await wait(300)
  check('"‹ Guide" goes back to the Guide list', /tip of the day/i.test(await text()))

  // Mode switch
  await click('Switch to Fat fast'); await wait(400)
  check('the mode switches and is saved as a private setting', (await has('Mode: Fat fast')) && (await settings()).fatFastMode === true)
  await click('Switch to Normal days'); await wait(400)
  check('and back', (await has('Mode: Normal days')) && (await settings()).fatFastMode === false)

  // ---------- Part 6: the pages ----------
  // Start here
  await click('Start here', false); await wait(400)
  t = await text()
  check('Start here: 3 steps, drinks, hunger card, link to Plans', ['Stop eating after dinner', 'Go 12–14 hours overnight', 'No snacking', 'What you can drink while fasting', 'Water with lemon or cucumber', 'When hunger hits', 'See plans ›'].every((x) => t.includes(x)), t.slice(0, 400))
  await fits('Start here'); await shot('10-start-here')
  await click('Use the 12:12 starter plan'); await wait(800)
  check('the starter button loads the 12:12 plan into the planner', (await settings()).fastPlan === '12:12' && (await has('7 fasts planned, 84 hours')), (await text()).slice(0, 300))
  await click('Fasting'); await click('Guide'); await click('Start here', false); await wait(300)
  await click('See plans ›'); await wait(300)
  check('See plans opens Plans', await has('Longer fasts'))
  await setSettings({ fastPlan: 'none' })

  // Prepare: ticks saved per profile and per upcoming fast.
  await click('Guide'); await click('Prepare', false); await wait(400)
  t = await text()
  check('Prepare: the 7-item checklist', (await ev(`document.querySelectorAll('[aria-label="Prepare checklist"] [role=checkbox]').length`)) === 7 && t.includes('Have salt and magnesium ready'))
  check('reminders wait for the next app update, said in small gray text', t.includes('Reminders arrive with the next app update') && !t.includes('Remind me the evening before'))
  await click('Pick your plan'); await click('Stock your drinks'); await wait(400)
  check('ticks show', (await aria('[aria-label="Pick your plan"]', 'aria-checked')) === 'true' && (await has('2 of 7 ready')))
  await fits('Prepare'); await shot('11-prepare')
  await reload(); await click('Fasting'); await click('Guide'); await click('Prepare', false); await wait(500)
  check('ticks are saved', (await aria('[aria-label="Pick your plan"]', 'aria-checked')) === 'true' && (await aria('[aria-label="Stock your drinks"]', 'aria-checked')) === 'true')
  const prep = (await all('fasting')).find((r) => r.kind === 'prep')
  check('in my own private fasting records', prep && prep.ticks.length === 2, prep)
  await click('See the break-fast steps'); await wait(400)
  check('Prepare links to Break your fast', await has('Psyllium husk in water'))

  // Electrolytes page
  await click('Back to the guide'); await click('During', false); await wait(400)
  t = await text()
  check('Electrolytes: sodium with 3 buttons, magnesium, potassium', t.includes('Sodium') && (await ev(`document.querySelectorAll('[aria-label="Electrolytes today"] button').length`)) === 3 && t.includes('Citrate or glycinate') && t.includes('Not oxide') && t.includes('Epsom salt bath or foot soak, about 30 minutes'))
  check('potassium: the 8 foods', ['Avocado', 'Spinach', 'Mushrooms', 'Salmon', 'Zucchini', 'Cucumber', 'Eggplant', 'Sweet potato'].every((x) => t.includes(x)))
  await click('Log magnesium'); await wait(400)
  await fits('Electrolytes'); await shot('12-electrolytes')
  await click('Spinach'); await wait(1200)
  check('a potassium food opens food search for it', (await ev(`document.querySelector('main input')?.value`)) === 'Spinach' && (await has('Spinach, raw')), (await text()).slice(0, 300))
  await click('Fasting'); await click('Drinks and salt', false); await wait(400)
  check('magnesium from the page counts on Now too', (await count('Magnesium')) === '2')

  // ---------- Break your fast ----------
  // Past fasts broken with Greek yogurt, and with chicken soup: only the soup is ever suggested.
  const past = [], ate = []
  for (let i = 3; i >= 1; i--) {
    const end = new Date(now0 - i * 2 * 24 * H); end.setHours(13, 0, 0, 0)
    past.push({ id: `p${i}`, kind: 'fast', start: end.getTime() - 24 * H, end: end.getTime(), goalHours: 24, type: '24' })
    ate.push(entry(`a${i}`, end.getTime() + 60_000, i === 1 ? 'Chicken soup' : 'Greek yogurt', 200, 5))
  }
  await put(DB, 'fasting', past); await put(DB, 'entries', ate); await reload(); await click('Fasting'); await wait(600)
  await click('End fast and break it gently'); await wait(700)
  t = await text()
  check('"End fast and break it gently" opens Break your fast for this fast, still running', t.includes('Break your fast') && t.includes('Fasting for 2') && (await fasts()).at(-1).end === undefined, t.slice(0, 300))
  check('the 5 steps as ticks', (await ev(`document.querySelectorAll('[aria-label="Break-fast steps"] [role=checkbox]').length`)) === 5 && ['Psyllium husk in water', 'Small tomato and cucumber salad', 'Palm-size chicken, turkey or fish', 'Cooked vegetables', 'Avocado'].every((x) => t.includes(x)))
  check('leave out of the first meal: eggs, dairy, nuts, red meat', t.includes('Leave out of the first meal') && ['Eggs', 'Dairy', 'Nuts', 'Red meat'].every((x) => t.includes(x)))
  const usual = await ev(`[...document.querySelectorAll('h2')].find(h=>h.innerText.includes('Your usual ways'))?.parentElement.innerText ?? ''`)
  check('no eggs or yogurt in the break suggestions; your usual ways stay below the steps', usual.includes('Chicken soup') && !/yogurt|egg/i.test(usual) && t.indexOf('Your usual ways') > t.indexOf('Avocado'), usual)
  await fits('Break your fast'); await shot('13-break')
  await click('Step 1: Psyllium husk in water'); await click('Step 3: Palm-size chicken, turkey or fish'); await wait(200)
  await click('End fast and log this meal'); await wait(1500)
  check('it ends the fast', (await fasts()).at(-1).end !== undefined)
  t = await text()
  check('and asks me to confirm real foods and amounts', t.includes('Log your break-fast') && t.includes('Psyllium husk') && t.includes('Chicken breast, roasted'), t.slice(-600))
  await shot('14-break-confirm')
  await click('Log 2 foods as Break-fast'); await wait(800)
  const bf = (await all('entries')).filter((e) => e.group === 'Break-fast')
  check('the ticked steps go in the diary as one meal named "Break-fast"', bf.length === 2 && bf.some((e) => e.name.startsWith('Psyllium')) && bf.some((e) => e.name.startsWith('Chicken breast')) && bf.every((e) => e.date === TODAY), bf.map((e) => e.name))
  check('with the amounts confirmed (5 g and 90 g)', bf.find((e) => e.name.startsWith('Psyllium'))?.grams === 5 && bf.find((e) => e.name.startsWith('Chicken'))?.grams === 90)
  // Prepare ticks were for the fast that has now ended; a new fast starts them again.
  await put(DB, 'fasting', [{ id: 'next', kind: 'fast', start: Date.now() - 60_000, goalHours: 24, type: '24' }])
  await click('Fasting'); await click('Guide'); await click('Prepare', false); await wait(500)
  check('the Prepare ticks start again for the next fast', (await aria('[aria-label="Pick your plan"]', 'aria-checked')) === 'false' && (await has('0 of 7 ready')))
  await clear('fasting')

  // ---------- Fat fasting ----------
  await clear('entries')
  await reload(); await click('Fasting'); await click('Guide'); await click('Fat fasting', false); await wait(400)
  t = await text()
  check('Fat fasting: the mode banner says off, with a button', t.includes('Fat fast mode is off') && t.includes('Turn on'))
  check('with no food logged, calories from fat is —', (await ev(`document.querySelector('[aria-label="Calories from fat today"]').innerText`)) === '—')
  check('the 80–90% target band and the rules', t.includes('Target 80–90%') && t.includes('Most of each meal is fat, with a little protein') && t.includes('No dairy, apart from the cream above') && t.includes('No nuts'))
  // 400 kcal with 36 g fat (81%) and 100 kcal with 10 g fat (90%): 46 g × 9 ÷ 500 = 83%.
  await put(DB, 'entries', [entry('f1', earlierToday, 'Avocado', 400, 36), entry('f2', earlierToday, 'Heavy cream, 2 tbsp', 100, 10, { grams: 30 })])
  await reload(); await click('Fasting'); await click('Guide'); await click('Fat fasting', false); await wait(400)
  await click('Turn on Fat fast mode'); await wait(700)
  t = await text()
  check('turning it on says so', t.includes('Fat fast mode is on') && t.includes('Food dots now use the strict list'))
  check('calories from fat today, from my diary: 83%', (await ev(`document.querySelector('[aria-label="Calories from fat today"]').innerText`)) === '83%')
  check('cream counted in tablespoons: 2 of 3', (await ev(`document.querySelector('[aria-label="Cream today"]').innerText`)) === '2 of 3 tbsp')
  await put(DB, 'entries', [entry('f3', earlierToday, 'Cream', 50, 5, { grams: 15 })])
  await reload(); await click('Fasting'); await click('Guide'); await click('Fat fasting', false); await wait(600)
  check('cream in grams adds about a tablespoon more', (await ev(`document.querySelector('[aria-label="Cream today"]').innerText`)) === 'about 3 of 3 tbsp')
  await fits('Fat fasting'); await shot('15-fat-fasting')
  await click('Today'); await wait(500)
  check('while the mode is on, Today shows the fat line', (await ev(`document.querySelector('[aria-label="Fat share today"]')?.innerText.replace(/\\s+/g,' ')`))?.includes('Fat 83%'))
  await shot('16-today-fat-line')

  // ---------- Eating, the mode and the food dots ----------
  await click('Fasting'); await click('Guide'); await click('Eating', false); await wait(400)
  t = await text()
  check('Eating follows the mode: the Fat fast list', t.includes('Fat fast list') && t.includes('All other dairy (milk, cheese, yogurt, butter)') && t.includes('Strict list from the Fat Fasting guide.'))
  await click('Normal days'); await wait(400)
  t = await text()
  check('switching to Normal days changes the lists', t.includes('Everyday list') && t.includes('Full-fat dairy · nuts · berries') && t.includes('The low-carb guides allow dairy and nuts freely') && (await settings()).fatFastMode === false)
  check('the plate picture', t.includes('Half: vegetables that grow above ground') && t.includes('Half: protein and natural fat'))
  check('food dots are off by default', (await aria('[aria-label="Food dots in search"]', 'aria-checked')) === 'false')
  await fits('Eating'); await shot('17-eating')
  // Dots off: none in search.
  await click('Today'); await click('Search'); await wait(300)
  await typeIn('main input', 'cheese'); await wait(1200)
  check('with the switch off, no dots in search', (await ev(`document.querySelectorAll('[data-dot]').length`)) === 0)
  await click('Fasting'); await click('Guide'); await click('Eating', false); await click('Food dots in search'); await wait(300)
  check('the switch saves', (await settings()).foodDots === true)
  const dotsIn = async (q) => { await click('Today'); await click('Search'); await wait(200); await typeIn('main input', q); await wait(1200); return ev(`[...document.querySelectorAll('[data-dot]')].map(d=>d.closest('li')?.innerText.split('\\n')[0].trim()+'='+d.getAttribute('aria-label'))`) }
  let dots = await dotsIn('cheese')
  check('normal days: cheese gets an amber "Go easy" dot', dots.some((d) => d.startsWith('Cheddar cheese') && d.endsWith('=Go easy')), dots)
  await shot('18-search-dots')
  dots = [...(await dotsIn('bread')), ...(await dotsIn('broccoli')), ...(await dotsIn('mystery'))]
  check('bread red, broccoli green, an unknown food no dot', dots.some((d) => d.startsWith('White bread') && d.endsWith('=Skip')) && dots.some((d) => d.startsWith('Broccoli') && d.endsWith('=Eat')) && !dots.some((d) => d.startsWith('Mystery')), dots)
  const skipColor = await ev(`(()=>{const d=document.createElement('span');d.className='bg-dot-skip';document.body.append(d);const c=getComputedStyle(d).backgroundColor;d.remove();return c})()`)
  check('Skip dots are the red of the design', skipColor === 'rgb(179, 38, 30)', skipColor)
  await setSettings({ fatFastMode: true }); await reload()
  dots = await dotsIn('cheese')
  check('in Fat fast mode the same cheese turns red', dots.some((d) => d.startsWith('Cheddar cheese') && d.endsWith('=Skip')), dots)
  await click('My Foods'); await wait(500); await click('Foods'); await wait(800)
  const mine = await ev(`[...document.querySelectorAll('[data-dot]')].map(d=>d.getAttribute('aria-label'))`)
  check('My Foods shows the dots too, each with a label', mine.length >= 3 && mine.every((a) => ['Eat', 'Go easy', 'Skip'].includes(a)), mine)
  await shot('19-myfoods-dots')
  await setSettings({ foodDots: false }); await reload(); await click('My Foods'); await wait(500); await click('Foods'); await wait(600)
  check('turning the switch off hides them again', (await ev(`document.querySelectorAll('[data-dot]').length`)) === 0)

  // Plate builder
  await setSettings({ fatFastMode: false }); await reload()
  await click('Fasting'); await click('Guide'); await click('Eating', false); await click('Pick foods and log this plate'); await wait(400)
  await click('Broccoli'); await click('Chicken breast'); await click('Next: check the amounts'); await wait(1500)
  await shot('20-plate')
  await click('Log 2 foods as Plate'); await wait(800)
  const plate = (await all('entries')).filter((e) => e.group === 'Plate')
  check('the plate logs a vegetable and a protein as one meal', plate.length === 2 && plate.some((e) => e.name.startsWith('Broccoli') && e.grams === 150) && plate.some((e) => e.name.startsWith('Chicken') && e.grams === 120), plate.map((e) => `${e.name} ${e.grams}`))

  // ---------- Desktop ----------
  await send('Emulation.setDeviceMetricsOverride', DESKTOP); await reload(1500)
  const side = await ev(`document.querySelector('nav[aria-label="Main screens"]').innerText`)
  check('the desktop sidebar has Fasting, and Settings stays there', side.includes('Fasting') && side.includes('Settings'), side)
  await click('Fasting'); await wait(700)
  await fits('Now on a computer'); await shot('21-desk-now')
  await click('Plans'); await wait(400); await fits('Plans on a computer'); await shot('22-desk-plans')
  await click('Guide'); await wait(400); await fits('Guide on a computer'); await shot('23-desk-guide')
  for (const [row, name] of [['Start here', 'start'], ['Prepare', 'prepare'], ['During', 'electrolytes'], ['Break your fast', 'break'], ['Fat fasting', 'fat'], ['Eating', 'eating']]) {
    await click(row, false); await wait(500)
    await fits(`${row} on a computer`); await shot(`24-desk-${name}`)
    await click('Back to the guide'); await wait(300)
  }
} catch (e) {
  check('STOPPED', false, e.message)
}
finish()

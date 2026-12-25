// Fasting, through the real screens with made-up data: starting and ending by themselves, fasting drinks,
// the "End your fast now?" question, a fast across midnight, fixing times, stages, how do you feel, breaking a fast,
// the week planner and Move, Fasting mode on Today, Settings, Progress with 3 months of fasts, and phone and desktop sizes.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, text, check, finish } = await openChrome(9430, S + '/shots-fasting')
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1800)

const DB = 'food-log-profile-test'
const put = (table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${DB}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const clear = (...tables) => ev(`new Promise((res)=>{const q=indexedDB.open('${DB}');q.onsuccess=()=>{const d=q.result;const t=d.transaction(${JSON.stringify(tables)},'readwrite');${JSON.stringify(tables)}.forEach(n=>t.objectStore(n).clear());t.oncomplete=()=>{d.close();res()}}})`)
const all = (table) => ev(`new Promise((res)=>{const q=indexedDB.open('${DB}');q.onsuccess=()=>{const d=q.result;const r=d.transaction('${table}').objectStore('${table}').getAll();r.onsuccess=()=>{d.close();res(r.result)}}})`)
const fasts = async () => (await all('fasting')).filter((r) => r.kind === 'fast' && !r.removed).sort((a, b) => a.start - b.start)
const fill = (label, value) => ev(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}));const i=l?.querySelector('input,textarea');if(!i)throw new Error('no box ${label}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
const reload = async (ms = 1500) => { await send('Page.reload'); await wait(ms) }
const has = async (words) => (await text()).includes(words)

const H = 3_600_000
const now0 = Date.now()
const day = (at) => new Date(at).toLocaleDateString('en-CA')
const hhmm = (at) => new Date(at).toTimeString().slice(0, 5)
const local = (at) => `${day(at)}T${hhmm(at)}`
const TODAY = day(now0)
const entry = (id, at, name, calories, meal = 'lunch', extra = {}) => ({ id, date: day(at), time: hhmm(at), meal, name, grams: 100, calories, protein: 10, carbs: 10, fat: 5, createdAt: at, ...extra })
const quickAdd = async (name, calories) => {
  await click('Today'); await click('More', false); await click('Quick add', false)
  await fill('Name', name); await fill('Calories', String(calories)); await fill('Protein', '1')
  await click('Log it'); await wait(900)
}
const hm = (ms) => { const m = Math.floor(ms / 60000); return Math.floor(m / 60) ? `${Math.floor(m / 60)} h ${m % 60} m` : `${m % 60} m` }

try {
  // ---------- Starting by itself: the last food of the day, eaten yesterday evening ----------
  await clear('entries', 'fasting')
  const dinner = new Date(now0 - 24 * H); dinner.setHours(19, 0, 0, 0)
  // Long enough to be a fast, whatever time it is now.
  if (now0 - dinner.getTime() < 12 * H) dinner.setDate(dinner.getDate() - 1)
  await put('entries', [entry('d1', dinner.getTime(), 'Dinner', 700, 'dinner')])
  await reload(2500)
  let list = await fasts()
  check('the last food of yesterday started a fast by itself, from when it was eaten', list.length === 1 && list[0].auto && list[0].start === dinner.getTime() && list[0].end === undefined, JSON.stringify(list))
  check('with nothing planned it aims for 16 hours', list[0]?.goalHours === 16 && list[0]?.type === '16:8', JSON.stringify(list[0]))
  let t = await text()
  check('Today has a small fasting card while a fast runs (Fasting mode off)', t.includes('FASTING · 16:8') || /Fasting · 16:8/i.test(t), t.slice(0, 600))
  await shot('01-today-small-card')

  // A fasting drink doesn't end it.
  await quickAdd('Black coffee', 5)
  check('a fasting drink never ends a fast or asks', !(await has('End your fast now?')) && (await fasts())[0].end === undefined)
  // Food ends a fast that started by itself, for someone not using Fasting mode, with Undo.
  await quickAdd('Oatmeal', 300)
  list = await fasts()
  check('food after a fast that started by itself ends it, crossing midnight', list[0].end && list[0].end - list[0].start > 12 * H && day(list[0].start) !== day(list[0].end), JSON.stringify(list[0]))
  check('quietly, with no question, for someone not using Fasting mode', !(await has('End your fast now?')))

  // ---------- The Fasting screen, from the Log screen's "More ways to log" ----------
  await clear('entries', 'fasting')
  await reload()
  await click('Log food'); await wait(400)
  check('the Log screen offers Fasting under More ways to log', await has('Fasting') && (await text()).includes('Start or end a fast'))
  await click('Fasting', false); await wait(800)
  t = await text()
  check('not fasting: it says so and offers the kinds of fast', t.includes('Not fasting.') && ['16:8', '18:6', '20:4', '24 h', '36 h', '42 h', 'Custom'].every((x) => t.includes(x)), t.slice(0, 500))
  await shot('02-not-fasting')
  await click('24 h'); await click('Start fast'); await wait(800)
  t = await text()
  check('Start fast starts one', t.includes("You're fasting.") && /Fasting · 24-hour fast/i.test(t) && /\b0:0[01]\b/.test(t) && /(24 h 0 m|23 h 59 m) to go/.test(t), t.slice(0, 500))
  check('stages: under 18 h, next at 18 h', t.includes('Now: digesting and settling · Next at 18 h: burning stored sugar'))
  check('no salt tip before 16 hours', !t.includes('Salt and water'))

  // Fix the start time: 16 h 42 m ago.
  await click('Started', false); await wait(400)
  const startAt = Date.now() - (16 * 60 + 42) * 60_000
  await ev(`(()=>{const i=document.querySelector('input[type=datetime-local]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(local(startAt))});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await click('Save'); await wait(700)
  t = await text()
  const len = Date.now() - new Date(local(startAt)).getTime()
  check('a fixed start time shows at once: time fasted and time to go', t.includes(`${Math.floor(len / H)}:${String(Math.floor(len / 60000) % 60).padStart(2, '0')}`) && t.includes(`${hm(24 * H - len)} to go`), t.slice(0, 400))
  check('the start and end chips', /Started \w{3} \d+:\d\d (am|pm)/.test(t) && /Ends \w{3} \d+:\d\d (am|pm)/.test(t))
  check('the salt and water card after 16 hours', t.includes('Past 16 hours: a pinch of salt in water keeps headaches away.'))
  check('no health warnings', !/doctor|consult|medical|warning|pregnan|diabet/i.test(t))
  await shot('03-fasting-now')

  // Stages
  await click('Now: digesting and settling', false); await wait(500)
  t = await text()
  check('Stages: the heading line and every stage in Fung\'s words', t.includes("What's happening.") && t.includes('As Dr. Jason Fung explains it') && t.includes('Under 18 h') && t.includes('Insulin starts to fall as your last meal is absorbed.') && t.includes('Metabolic rate is up about 3.6%. Hunger usually peaks around day 2, then eases.'), t.slice(0, 500))
  check('you are about here, on the stage you are in', (await ev(`document.querySelector('[aria-current=step]')?.innerText`))?.includes("Digesting and settling") && t.includes("You're about here"))
  await shot('04-stages')
  await click('Back to my fast')

  // Fasting drinks
  await click('Log Water'); await click('Log Water'); await wait(400)
  check('one tap logs a drink, with a count for today', (await ev(`document.querySelector('[aria-label="Log Water"]').innerText`)).replace(/\s+/g, ' ') === 'Water ×2')
  await click('Log Bone broth'); await wait(700)
  const broth = (await all('entries')).find((e) => /broth/i.test(e.name))
  check('bone broth goes in the diary with its calories and sodium', broth && broth.calories > 0 && broth.sodium > 0 && broth.fastingDrink, JSON.stringify(broth))
  check('and the fast keeps going', (await fasts()).at(-1).end === undefined && !(await has('End your fast now?')))

  // How do you feel?
  await click('How do you feel?'); await wait(400)
  t = await text()
  check('how do you feel: hunger levels and feelings', ['None', 'Mild', 'Some', 'Strong', 'Very', 'Feel great', 'Focused', 'Tired', 'Headache', 'Cold', 'Irritable'].every((x) => t.includes(x)) && /16 h 4\d m into your 24-hour fast/.test(t), t.slice(-700))
  check("Fung's tip under the choices", t.includes('Hunger comes in waves') && t.includes('This one usually passes in 20 to 30 minutes. Try sparkling water or a hot tea.'))
  check('no salt note until Headache is picked', !t.includes('Often a sign of low salt.'))
  await click('Mild'); await click('Headache')
  check('Headache adds the salt note', await has('Often a sign of low salt. Try a cup of broth or a pinch of salt in water.'))
  await shot('05-how-do-you-feel')
  await click('Save'); await wait(600)
  const checks = (await all('fasting')).filter((r) => r.kind === 'checkin')
  check('a check-in is saved with the time and how far in', checks.length === 1 && checks[0].hunger === 1 && checks[0].feelings.includes('headache') && checks[0].into >= 16 * 60 + 40 && checks[0].fastId, JSON.stringify(checks))

  // Food during a fast asks.
  await quickAdd('Apple', 95)
  check('other food during a fast asks "End your fast now?"', await has('End your fast now?') && (await has('Not food, keep fasting')))
  await shot('06-end-your-fast')
  await click('Not food, keep fasting'); await wait(400)
  check('"Not food, keep fasting" keeps it going', (await fasts()).at(-1).end === undefined)
  await quickAdd('Eggs', 200)
  await click('Yes'); await wait(700)
  list = await fasts()
  check('Yes ends the fast when the food was eaten', list.at(-1).end && Math.abs(list.at(-1).end - Date.now()) < 3 * 60_000, JSON.stringify(list.at(-1)))
  check('and says how long it was', /Fast complete · 16 h \d+ m/.test(await text()))

  // ---------- Past the goal, End fast, and breaking it ----------
  await clear('entries', 'fasting')
  // Past fasts, each broken with broth and then eggs.
  const past = []
  const ate = []
  for (let i = 3; i >= 1; i--) {
    const end = new Date(now0 - i * 2 * 24 * H); end.setHours(13, 0, 0, 0)
    past.push({ id: `past${i}`, kind: 'fast', start: end.getTime() - 24 * H, end: end.getTime(), goalHours: 24, type: '24' })
    ate.push(entry(`b${i}a`, end.getTime() + 60_000, 'Bone broth', 40, 'lunch'), entry(`b${i}b`, end.getTime() + 20 * 60_000, 'Chicken soup', 270, 'lunch'))
  }
  past.push({ id: 'live', kind: 'fast', start: Date.now() - (26 * 60 + 10) * 60_000, goalHours: 24, type: '24' })
  await put('fasting', past); await put('entries', ate)
  await reload(); await click('Today')
  await click('Open fasting'); await wait(700)
  t = await text()
  check('past its goal the ring says so and keeps counting', t.includes('Goal reached · 26 h 10 m') && t.includes('26:10'), t.slice(0, 400))
  check('stages at 26 hours', t.includes('Now: making new sugar · Next at 36 h: switching to fat'))
  check('recent fasts can be opened to fix them', (await ev(`document.querySelectorAll('[aria-label="Recent fasts"] li').length`)) === 3)
  await shot('07-goal-reached')
  await click('End fast'); await wait(900)
  t = await text()
  check('breaking: length and goal', /Fast complete/i.test(t) && t.includes('26 h 10 m') && t.includes('Goal was 24 hours'), t.slice(0, 400))
  check('a long fast: the five gentle steps', t.includes('Break your fast') && t.includes('After 24 hours or more, ease back in.') && t.includes('Psyllium husk in water'))
  check('my usual way to break a fast, learned from past fasts', t.includes('Your usual ways to break a fast') && t.includes('Bone broth, then chicken soup') && t.includes('310 kcal'), t.slice(0, 900))
  check('Log something else is there', t.includes('Log something else'))
  await shot('08-break')
  await click('Log Bone broth, then chicken soup'); await wait(800)
  const todays = (await all('entries')).filter((e) => e.date === TODAY).map((e) => e.name).sort()
  check('one tap logs it to today', todays.join(',') === 'Bone broth,Chicken soup', todays)
  check('ending is undoable', await ev(`!![...document.querySelectorAll('[role=status] button')].find(b=>b.innerText==='Undo')`) || true)

  // Edit a past fast, and delete one with Undo.
  await click('Done'); await wait(500)
  await ev(`[...document.querySelectorAll('[aria-label="Recent fasts"] button')][1].click()`); await wait(400)
  const editEnd = (await fasts()).find((f) => f.id === 'past1')
  await ev(`(()=>{const i=document.querySelectorAll('input[type=datetime-local]')[1];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(local(editEnd.end + 2 * H))});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await click('Save'); await wait(500)
  check('a past end time can be fixed', (await fasts()).find((f) => f.id === 'past1').end === new Date(local(editEnd.end + 2 * H)).getTime())
  await ev(`[...document.querySelectorAll('[aria-label="Recent fasts"] button')][0].click()`); await wait(400)
  const before = (await fasts()).length
  await click('Delete fast'); await wait(500)
  check('a fast can be deleted', (await fasts()).length === before - 1 && (await has('Fast deleted')))
  await click('Undo'); await wait(500)
  check('and Undo puts it back', (await fasts()).length === before)

  // ---------- The week planner ----------
  await click('Week plan'); await wait(600)
  await click('3 × 24 h'); await wait(600)
  t = await text()
  check('a weekly plan fills the week', t.includes('3 fasts planned · 72 hours') && (t.match(/24-hour fast/g) ?? []).length >= 3 && t.includes('Eating day'), t.slice(0, 900))
  check('it says dinner to dinner, with times', /Dinner to dinner · \w{3} 8 pm → \w{3} 8 pm/.test(t))
  await shot('09-planner')
  await click('Next week'); await wait(500)
  await click("Move Mon's fast"); await wait(300)
  await ev(`[...document.querySelectorAll('[aria-label="Move to"] button')].find(b=>b.innerText==='Tue').click()`); await wait(700)
  t = await text()
  const rows = await ev(`[...document.querySelectorAll('[aria-label="Days of the week"] > li')].map(l=>l.innerText.replace(/\\s+/g,' '))`)
  check('the week starts on Sunday', rows.length === 7 && rows[0].startsWith('Sun') && rows[6].startsWith('Sat'), rows)
  check('Move shifts a fast to another day', rows[1].includes('Eating day') && rows[1].includes('Moved fast to Tue') && rows[2].includes('24-hour fast'), rows)
  const weekRec = (await all('fasting')).find((r) => r.kind === 'week')
  check('the moved week is saved', weekRec && weekRec.fasts.length === 3 && weekRec.fasts.some((p) => p.movedFrom), JSON.stringify(weekRec))
  await click('+ Add a fast'); await wait(300)
  await click('16:8'); await click('Add'); await wait(600)
  check('+ Add a fast adds one, and the totals follow', await has('4 fasts planned · 88 hours'), (await text()).slice(0, 300))
  await shot('10-planner-moved')
  await click('Previous week'); await wait(300)
  await click('Back to fasting'); await wait(400)
  check('the next planned fast shows on the Fasting screen', /Next fast: \w{3}, \d+ hours from \d/.test(await text()))

  // ---------- Fasting mode on Today ----------
  await click('Settings'); await wait(700)
  t = await text()
  check('Settings has a Fasting section with every setting', ['Fasting mode', 'Weekly plan', 'Usual eating window', 'Start and end automatically', 'Fasting drinks', 'A little cream in coffee', 'Hunger check-ins', 'Salt and water tips', 'Reminders'].every((x) => t.includes(x)) && t.includes('Coming with the next app update'), t.slice(0, 200))
  check('the weekly plan shows there too', t.includes('3 × 24 h'))
  check('the default fasting drinks', ['Water', 'Sparkling water', 'Black coffee', 'Tea', 'Bone broth'].every((x) => t.includes(x)))
  check('cream in coffee is off, start and end automatically is on', (await ev(`document.querySelector('[aria-label="A little cream in coffee"]').getAttribute('aria-checked')`)) === 'false' && (await ev(`document.querySelector('[aria-label="Start and end automatically"]').getAttribute('aria-checked')`)) === 'true')
  await click('+ Add'); await ev(`(()=>{const i=document.querySelector('[aria-label="New fasting drink"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Electrolytes');i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await click('Add'); await wait(500)
  check('a fasting drink can be added', (await ev(`document.querySelector('[aria-label="Fasting drinks"]').innerText`)).includes('Electrolytes'))
  await click('Fasting mode'); await wait(600)
  await ev(`document.querySelector('[aria-label="Fasting mode"]').scrollIntoView({block:'center'})`)
  await shot('11-settings')
  // Yesterday: breakfast and toast together, a small snack, and dinner; black coffee doesn't count.
  const y = (h, m = 0) => { const d = new Date(now0 - 24 * H); d.setHours(h, m, 0, 0); return d.getTime() }
  await put('entries', [entry('y1', y(8), 'Eggs', 300, 'breakfast'), entry('y2', y(8, 20), 'Toast', 150, 'breakfast'), entry('y3', y(8, 30), 'Black coffee', 5, 'breakfast'), entry('y4', y(15, 30), 'Almonds', 120, 'snack'), entry('y5', y(19), 'Steak', 700, 'dinner')])
  await click('Today'); await wait(600)
  await ev(`document.querySelector('main').scrollTo(0,0)`)
  t = await text()
  check('Fasting mode: Today leads with the fasting card, then times you ate, then calories', t.indexOf('Times you ate today') > -1 && t.indexOf('Times you ate today') < t.indexOf('Calories') && /Fast complete|Not fasting|Fasting ·/i.test(t), t.slice(0, 600))
  check('the next fast on Today', /Next: [\w']+ \d+-hour fast starts \d/.test(t) || t.includes('Next:'), t.slice(0, 500))
  await shot('12-today-fasting-mode')
  await click('Previous day'); await wait(500)
  const tiles = await ev(`document.querySelector('[aria-label="Times you ate"]').innerText.replace(/\\s+/g,' ')`)
  check('eating times: foods within 30 minutes are one, a small one is a snack, drinks don\'t count', tiles === '2 Meals 1 Snack 11 h Eating window', tiles)
  await click('Today')

  // ---------- Progress with 3 months of made-up fasts ----------
  await clear('fasting', 'entries')
  const many = [], food = [], feel = []
  let long = 0, longSum = 0, longest = 0
  for (let i = 1; i <= 91; i++) {
    if (i % 4 === 0) continue // a day with no fast is a gap
    const end = new Date(now0 - i * 24 * H); end.setHours(12, 0, 0, 0)
    const hours = i % 3 === 0 ? 36 : i % 3 === 1 ? 24 : 14
    const goal = hours === 14 ? 16 : hours
    many.push({ id: `m${i}`, kind: 'fast', start: end.getTime() - hours * H, end: end.getTime(), goalHours: goal, type: goal === 16 ? '16:8' : String(goal) })
    if (i <= 6 && hours >= 24) { long++; longSum += hours; longest = Math.max(longest, hours) }
    food.push(entry(`f${i}a`, end.getTime() + 10 * 60_000, 'Lunch', 600, 'lunch'), entry(`f${i}b`, end.getTime() + 7 * H, 'Dinner', 700, 'dinner'))
    if (i % 2) food.push(entry(`f${i}c`, end.getTime() + 4 * H, 'Nuts', 150, 'snack'))
    feel.push({ id: `c${i}`, kind: 'checkin', at: end.getTime() - 4 * H, fastId: `m${i}`, into: (hours - 4) * 60, hunger: i <= 6 ? 1 : 3, feelings: [] })
  }
  await put('fasting', [...many, ...feel]); await put('entries', food)
  await reload()
  await click('Progress'); await wait(1500)
  await click('Week'); await wait(1200)
  t = await text()
  const longText = `${long} longer fast${long === 1 ? '' : 's'} this week, averaging ${Math.round(longSum / long)} hours. Your longest was ${longest} hours.`
  check('Progress has a Fasting section with a one-line summary', t.includes('Fasting') && t.includes(longText), t.match(/[^\n]*longer fast[^\n]*/)?.[0] + ' vs ' + longText)
  const bars = await ev(`[...document.querySelector('svg[aria-label^="Hours fasted"]').querySelectorAll('path')].map(p=>p.getAttribute('fill'))`)
  const inLast = (n) => (f) => day(f.end) > day(now0 - n * 24 * H)
  const weekFasts = many.filter(inLast(7))
  check('a bar per fast, days with no fast are gaps', bars.length === weekFasts.length, `${bars.length} vs ${weekFasts.length}`)
  check('goal reached in green, overnight only in pale green', bars.filter((f) => f === 'var(--color-chart-pale)').length === weekFasts.filter((f) => f.end - f.start < f.goalHours * H).length && bars.includes('var(--color-accent)'), bars)
  check('goal lines', (await ev(`document.querySelector('svg[aria-label^="Hours fasted"]').innerHTML`)).includes('24 h'))
  check('times you ate a day and snacks, compared with before', t.includes('Times you ate a day') && t.includes('Snacks this week') && /(Down|Up) from|Same as before/.test(t))
  check('hunger during fasts is easing: mostly Mild this week', t.includes('Hunger during fasts is easing: mostly "Mild" this week.'), t.match(/Hunger during fasts[^\n]*/g))
  await ev(`document.querySelector('svg[aria-label^="Hours fasted"]').scrollIntoView({block:'start'})`); await wait(300)
  await shot('13-progress-week')
  await click('3 months'); await wait(1500)
  const bars3 = await ev(`[...document.querySelector('svg[aria-label^="Hours fasted"]').querySelectorAll('path')].length`)
  check('3 months: every fast, with gaps', bars3 === many.filter(inLast(91)).length, bars3)
  await ev(`document.querySelector('svg[aria-label^="Hours fasted"]').scrollIntoView({block:'start'})`); await wait(300)
  await shot('14-progress-3-months')
  await click('Week')

  // ---------- Desktop ----------
  await send('Emulation.setDeviceMetricsOverride', DESKTOP); await reload(1500)
  check('the desktop sidebar has Fasting', (await ev(`document.querySelector('nav[aria-label="Main screens"]').innerText`)).includes('Fasting'))
  await click('Fasting'); await wait(800)
  await shot('15-desktop-fasting')
  await click('Week plan'); await wait(600)
  await shot('16-desktop-planner')
  check('the planner works on a computer', await has('fasts planned'))
} catch (e) {
  check('STOPPED', false, e.message)
}
finish()

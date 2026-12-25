// The Progress tab with 3 months of made-up data: summaries that match the numbers, gaps for days with nothing logged,
// days over target in soft red, tooltips, the macro ring, averages, weight kept to the owner's phone, consistency,
// the four time ranges, reduce motion, and phone and desktop sizes.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, text, check, finish } = await openChrome(9420, S + '/shots-progress')
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const put = (table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('food-log-profile-test');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const TODAY = await ev(`new Date().toLocaleDateString('en-CA')`)
const dayAgo = (n) => { const d = new Date(`${TODAY}T12:00:00`); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA') }

// 91 days. Every 5th day is left empty. Calories go up and down around the 2,200 target; protein around 150.
const entries = []
const daily = []
for (let i = 0; i < 91; i++) {
  const date = dayAgo(i)
  if (i % 5 === 3) { daily.push({ date, empty: true }); continue }
  const calories = 1800 + ((i * 137) % 700)
  const protein = 120 + ((i * 53) % 60)
  const carbs = 200, fat = 70
  entries.push({ id: `p${i}a`, date, meal: 'lunch', name: 'Lunch', grams: 300, calories: calories - 500, protein: protein - 30, carbs: carbs - 50, fat: fat - 20, fiber: 8, createdAt: Date.now() - i * 864e5, time: '12:00' })
  entries.push({ id: `p${i}b`, date, meal: 'dinner', name: 'Dinner', grams: 300, calories: 500, protein: 30, carbs: 50, fat: 20, createdAt: Date.now() - i * 864e5 + 1, time: '19:00' })
  daily.push({ date, calories, protein, carbs, fat })
}
await put('entries', entries)
await send('Page.reload'); await wait(1300)
const week = daily.slice(0, 7).filter((d) => !d.empty)
const avg = (list, k) => Math.round(list.reduce((s, d) => s + d[k], 0) / list.length)

check('the main tabs: Today, Fasting, Log, Progress, My foods', (await ev(`[...document.querySelectorAll('nav button')].map(b=>b.innerText.trim()).join()`)) === 'Today,Fasting,Log,Progress,My foods')
await click('Progress'); await wait(1200)
let t = await text()
check('starts on Week', (await ev(`document.querySelector('[aria-label="Time range"] [aria-pressed=true]').innerText`)) === 'Week')
check('calories summary matches the numbers', t.includes(`You averaged ${avg(week, 'calories').toLocaleString()} calories a day this week`), t.match(/You averaged[^\n]*kcal[^\n]*/)?.[0])
const over = week.filter((d) => d.calories > 2200).length
check('says how many days went over', t.includes(over === 0 ? 'No days went over.' : `${over} day${over === 1 ? '' : 's'} went over.`))
check('protein summary in plain words', new RegExp(`You averaged ${avg(week, 'protein')} g protein a day this week, \\d+ g (over|under) target\\.`).test(t), t.match(/You averaged[^\n]*protein[^\n]*/)?.[0])
const bars = await ev(`[...document.querySelector('svg[aria-label^="Calories per day"]').querySelectorAll('path')].map(p=>p.getAttribute('fill'))`)
check('a bar for each logged day, a gap for the empty one', bars.length === week.length, bars.length)
check('days over target are soft red', bars.filter((f) => f === 'var(--color-chart-over)').length === over, bars)
check('the target is drawn as a line', (await ev(`document.querySelector('svg[aria-label^="Calories per day"]').innerHTML`)).includes('Target 2,200'))
const split = await ev(`document.querySelector('svg[aria-label^="Share of calories"]').parentElement.innerText`)
check('macro ring with labels and shares', /\d+%[\s\S]*Protein[\s\S]*\d+%[\s\S]*Carbs[\s\S]*\d+%[\s\S]*Fat/.test(split), split)
check('averages include fiber, and sugar as not known', t.includes('Fiber') && /Sugar\s*–\s*not known/.test(t), t.match(/Averages[\s\S]{0,300}/)?.[0])
check('weight says it is only on the owner\'s phone here', t.includes("only shows in the Android app, on the phone owner's phone"))
check('consistency counts logged days, no streaks', t.includes(`You logged something on ${week.length} of 7 days this week.`) && !/streak|badge|score/i.test(t))
check('every chart has its numbers as a table', (await ev(`document.querySelectorAll('details summary').length`)) >= 2)

// Tooltip on tap
const box = await ev(`(()=>{const s=document.querySelector('svg[aria-label^="Calories per day"]');s.scrollIntoView({block:'center'});const r=s.getBoundingClientRect();return {x:r.right-30,y:r.top+80}})()`); await wait(300)
for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 })
await wait(300)
const tip = await ev(`[...document.querySelectorAll('[role=status]')].map(e=>e.innerText).join(' | ')`)
check('tapping a day shows its numbers', new RegExp(`${daily[0].calories.toLocaleString()} cal`).test(tip) && /target/.test(tip), tip)
await ev('window.scrollTo(0,0)'); await ev(`document.querySelector('main').scrollTo(0,0)`)
await shot('01-week-phone')
await send('Emulation.setDeviceMetricsOverride', { ...PHONE, height: 2600 }); await wait(400); await shot('01-week-phone-full'); await send('Emulation.setDeviceMetricsOverride', PHONE)

// Other ranges
await click('3 months'); await wait(1200)
t = await text()
const quarter = daily.filter((d) => !d.empty)
check('3 months summary', t.includes(`You averaged ${avg(quarter, 'calories').toLocaleString()} calories a day over 3 months`), t.match(/You averaged[^\n]*kcal[^\n]*/)?.[0])
check('3 months: one bar per logged day', (await ev(`document.querySelector('svg[aria-label^="Calories per day"]').querySelectorAll('path').length`)) === quarter.length)
check('3 months: the calendar has a square per day', (await ev(`document.querySelectorAll('[role=img][aria-label^="Days with food logged"] span[title]').length`)) === 91)
await send('Emulation.setDeviceMetricsOverride', { ...PHONE, height: 2600 }); await wait(400); await shot('02-quarter-phone-full'); await send('Emulation.setDeviceMetricsOverride', PHONE)
await click('Year'); await wait(1200)
check('a year is shown by week', (await text()).includes('a day, by week this year') && (await ev(`document.querySelector('svg[aria-label^="Calories per day"]').querySelectorAll('path').length`)) <= 52)
await click('Month'); await wait(1000)
check('month', (await text()).includes('this month'))
await send('Page.reload'); await wait(1200); await click('Progress'); await wait(800)
check('the chosen range is remembered', (await ev(`document.querySelector('[aria-label="Time range"] [aria-pressed=true]').innerText`)) === 'Month')

// Reduce motion: nothing animates
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await wait(200)
check('reduce motion: no animation', await ev(`[...document.querySelectorAll('.chart-grow,.chart-draw,.chart-ring')].every(e=>getComputedStyle(e).animationName==='none')`))
await send('Emulation.setEmulatedMedia', { features: [] })

// No data
await ev(`new Promise((res)=>{const q=indexedDB.open('food-log-profile-test');q.onsuccess=()=>{const d=q.result;const t=d.transaction('entries','readwrite');t.objectStore('entries').clear();t.oncomplete=()=>{d.close();res()}}})`)
await click('Week'); await wait(800)
check('with nothing logged it says so calmly', (await text()).includes('Nothing logged this week yet.'))
await put('entries', entries)

// Desktop
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(300)
await send('Page.reload'); await wait(1300); await click('Progress'); await wait(1200)
check('desktop: charts side by side', await ev(`(()=>{const c=[...document.querySelectorAll('main section')].filter(x=>x.querySelector('h2'));return c.length>3&&Math.abs(c[0].getBoundingClientRect().top-c[1].getBoundingClientRect().top)<4})()`))
check('desktop: Search is still in the sidebar', await ev(`[...document.querySelectorAll('aside button')].some(b=>b.innerText.trim()==='Find a food')`))
const hover = await ev(`(()=>{const s=document.querySelector('svg[aria-label^="Protein per day"]');const r=s.getBoundingClientRect();return {x:r.left+r.width*0.6,y:r.top+70}})()`)
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hover.x, y: hover.y }); await wait(300)
check('desktop: hovering shows a tooltip', /g/.test(await ev(`[...document.querySelectorAll('[role=status]')].map(e=>e.innerText).join(' | ')`)))
await shot('03-month-desktop')
finish()

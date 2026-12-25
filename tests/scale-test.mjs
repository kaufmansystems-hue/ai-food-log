// Weighing in with the Bluetooth scale, through the real screens with a pretend scale: live weight, body stats, the questions they
// need, saving, Progress, a jump that may be someone else, socks, every problem, and phones and websites without it.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, text, check, finish } = await openChrome(9441, S + '/shots-scale')
await send('Emulation.setDeviceMetricsOverride', PHONE)
const url = 'http://localhost:4179/'
await send('Page.navigate', { url }); await wait(1800)

const DB = 'food-log-profile-test'
const open = (run) => ev(`new Promise((res)=>{const q=indexedDB.open('${DB}');q.onsuccess=()=>{const d=q.result;${run}}})`)
const put = (table, rows) => open(`const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}`)
const all = (table) => open(`const r=d.transaction('${table}').objectStore('${table}').getAll();r.onsuccess=()=>{d.close();res(r.result)}`)
const has = async (words) => (await text()).includes(words)
const fill = (label, value) => ev(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.innerText.trim().startsWith(${JSON.stringify(label)}));const i=l?.querySelector('input');if(!i)throw new Error('no box ${label}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
const shown = () => ev(`document.querySelector('[data-scale-weight]')?.innerText.replace(/\\s+/g,' ').trim()`)
const fits = async (what) => {
  const [w, sw] = await ev(`[window.innerWidth, Math.max(document.documentElement.scrollWidth, document.querySelector('main')?.scrollWidth ?? 0)]`)
  check(`${what} fits at ${w} px with no sideways scroll`, sw <= w, `${sw} > ${w}`)
}
/** One message from the scale. */
const frame = (kg, ohms, final) => {
  const g = Math.round(kg * 1000)
  const b = [0xa5, 2, 0, 0x10, 0, 0, 1, 0x61, 0xa1, 0, g & 255, (g >> 8) & 255, g >> 16, ohms & 255, ohms >> 8, 0, 0, 0, 0, final ? 1 : 0, 1, 1]
  return b.map((x) => x.toString(16).padStart(2, '0')).join('')
}
const say = (event, data) => ev(`(()=>{window.__scale.on['${event}']?.forEach(f=>f(${JSON.stringify(data)}))})()`)
const state = async (s) => { await say('state', { state: s }); await wait(150) }
const weigh = async (kg, ohms, final) => { await say('frame', { hex: frame(kg, ohms, final) }); await wait(150) }

try {
  // ---------- No scale: the website ----------
  await click('Progress'); await wait(900)
  check('the website with no weights: no weigh-ins card', !(await has('My weigh-ins')))

  // ---------- A phone with the scale ----------
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__scale = { on: {}, starts: 0, stops: 0, code: '' };
    window.__testScale = {
      async start() { __scale.starts++; if (__scale.code) throw Object.assign(new Error('x'), { code: __scale.code }) },
      async stop() { __scale.stops++ },
      async addListener(e, f) { (__scale.on[e] ??= new Set()).add(f); return { remove: async () => { __scale.on[e].delete(f) } } } }`,
  })
  await send('Page.navigate', { url }); await wait(1500)
  await click('Progress'); await wait(900)
  check('with the scale, Progress has My weigh-ins, even with nothing logged', (await has('My weigh-ins')) && (await has('Weigh in with your Bluetooth scale')))
  await click('Weigh in'); await wait(300)
  check('Log weight offers the scale, and typing still works', (await has('Weigh with my scale')) && (await has('Save weight')))
  await click('Weigh with my scale'); await wait(300)
  await state('looking')
  check('it says to step on with bare feet', await has('Step on it with bare feet'))
  await shot('01-looking')
  await state('connecting'); await state('connected')
  await weigh(60.2, 0, false)
  check('the weight shows live', (await shown()) === '132.7 lb', await shown())
  check("and can't be saved until it settles", !(await has('Save to my log')))
  await weigh(74.5, 0, true)
  check('settled: it asks to stay on for the body reading', (await shown()) === '164.2 lb' && (await has('Stay on for your body stats')), await shown())
  await weigh(74.5, 524, true); await wait(200)
  check('done: Save, and nothing saved by itself', (await has('Save to my log')) && (await all('weights')).length === 0)
  check('it lets go of the scale', (await ev('__scale.stops')) === 1 && (await ev(`__scale.on.frame.size`)) === 0)
  check('first time: it asks for height, age and sex', (await has('fill this in once')) && !(await has('Body fat\n')))
  await fits('The questions'); await shot('02-about-me')
  await fill('Height (ft)', '5'); await fill('Height (in)', '7'); await fill('Age', '43'); await click('Male'); await wait(150)
  await click('Show my body stats'); await wait(500)
  const t = await text()
  check('every body stat shows', ['Body fat', 'Muscle', 'Skeletal muscle', 'Body water', 'Weight without fat', 'Fat under the skin', 'Visceral fat rating', 'Protein', 'Bone', 'BMI', 'Calories at rest'].every((x) => t.includes(x)), t)
  check('about 20% body fat for these numbers', /Body fat\s*20\.\d%/.test(t), t.match(/Body fat\s*\S+/)?.[0])
  check('and says they are estimates', t.includes('Estimates from a formula, not medical results'))
  await fits('Body stats'); await shot('03-stats')
  await click('Save to my log'); await wait(700)
  let saved = await all('weights')
  check('saved: the weight and the reading, not the worked-out numbers', saved.length === 1 && saved[0].kg === 74.5 && saved[0].ohms === 524 && !('fat' in saved[0]), saved)
  check('Undo is offered', await has('Undo'))
  await ev(`document.querySelector('[aria-label="What to show"]')?.scrollIntoView({block:'start'})`); await wait(200)
  check('Progress shows Weight, Body fat, Muscle and Water', await ev(`[...document.querySelectorAll('[aria-label="What to show"] button')].map(b=>b.innerText).join()==='Weight,Body fat,Muscle,Water'`))
  await ev(`[...document.querySelectorAll('[aria-label="What to show"] button')][1].click()`); await wait(300)
  check('the body fat chart', await ev(`!!document.querySelector('svg[aria-label^="Body fat at each weigh-in"]')`))
  const axis = (name) => ev(`[...document.querySelectorAll('svg[aria-label^="${name}"] g text')].map(t=>Number(t.textContent))`)
  let side = await axis('Body fat at each')
  check('the side of the chart has the real percents', Math.min(...side) >= 15 && Math.max(...side) <= 25 && Math.max(...side) > 20, side)
  await ev(`[...document.querySelectorAll('[aria-label="What to show"] button')][0].click()`); await wait(300)
  side = await axis('Weight at each')
  check('and the real weights', Math.min(...side) >= 155 && Math.max(...side) > 164 && Math.max(...side) < 175, side)
  await fits('Progress'); await shot('04-progress')

  // ---------- Someone else, and socks ----------
  await click('Weigh in'); await wait(300)
  check('the list shows body fat with the weight', /164\.2 lb\s*20\.\d% body fat · BMI/.test(await text()), await text())
  await click('Weigh with my scale'); await wait(300); await state('connected')
  await weigh(60, 0, true); await state('looking'); await wait(200)
  check('dropping off after it settles keeps the weight', (await shown()) === '132.3 lb', await shown())
  await wait(10200)
  check('with socks on: only the weight, and it says why', (await has('Only your weight came through')) && (await has('Save to my log')))
  check('a big jump asks whether it is me', (await has('less than your last weight')) && (await has('Is it you on the scale?')))
  await shot('05-someone-else')
  const starts = await ev('__scale.starts')
  await click('Weigh again'); await wait(400)
  check('weigh again starts over', (await ev('__scale.starts')) === starts + 1 && (await shown()).startsWith('–'), await shown())
  await state('failed')
  check('a lost scale says what to do', (await has("Couldn't reach the scale")) && (await has('Try again')))

  // ---------- Problems ----------
  for (const [code, words] of [['denied', 'Nearby devices'], ['bluetooth_off', 'Bluetooth is off'], ['location_off', 'Location is on'], ['no_bluetooth', "can't connect to Bluetooth scales"], ['odd', "Couldn't start Bluetooth"]]) {
    await ev(`__scale.code='${code}'`); await click('Try again'); await wait(300)
    check(`${code}: said plainly`, await has(words), (await text()).slice(-300))
  }
  await shot('06-problem')
  await click('Type it in instead'); await wait(300)
  check('and I can always type it in', await has('Save weight'))
  await click('Close')
  check('nothing was saved along the way', (await all('weights')).length === 1)

  // ---------- Under 18, and coach answers ----------
  const main = (await all('settings')).find((s) => s.id === 'main')
  await put('settings', [{ ...main, body: { ...main.body, bornYear: new Date().getFullYear() - 15 } }])
  await send('Page.reload'); await wait(1300); await click('Progress'); await wait(800)
  check('under 18: only the weight', (await has('My weigh-ins')) && !(await ev(`!!document.querySelector('[aria-label="What to show"]')`)))
  await put('settings', [main])

  // ---------- A few months of weigh-ins ----------
  const D = 86_400_000
  const ymd = (at) => new Date(at).toLocaleDateString('en-CA')
  await put('weights', Array.from({ length: 24 }, (_, i) => { const at = Date.now() - (i + 1) * 3 * D; return { id: `m${i}`, at, date: ymd(at), kg: 74.5 + i * 0.15, ohms: 524 } }))
  await send('Page.reload'); await wait(1300); await click('Progress'); await wait(600); await click('3 months'); await wait(900)
  check('3 months: a dot for each day with a weigh-in, joined by a line', (await ev(`document.querySelectorAll('svg[aria-label^="Weight at each"] circle').length`)) === 25 && (await ev(`document.querySelectorAll('svg[aria-label^="Weight at each"] path.chart-draw').length`)) === 1)
  await ev(`document.querySelector('[aria-label="What to show"]').scrollIntoView({block:'center'})`); await wait(1200); await shot('08-three-months')

  // ---------- Desktop ----------
  await send('Emulation.setDeviceMetricsOverride', DESKTOP); await send('Page.reload'); await wait(1300); await click('Progress'); await wait(900)
  await ev(`document.querySelector('[aria-label="What to show"]').scrollIntoView({block:'center'})`); await wait(200)
  await fits('Progress on a computer'); await shot('07-desktop')
} catch (e) {
  check('the test ran to the end', false, e.stack)
}
finish()

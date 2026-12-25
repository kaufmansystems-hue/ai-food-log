// The new look: every main screen on a phone, a small square screen and a computer, in light and dark. Words must be
// easy to read on what's behind them, everything tappable at least 44px, nothing cut off sideways, and the main
// button always on screen. Also: the app opens on Today, and Back goes one screen at a time. Made-up data only.
import { S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, text, check, finish } = await openChrome(9437, S + '/shots-newlook')
await send('Network.enable')
await send('Network.setBlockedURLs', { urls: ['*openfoodfacts*', '*nal.usda*'] })

const put = (dbName, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const day = (back) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)

const FOODS = [
  ['breakfast', '07:40', 'Scrambled eggs', 150, 220, 15, 2, 16],
  ['breakfast', '07:45', 'Sourdough toast', 60, 160, 5, 30, 1],
  ['lunch', '12:30', 'Chicken salad bowl', 380, 480, 42, 28, 21],
  ['snack', '15:10', 'Greek yogurt with berries', 200, 195, 18, 20, 4],
]
const entries = []
for (let back = 0; back < 9; back++)
  FOODS.forEach(([meal, time, name, grams, calories, protein, carbs, fat], i) =>
    entries.push({ id: `e${back}-${i}`, date: day(back), meal, time, name, grams, calories: Math.round(calories * (1 + ((back * 7 + i) % 5) / 6)), protein, carbs, fat, createdAt: Date.now() - back * 864e5 + i, ...(i === 2 && { estimated: true, source: 'estimate' }) }))
await put('food-log-profile-test', 'settings', [{ id: 'main', calories: 2100, protein: 150, carbs: 210, fat: 70, fastingMode: true, coach: { on: true, goal: 'lose', pace: 1, sex: 'm', heightCm: 178, age: 40, activity: 'walking', style: 'balanced', checkInDay: 0, startedOn: day(20), fastDays: 'out', keepProtein: true } }])
await put('food-log-profile-test', 'entries', entries)
await put('food-log-shared', 'foods', [{ id: 'f1', name: 'Oatmeal, cooked', per100g: { calories: 71, protein: 2.5, carbs: 12, fat: 1.5 }, defaultServingGrams: 240, source: 'user', shared: true, favorite: true }])
await put('food-log-profile-test', 'meals', [{ id: 'm1', name: 'Usual breakfast', meal: 'breakfast', createdAt: 1, items: [{ name: 'Oatmeal, cooked', grams: 240, calories: 170, protein: 6, carbs: 29, fat: 3.6 }] }])
await put('food-log-profile-test', 'weights', [9, 6, 3, 1].map((b, i) => ({ id: `w${b}`, at: Date.now() - b * 864e5, date: day(b), kg: 84 - i * 0.4 })))
await put('food-log-profile-test', 'chat', [
  { id: 'c1', date: day(0), at: Date.now() - 6e5, from: 'me', text: 'Salmon with rice and broccoli' },
  { id: 'c2', date: day(0), at: Date.now() - 5e5, from: 'app', text: '', draft: { meal: 'dinner', status: 'open', rows: [
    { name: 'Salmon', food: 'Salmon, baked', amount: 1, unit: 'g', grams: 170, macros: { calories: 350, protein: 38, carbs: 0, fat: 21 }, from: 'estimate' },
    { name: 'Rice', food: 'White rice, cooked', amount: 1, unit: 'cup', grams: 160, macros: { calories: 205, protein: 4, carbs: 45, fat: 0.4 }, from: 'mine' },
  ] } },
])

/** Words that are hard to read on what's behind them, measured the way the web's reading guide does (4.5, or 3 for big words). */
const FAINT = `(()=>{
  const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});c.canvas.width=c.canvas.height=1
  const rgb=(s)=>{c.clearRect(0,0,1,1);c.fillStyle='#000';c.fillStyle=s;c.fillRect(0,0,1,1);const d=c.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255]}
  const lum=([r,g,b])=>{const f=(v)=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)}
  const over=(t,b)=>[0,1,2].map(i=>t[i]*t[3]+b[i]*(1-t[3])).concat(1)
  const bad=[]
  for(const el of document.querySelectorAll('body *')){
    if(![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue
    const r=el.getBoundingClientRect(),s=getComputedStyle(el)
    if(r.width<2||r.height<2||r.bottom<0||r.top>innerHeight||r.right<0||r.left>innerWidth||s.visibility==='hidden'||el.closest('select,option,svg,[disabled],#boot'))continue
    const x=Math.min(innerWidth-1,Math.max(0,r.left+Math.min(r.width/2,20))),y=Math.min(innerHeight-1,Math.max(0,r.top+r.height/2))
    const top=document.elementFromPoint(x,y);if(!top||!(el.contains(top)||top.contains(el)))continue
    const layers=[];let faded=1
    for(let n=el;n;n=n.parentElement){const cs=getComputedStyle(n);faded*=Number(cs.opacity);const b=rgb(cs.backgroundColor);if(b[3]>0)layers.push(b);if(b[3]===1)break}
    let bg=[255,255,255,1];if(!layers.length)continue
    if(faded<0.99)continue
    for(const l of layers.reverse())bg=over(l,bg)
    const fg=over(rgb(s.color),bg);const a=lum(fg),b=lum(bg);const ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05)
    const big=parseFloat(s.fontSize)>=24
    if(ratio<(big?3:4.5))bad.push(el.textContent.trim().slice(0,30)+' '+ratio.toFixed(1))
  }
  return [...new Set(bad)]
})()`
/** Buttons whose tap area (with the extra room index.css gives small ones) is under 44px. */
const SMALL = `[...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();if(!r.width||r.bottom<0||r.top>innerHeight)return false;const a=getComputedStyle(b,'::after');const h=Math.max(r.height,a.content!=='none'?parseFloat(a.height)||0:0),w=Math.max(r.width,a.content!=='none'?parseFloat(a.width)||0:0);return h<43.5||w<43.5}).map(b=>(b.getAttribute('aria-label')||b.innerText).slice(0,30))`
const WIDE = `[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();if(!r.width||r.right<=innerWidth+1)return false;for(let p=e.parentElement;p;p=p.parentElement){if(/auto|scroll|hidden/.test(getComputedStyle(p).overflowX)&&p.getBoundingClientRect().right<=innerWidth+1)return false}return true}).slice(0,3).map(e=>e.tagName+' '+(e.innerText||'').slice(0,25))`
const MAIN = (label) => `(()=>{const b=[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.innerText).trim()===${JSON.stringify(label)});if(!b)return 'missing';const r=b.getBoundingClientRect();const e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return r.top>=0&&r.bottom<=innerHeight&&b.contains(e)?'ok':'hidden '+Math.round(r.top)+'-'+Math.round(r.bottom)})()`

/** A fast running for this many hours, taken away again before the next screen. */
const fastFor = async (hours) => { await put('food-log-profile-test', 'fasting', [{ id: 'live', kind: 'fast', start: Date.now() - hours * 36e5, goalHours: 24, type: '24' }]); await send('Page.reload'); await wait(1200) }
const noFast = () => ev(`new Promise((res)=>{const q=indexedDB.open('food-log-profile-test');q.onsuccess=()=>{const d=q.result;const t=d.transaction('fasting','readwrite');t.objectStore('fasting').clear();t.oncomplete=()=>{d.close();res()}}})`)
const SCREENS = [
  ['today', async () => {}, 'Log food'],
  ['today-open', async () => { await click('Breakfast, show foods') }, 'Log food'],
  ['today-menu', async () => { await click('More options') }],
  ['log', async () => { await click('Log food') }],
  ['chat', async () => { await click('Log food'); await click('Chat', false) }, 'Log it'],
  ['chat-menu', async () => { await click('Log food'); await click('Chat', false); await click('More ways') }],
  ['chat-usuals', async () => { await click('Log food'); await click('Chat', false); await click('Your usuals') }],
  ['fasting', async () => { await click('Fasting') }, 'fast'],
  ['fasting-plans', async () => { await click('Fasting'); await click('Plans') }],
  ['fasting-guide', async () => { await click('Fasting'); await click('Guide') }],
  ['progress', async () => { await click('Progress') }, 'Log weight'],
  ['weigh', async () => { await click('Progress'); await click('Log weight') }],
  ['foods', async () => { await click('My foods') }],
  ['search', async () => { await click('More options'); await click('Find a food') }],
  ['vitamins', async () => { await click('More options'); await click('Vitamins and pills') }],
  ['settings', async () => { await click('Settings') }],
  ['settings-targets', async () => { await click('Settings'); await click('Daily targets') }],
  ['settings-fasting', async () => { await click('Settings'); await click('Fasting') }],
  ['fast-running', async () => { await fastFor(17); await click('Fasting') }, 'End fast'],
  ['fast-feel', async () => { await fastFor(17); await click('Fasting'); await click('How do you feel?', false) }],
  ['fast-drinks', async () => { await fastFor(17); await click('Fasting'); await click('Drinks and salt', false) }],
  ['fast-stages', async () => { await fastFor(17); await click('Fasting'); await click('More options'); await click('What happens as you fast') }],
  ['settings-weekly', async () => { await click('Settings'); await click('Weekly coach') }],
  ['settings-data', async () => { await click('Settings'); await click('Your data') }],
]
const SIZES = [
  ['phone', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }],
  ['square', { width: 360, height: 330, deviceScaleFactor: 1, mobile: true }],
  ['computer', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }],
]
const only = process.env.LOOK
for (const [size, metrics] of SIZES) {
  if (only && !only.includes(size)) continue
  await send('Emulation.setDeviceMetricsOverride', metrics)
  for (const theme of ['light', 'dark']) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
    for (const [name, open, main] of SCREENS) {
      const at = `${size} ${theme} ${name}`
      await noFast(); await ev(`localStorage.setItem('food-log-meals-open','')`)
      await send('Page.navigate', { url: 'http://localhost:4179/?' + Math.random() }); await wait(700)
      try { await open() } catch (e) {
        // On a computer the meals are always open, and the menu on the left has these.
        if (size !== 'computer') check(`${at} opens`, false, e.message)
        else continue
      }
      await wait(450)
      await shot(`${size}-${theme}-${name}`)
      const [faint, small, wide] = [await ev(FAINT), size === 'computer' ? [] : await ev(SMALL), await ev(WIDE)]
      check(`${at}: words are easy to read`, !faint.length, faint.join(' / '))
      if (size !== 'computer') check(`${at}: everything tappable is big enough`, !small.length, small.join(' / '))
      check(`${at}: nothing is cut off sideways`, !wide.length, wide.join(' / '))
      if (main && size !== 'computer') {
        const label = main === 'fast' ? ((await text()).includes('End fast') ? 'End fast' : 'Start fast') : main
        const m = await ev(MAIN(label))
        check(`${at}: "${label}" is on screen`, m === 'ok', m)
      }
    }
  }
}
await send('Emulation.setEmulatedMedia', { features: [] })

// ---- Opens on Today, and the phone's Back button goes back one screen at a time
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
const title = () => ev(`[...document.querySelectorAll('h1')].at(-1)?.innerText.trim() ?? ''`)
const back = async () => { await ev('void history.back()'); await wait(500) }
// All those pages fill the browser's 50 steps of history, and a full browser forgets a page nobody really tapped.
await send('Page.resetNavigationHistory')
await send('Page.navigate', { url: 'http://localhost:4179/?' + Math.random() }); await wait(1200)
check('the app opens on Today', (await title()) === 'Today', await title())
await click('Settings'); await click('Daily targets'); await wait(300)
check('a setting opens on its own page', (await title()) === 'Daily targets', await title())
await back(); check('Back goes from a setting to Settings', (await title()) === 'Settings', await title())
await back(); check('and from Settings to Today', (await title()) === 'Today', await title())
await click('Log food'); await wait(300); check('Log food opens on top', (await title()) === 'Log food', await title())
await click('Chat', false); await wait(300); check('Chat opens from there', (await title()) === 'Chat', await title())
await click('More ways'); await wait(200); await back()
check('Back closes the menu first', (await title()) === 'Chat' && !(await ev(`!!document.querySelector('[role=menu], [role=menuitem]')`)), await title())
await back(); check('then the chat goes back to Log food', (await title()) === 'Log food', await title())
await back(); check('and then to Today', (await title()) === 'Today', await title())
await click('Progress'); await wait(400); await back()
check('Back from another tab goes to Today', (await title()) === 'Today', await title())
finish()

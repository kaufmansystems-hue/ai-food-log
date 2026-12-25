// The app fills the real screen width on any phone, even with Android's "smallest width" set wider than normal:
// side spacing is about 3.5% of the width (8 to 16 px), the same for the header, cards and chat bar,
// and only tablets (768 px and up) get a centred column, at most 720 px. The last card scrolls clear of the chat bar.
import { DESKTOP, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, check, finish } = await openChrome(9437, S + '/shots-fill')
const DB = 'food-log-profile-test'
const H = 3_600_000, now = Date.now(), day = new Date(now).toLocaleDateString('en-CA')
const entry = (id, h, name, calories, meal, old = false) => ({ id, date: day, time: `${String(h).padStart(2, '0')}:00`, meal, name, grams: 100, calories, protein: 20, carbs: 30, fat: 10, createdAt: old ? now - 30 * 24 * H : now })
const rows = [entry('a', 8, 'Greek yogurt', 150, 'breakfast', true), entry('b', 13, 'Chicken salad', 420, 'lunch'), entry('c', 16, 'Almonds', 170, 'snack')]
const size = async (width, height = 800) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 }); await wait(500) }

/** Left and right gaps, in px, of the parts whose edges should line up. */
const EDGES = `(()=>{const o={};const m=(k,el)=>{if(!el)return;const r=el.getBoundingClientRect();o[k]=[Math.round(r.left),Math.round(innerWidth-r.right)]};
  const h=document.querySelector('main header');if(h){const s=getComputedStyle(h);const r=h.getBoundingClientRect();o.header=[Math.round(r.left+parseFloat(s.paddingLeft)),Math.round(innerWidth-r.right+parseFloat(s.paddingRight))]}
  m('card',document.querySelector('main .rounded-card'));m('chatbar',document.querySelector('input[aria-label="Ask Fuel Log anything"]').parentElement);return o})()`

try {
  await size(360)
  await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1800)
  await ev(`new Promise((res)=>{const q=indexedDB.open('${DB}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('entries','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('entries').put(r));t.oncomplete=()=>{d.close();res()}}})`)
  await send('Page.reload'); await wait(1800)

  for (const width of [320, 360, 412, 480, 600, 700]) {
    await size(width)
    await ev(`document.querySelector('main').scrollTo(0,0)`); await wait(200)
    const e = await ev(EDGES)
    const want = Math.min(16, Math.max(8, width * 0.035))
    const all = Object.values(e).flat()
    check(`${width} px: header, card and chat bar all found`, ['header', 'card', 'chatbar'].every((k) => e[k]), JSON.stringify(e))
    check(`${width} px: they fill the screen with the same side spacing, about ${want.toFixed(1)} px`, all.every((v) => Math.abs(v - want) <= 1), JSON.stringify(e))
    check(`${width} px: the bottom bar is full width`, (await ev(`document.querySelector('nav').getBoundingClientRect().width`)) === width)
    await ev(`document.querySelector('main').scrollTo(0,99999)`); await wait(300)
    const gap = await ev(`(()=>{const c=[...document.querySelectorAll('main [class*="rounded-card"]')].filter(e=>e.getBoundingClientRect().height>0).sort((a,b)=>b.getBoundingClientRect().bottom-a.getBoundingClientRect().bottom)[0];return document.querySelector('input[aria-label="Ask Fuel Log anything"]').parentElement.getBoundingClientRect().top-c.getBoundingClientRect().bottom})()`)
    check(`${width} px: at the bottom, the last card ends above the chat bar`, gap >= 8, gap)
    await shot(`fill-${width}`)
  }

  // Every main screen, at a phone size: the last thing on the page scrolls clear of the chat bar, and scrolling down
  // shows a slim bar at the top with the screen's name, search and settings.
  await size(360)
  for (const [tab, title] of [['Today', 'Today'], ['Fasting', 'Fasting'], ['Progress', 'Progress'], ['My Foods', 'My Foods'], ['Settings', null]]) {
    if (tab === 'Settings') { await ev(`document.querySelector('main').scrollTo(0,0)`); await wait(200); await click('Settings') } else await ev(`[...document.querySelectorAll('nav button')].find(b=>b.innerText.trim()===${JSON.stringify(tab)}).click()`)
    await wait(900)
    await ev(`document.querySelector('main').scrollTo(0,0)`); await wait(300)
    check(`${tab}: no top bar while at the top`, !(await ev(`!!document.querySelector('[aria-label="Top bar"]')`)))
    await ev(`document.querySelector('main').scrollTo(0,99999)`); await wait(500)
    const gap = await ev(`(()=>{const m=document.querySelector('main');let b=0;for(const e of m.querySelectorAll('*')){const r=e.getBoundingClientRect();if(r.height>0&&r.width>0&&getComputedStyle(e).visibility!=='hidden')b=Math.max(b,r.bottom)}return Math.round(document.querySelector('input[aria-label="Ask Fuel Log anything"]').parentElement.getBoundingClientRect().top-b)})()`)
    check(`${tab}: the last thing on the page scrolls clear of the chat bar`, gap >= 4, gap)
    const top = await ev(`(()=>{const h=document.querySelector('[aria-label="Top bar"]');return h?{text:h.innerText.trim(),top:Math.round(h.getBoundingClientRect().top),search:!!h.querySelector('[aria-label="Search foods"]'),gear:!!h.querySelector('[aria-label="Open settings"]')}:null})()`)
    if (title) {
      check(`${tab}: scrolled down, a slim bar is pinned at the top with the name, search and settings`, top && top.text === title && top.top === 0 && top.search && top.gear, JSON.stringify(top))
      if (tab === 'Today') await shot('fill-slim-today')
    } else check('Settings itself has no slim bar', !top)
  }
  await ev(`[...document.querySelectorAll('nav button')].find(b=>b.innerText.trim()==='Today').click()`); await wait(700)
  await ev(`document.querySelector('main').scrollTo(0,99999)`); await wait(400)
  await click('Open settings'); await wait(800)
  check('the slim bar\'s gear opens Settings', (await ev(`document.body.innerText`)).includes('Backups'))
  await ev(`[...document.querySelectorAll('nav button')].find(b=>b.innerText.trim()==='Fasting').click()`); await wait(700)
  await ev(`document.querySelector('main').scrollTo(0,99999)`); await wait(400)
  await click('Search foods'); await wait(800)
  check('the slim bar\'s search opens Search', await ev(`!!document.querySelector('main input[type=search], main input[placeholder*="Search" i]')`))
  await ev(`[...document.querySelectorAll('nav button')].find(b=>b.innerText.trim()==='Today').click()`); await wait(700)

  // A tablet: a centred column, at most 720 px, while the bottom bar stays full width.
  await size(1000, 1200)
  await ev(`document.querySelector('main').scrollTo(0,0)`); await wait(200)
  const t = await ev(EDGES)
  check('tablet: the content is a centred column of 720 px or less', t.card && Math.abs(t.card[0] - t.card[1]) <= 1 && 1000 - t.card[0] - t.card[1] <= 720 && 1000 - t.card[0] - t.card[1] >= 640, JSON.stringify(t))
  check('tablet: the chat bar lines up with the cards', t.chatbar && Math.abs(t.chatbar[0] - t.card[0]) <= 1, JSON.stringify(t))
  check('tablet: the bottom bar is full width', (await ev(`document.querySelector('nav').getBoundingClientRect().width`)) === 1000)
  await shot('fill-tablet')

  // A computer keeps its own layout, with the side menu.
  await send('Emulation.setDeviceMetricsOverride', DESKTOP); await send('Page.reload'); await wait(1800)
  check('computer: the side menu layout is unchanged', (await ev(`!!document.querySelector('aside, nav[aria-label]') && document.querySelector('main').getBoundingClientRect().left > 200`)), await ev(`document.querySelector('main').getBoundingClientRect().left`))
  await shot('fill-desktop')
} catch (e) {
  console.log('STOPPED', e.message)
}
finish()

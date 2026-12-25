// The app fills the real screen width on any phone, even with Android's "smallest width" set wider than normal:
// side spacing is 16 px, the same for the title, the colored blocks and the big Log food button,
// and only tablets (768 px and up) get a centred column, at most 720 px. The last card scrolls clear of the button.
import { DESKTOP, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, check, finish } = await openChrome(9437, S + '/shots-fill')
const DB = 'food-log-profile-test'
const H = 3_600_000, now = Date.now(), day = new Date(now).toLocaleDateString('en-CA')
const entry = (id, h, name, calories, meal, old = false) => ({ id, date: day, time: `${String(h).padStart(2, '0')}:00`, meal, name, grams: 100, calories, protein: 20, carbs: 30, fat: 10, createdAt: old ? now - 30 * 24 * H : now })
const rows = [entry('a', 8, 'Greek yogurt', 150, 'breakfast', true), entry('b', 13, 'Chicken salad', 420, 'lunch'), entry('c', 16, 'Almonds', 170, 'snack')]
const size = async (width, height = 800) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 }); await wait(500) }

/** Left and right gaps, in px, of the parts whose edges should line up. */
const EDGES = `(()=>{const o={};const m=(k,el)=>{if(!el)return;const r=el.getBoundingClientRect();o[k]=[Math.round(r.left),Math.round(innerWidth-r.right)]};
  m('title',document.querySelector('main h1')?.parentElement.parentElement.querySelector('h1'));m('card',document.querySelector('main .rounded-card'));m('button',[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Log food'));return o})()`

try {
  await size(360)
  await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1800)
  await ev(`new Promise((res)=>{const q=indexedDB.open('${DB}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('entries','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('entries').put(r));t.oncomplete=()=>{d.close();res()}}})`)
  await send('Page.reload'); await wait(1800)

  for (const width of [320, 360, 412, 480, 600, 700]) {
    await size(width)
    await ev(`document.querySelector('main').scrollTo(0,0)`); await wait(200)
    const e = await ev(EDGES)
    check(`${width} px: title, card and Log food button all found`, ['title', 'card', 'button'].every((k) => e[k]), JSON.stringify(e))
    check(`${width} px: they start 16 px in, and the card and button fill the width`, [e.title[0], ...e.card, ...e.button].every((v) => Math.abs(v - 16) <= 1), JSON.stringify(e))
    check(`${width} px: the bottom bar is full width`, (await ev(`document.querySelector('nav').getBoundingClientRect().width`)) === width)
    await ev(`document.querySelector('main').scrollTo(0,99999)`); await wait(300)
    const gap = await ev(`(()=>{const c=[...document.querySelectorAll('main [class*="rounded-card"]')].filter(e=>e.getBoundingClientRect().height>0).sort((a,b)=>b.getBoundingClientRect().bottom-a.getBoundingClientRect().bottom)[0];return [...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Log food').getBoundingClientRect().top-c.getBoundingClientRect().bottom})()`)
    check(`${width} px: at the bottom, the last card ends above the Log food button`, gap >= 8, gap)
    await shot(`fill-${width}`)
  }

  // Every main screen, at a phone size: the last thing on the page scrolls clear of the bar and buttons at the bottom.
  await size(360)
  for (const tab of ['Today', 'Fasting', 'Progress']) {
    await click(tab); await wait(700)
    await ev(`void document.querySelector('main').scrollTo(0,99999)`); await wait(500)
    const gap = await ev(`(()=>{const m=document.querySelector('main');const fixed=(e)=>{for(;e&&e!==m;e=e.parentElement)if(['fixed','sticky'].includes(getComputedStyle(e).position))return true;return false};let b=0,top=document.querySelector('nav').getBoundingClientRect().top;for(const e of document.querySelectorAll('main *, main ~ *')){const r=e.getBoundingClientRect();if(!r.height||!r.width||getComputedStyle(e).visibility==='hidden')continue;if(!m.contains(e)||fixed(e)){if(e.tagName==='BUTTON'&&r.top>innerHeight/2)top=Math.min(top,r.top);continue}b=Math.max(b,r.bottom)}return Math.round(top-b)})()`)
    check(`${tab}: the last thing on the page scrolls clear of the bottom`, gap >= 0, gap)
  }
  await click('Today'); await wait(500)

  // A tablet: a centred column, at most 720 px, while the bottom bar stays full width.
  await size(1000, 1200)
  await ev(`document.querySelector('main').scrollTo(0,0)`); await wait(200)
  const t = await ev(EDGES)
  check('tablet: the content is a centred column of 720 px or less', t.card && Math.abs(t.card[0] - t.card[1]) <= 1 && 1000 - t.card[0] - t.card[1] <= 720 && 1000 - t.card[0] - t.card[1] >= 640, JSON.stringify(t))
  check('tablet: the Log food button lines up with the cards', t.button && Math.abs(t.button[0] - t.card[0]) <= 1, JSON.stringify(t))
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

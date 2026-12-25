// Search results never jump under a finger: my foods show once typing pauses, online results only ever go below them
// in "More foods", a tap landing just as the list changes is ignored, and a tap while online results arrive picks the
// right food. Checked on Search, "What did you eat?", a Name box and the add-to-meal picker, at phone and desktop sizes.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'

const { send, ev, shot, click, text, check, finish } = await openChrome(9432, S + '/shots-searchjump')
await send('Emulation.setDeviceMetricsOverride', PHONE)
// The pretend food databases answer after 1.5 seconds, with foods that would sort in among mine.
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `const real = window.fetch.bind(window); window.__online = 0;
  window.fetch = async (u, o) => { u = String(u); if (/localhost:4179/.test(u)) return real(u, o);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const F = (fdcId, name, kcal) => ({ fdcId, name, per100g: { calories: kcal, protein: 20, carbs: 0, fat: 5 } });
    if (u.includes('/usda/search') || u.includes('/off/search')) {
      await new Promise((r) => setTimeout(r, 1500)); window.__online++;
      if (u.includes('/usda/search') && /chicken/i.test(u)) return J({ foods: [F(10, 'Chicken, broilers or fryers, breast, cooked', 165), F(11, 'Chicken, ground, raw', 143), F(12, 'Chicken, wing, fried', 290)] });
      return J({ foods: [], products: [] });
    }
    return J({ foods: [], products: [] }) }`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const put = (dbName, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const food = (id, name, kcal) => ({ id, name, per100g: { calories: kcal, protein: 25, carbs: 0, fat: 6 }, defaultServingGrams: 150, source: 'user', shared: true, updatedBy: 'test' })
await put('food-log-shared', 'foods', [food('sj1', 'Chicken thighs', 209), food('sj2', 'Chicken soup', 60), food('sj3', 'Chicken salad', 180)])
await send('Page.reload'); await wait(1500)

const setBox = (sel, v) => ev(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});const p=i.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}));i.focus()})()`)
const rows = () => ev(`[...document.querySelectorAll('[aria-label="Matching foods"] > li')].map(l=>l.innerText.split(String.fromCharCode(10))[0].trim())`)
/** Where a food's button is on screen, by its name. */
const at = (name) => ev(`(()=>{const b=[...document.querySelectorAll('[aria-label="Matching foods"] button')].find(b=>b.innerText.startsWith(${JSON.stringify(name)}));if(!b)return null;const r=b.getBoundingClientRect();return {x:Math.round(r.left+30),y:Math.round(r.top+r.height/2),top:r.top}})()`)
const tapAt = async (p) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 }) }
/** Waits in the page until online results show, then taps what is under that spot at once, as a finger would. */
const tapAsTheyArrive = (p) => ev(`new Promise((res)=>{const seen=()=>[...document.querySelectorAll('[aria-label="Matching foods"] button')].some(b=>b.innerText.startsWith('Chicken, '));
  const go=()=>{const el=document.elementFromPoint(${p.x},${p.y});const b=el&&el.closest('button');const name=b?b.innerText.split(String.fromCharCode(10))[0]:null;b&&b.click();res(name)};
  if(seen())return go();const o=new MutationObserver(()=>{if(seen()){o.disconnect();go()}});o.observe(document.body,{subtree:true,childList:true,characterData:true});setTimeout(()=>{o.disconnect();res('timeout')},5000)})`)
const sheetTitle = () => ev(`[...document.querySelectorAll('[role=dialog] h2')].map(h=>h.innerText).join(' | ')`)
const closeSheets = async () => { for (let i = 0; i < 3; i++) await ev(`[...document.querySelectorAll('button[aria-label="Close"]')].at(-1)?.click()`), await wait(200) }

try {
  // ---------- Search ----------
  await click('Search'); await wait(400)
  // Typing letter by letter: nothing flickers in until I pause.
  for (const part of ['c', 'ch', 'chi', 'chic', 'chick', 'chicke', 'chicken']) { await setBox('input[aria-label="Search for a food"]', part); await wait(90) }
  check('while I am still typing, no results flicker in', (await rows()).length === 0, await rows())
  await wait(450)
  let list = await rows()
  check('once I pause, my foods show at once, under "Your foods"', list[0] === 'YOUR FOODS' || /your foods/i.test(list[0]), list)
  check('with a fixed-height loading row where "More foods" will be', /more foods/i.test(list.join('|')) && (await ev(`!!document.querySelector('[aria-label="Matching foods"] li[aria-label="Searching online"]')`)) && (await ev(`document.querySelector('[aria-label="Matching foods"] li[aria-label="Searching online"]').getBoundingClientRect().height`)) === 44, list)
  const before = await at('Chicken thighs')
  const order = (await rows()).filter((r) => r.startsWith('Chicken'))
  await shot('01-search-yours-loading')

  // A tap at the very moment online results arrive never picks the wrong food.
  const picked = await tapAsTheyArrive(before)
  await wait(400)
  let title = await sheetTitle()
  check('a tap as online results arrive lands on the food that was there', picked === 'Chicken thighs', picked)
  check('and is either ignored, or opens that food, never another', title === '' || title.includes('Chicken thighs'), title)
  await closeSheets()
  const after = await at('Chicken thighs')
  check('my foods did not move when online results came', after && Math.abs(after.top - before.top) < 1, { before, after })
  list = await rows()
  check('my foods stay in the same order on top', JSON.stringify(list.filter((r) => r.startsWith('Chicken') && !r.startsWith('Chicken,')).slice(0, order.length)) === JSON.stringify(order), list)
  const moreAt = list.findIndex((r) => /more foods/i.test(r))
  check('online results only go below, under "More foods"', moreAt > list.indexOf('Chicken thighs') && list.slice(moreAt + 1).some((r) => r.startsWith('Chicken, ')) && !list.slice(0, moreAt).some((r) => r.startsWith('Chicken, ')), list)
  await shot('02-search-more-foods')
  // A normal tap a moment later picks the food under it.
  await tapAt(after); await wait(500)
  check('a tap once things are still opens the right food', (await sheetTitle()).includes('Chicken thighs'), await sheetTitle())
  await closeSheets()

  // ---------- "What did you eat?" on Today ----------
  await click('Today'); await wait(400)
  await setBox('textarea[aria-label="What did you eat?"], input[aria-label="What did you eat?"]', 'chicken'); await wait(450)
  const t1 = await at('Chicken thighs')
  list = await rows()
  check('"What did you eat?" shows Your foods first, with More foods loading below', /your foods/i.test(list[0]) && /more foods/i.test(list.join('|')), list)
  const p2 = await tapAsTheyArrive(t1); await wait(400)
  title = await sheetTitle()
  check('"What did you eat?": a tap as results arrive never picks another food', p2 === 'Chicken thighs' && (title === '' || title.includes('Chicken thighs')), { p2, title })
  await closeSheets()
  const t2 = await at('Chicken thighs')
  check('"What did you eat?": my food stayed put', t2 && Math.abs(t2.top - t1.top) < 1, { t1, t2 })
  await setBox('textarea[aria-label="What did you eat?"], input[aria-label="What did you eat?"]', ''); await wait(400)

  // ---------- A Name box (Quick add) ----------
  await click('More', false); await click('Quick add', false); await wait(300)
  await ev(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.innerText.trim().startsWith('Name'));const i=l.querySelector('input');i.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'chicken');i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await wait(450)
  list = await rows()
  check('a Name box has Your foods and More foods too', /your foods/i.test(list[0]) && /more foods/i.test(list.join('|')), list)
  const n1 = await at('Chicken salad')
  const p3 = await tapAsTheyArrive(n1); await wait(400)
  const nameNow = await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.trim().startsWith('Name')).querySelector('input').value`)
  check('a Name box: a tap as results arrive never fills in another food', p3 === 'Chicken salad' && ['chicken', 'Chicken salad'].includes(nameNow), { p3, nameNow })
  await shot('03-name-box')
  await closeSheets()

  // ---------- Add to a meal ----------
  // Each meal with food in it has its own Add food.
  await put('food-log-profile-test', 'entries', [{ id: 'sj-e', date: new Date().toLocaleDateString('en-CA'), meal: 'lunch', name: 'Rice', grams: 100, calories: 130, protein: 3, carbs: 28, fat: 0, createdAt: Date.now(), time: '12:00' }])
  await send('Page.reload'); await wait(1500)
  await ev(`[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Add food'))?.click()`); await wait(500)
  await setBox('input[aria-label="Find a food"]', 'chicken'); await wait(450)
  list = await rows()
  check('add to a meal: Your foods, then More foods', /your foods/i.test(list[0]) && /more foods/i.test(list.join('|')), list)
  const m1 = await at('Chicken soup')
  const p4 = await tapAsTheyArrive(m1); await wait(500)
  title = await sheetTitle()
  check('add to a meal: a tap as results arrive never picks another food', p4 === 'Chicken soup' && !/Chicken thighs|Chicken salad|Chicken, /.test(title), { p4, title })
  await closeSheets()

  // ---------- Desktop ----------
  await send('Emulation.setDeviceMetricsOverride', DESKTOP); await send('Page.reload'); await wait(1500)
  await click('Search'); await wait(300)
  await setBox('input[aria-label="Search for a food"]', 'chicken'); await wait(450)
  const d1 = await at('Chicken thighs')
  await wait(1800)
  const d2 = await at('Chicken thighs')
  check('on a computer too, my foods stay put when online results arrive', d1 && d2 && Math.abs(d1.top - d2.top) < 1, { d1, d2 })
  await shot('04-desktop-search')
} catch (e) {
  check('STOPPED', false, e.message)
}
finish()

// Part 2: Remaining or Eaten on the Today card.
export async function part2({ tag, seed, click, text, ev, dump, check, shot, wait, send, SITE }) {
  await seed()
  // On a computer the card is four number boxes across the top, with plain bars instead of the ring.
  const desk = tag === 'desktop'
  const D = `var desk=${desk};`
  const card = () => ev(D+`(()=>{const s=[...document.querySelectorAll('section')].find(s=>s.innerText.includes('Calories'));return desk?s.parentElement:s})()?.innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | ')`)
  let c = await card()
  check(`${tag}: Remaining is the default`, c.includes('Calories remaining') && c.includes('950') && c.includes('54g'), c)
  await click('Eaten'); await wait(250)
  c = await card()
  await shot(`${tag}-p2-eaten`)
  check(`${tag}: Eaten shows calories so far`, c.includes('Calories eaten') && c.includes('1,250') && c.includes('of 2,200 kcal'), c)
  check(`${tag}: Eaten shows macros against targets`, c.includes('96') && c.includes('of 150 g') && c.includes('Protein') && !c.includes('Protein left'), c)
  check(`${tag}: nothing overflows the card`, await ev(D+`(()=>{const s=(()=>{const s=[...document.querySelectorAll('section')].find(s=>s.innerText.includes('Calories'));return desk?s.parentElement:s})();return s.scrollWidth<=s.clientWidth&&document.documentElement.scrollWidth<=innerWidth})()`))
  const bars = () => ev(D+`(()=>{const s=[...document.querySelectorAll('section')].find(s=>s.innerText.includes('Calories'));return desk?s.parentElement:s})().querySelectorAll('.rounded-full.h-full').length`)
  check(`${tag}: progress bars stay`, (await bars()) === (desk ? 4 : 3), await bars())
  if (!desk) check(`${tag}: the calorie ring is drawn`, await ev(`!![...document.querySelectorAll('section')].find(s=>s.innerText.includes('Calories')).querySelector('svg circle[stroke="var(--color-accent)"]')`))
  check(`${tag}: under target is not red`, await ev(D+`!(()=>{const s=[...document.querySelectorAll('section')].find(s=>s.innerText.includes('Calories'));return desk?s.parentElement:s})().querySelector('.bg-danger')`))
  await send('Page.navigate', { url: SITE }); await wait(1200)
  c = await card()
  check(`${tag}: my choice is remembered`, c.includes('Calories eaten'), c)
  check(`${tag}: it is saved with the person`, (await dump()).settings[0]?.summaryView === 'eaten', (await dump()).settings)

  // over target
  await ev(`new Promise((res)=>{const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const t=d.transaction('entries','readwrite');const n=new Date();const day=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0');t.objectStore('entries').put({id:'big',date:day,meal:'dinner',name:'Huge meal',grams:900,calories:2000,protein:100,carbs:10,fat:5,createdAt:Date.now(),time:'18:00'});t.oncomplete=()=>{d.close();res()}}})`)
  await send('Page.navigate', { url: SITE }); await wait(1200)
  c = await card()
  await shot(`${tag}-p2-over`)
  check(`${tag}: over target still shows eaten`, c.includes('3,250') && c.includes('196'), c)
  const red = await ev(D+`[...(()=>{const s=[...document.querySelectorAll('section')].find(s=>s.innerText.includes('Calories'));return desk?s.parentElement:s})().querySelectorAll('.bg-danger')].length`)
  check(`${tag}: over target turns the bars or the ring red`, desk ? red === 2 : red === 1 && (await ev(`!![...document.querySelectorAll('section')].find(s=>s.innerText.includes('Calories')).querySelector('svg circle[stroke="var(--color-danger)"]')`)), red)
  check(`${tag}: and the numbers`, await ev(D+`(()=>{const s=[...document.querySelectorAll('section')].find(s=>s.innerText.includes('Calories'));return desk?s.parentElement:s})().querySelector('[data-calories]').classList.contains('text-danger')`))
  await click('Remaining'); await wait(250)
  c = await card()
  check(`${tag}: switching back works`, c.includes('Calories over') && c.includes('1,050'), c)
}

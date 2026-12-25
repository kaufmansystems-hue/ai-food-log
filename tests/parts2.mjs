// Part 2: what's left, or what I've eaten, on the Today card.
export async function part2({ tag, seed, click, ev, dump, check, shot, wait, send, SITE }) {
  await seed()
  // On a computer the card is four number boxes across the top.
  const desk = tag === 'desktop'
  const CARD = desk ? `document.querySelector('[data-calories]').closest('.grid')` : `document.querySelector('section[aria-label="Calories and macros"]')`
  const card = () => ev(`${CARD}?.innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | ')`)
  let c = await card()
  check(`${tag}: what's left is the default`, /calories left/i.test(c) && c.includes('950') && c.includes('54 g') && c.includes('Protein left'), c)
  await click(desk ? 'Show eaten' : 'Eaten'); await wait(250)
  c = await card()
  await shot(`${tag}-p2-eaten`)
  check(`${tag}: Eaten shows calories so far`, /calories eaten/i.test(c) && c.includes('1,250') && c.includes('of 2,200'), c)
  check(`${tag}: Eaten shows macros against targets`, c.includes('96') && c.includes('of 150') && c.includes('Protein') && !c.includes('Protein left'), c)
  check(`${tag}: nothing overflows the card`, await ev(`${CARD}.scrollWidth<=${CARD}.clientWidth&&document.documentElement.scrollWidth<=innerWidth`))
  const bars = (kind = '') => ev(`${CARD}.querySelectorAll('.rounded-full.h-full${kind}').length`)
  check(`${tag}: a bar for calories and each macro`, (await bars()) === 4, await bars())
  check(`${tag}: under target is not red`, (await bars('.bg-danger')) === 0)
  await send('Page.navigate', { url: SITE }); await wait(1200)
  c = await card()
  check(`${tag}: my choice is remembered`, /calories eaten/i.test(c), c)
  check(`${tag}: it is saved with the person`, (await dump()).settings[0]?.summaryView === 'eaten', (await dump()).settings)

  // over target
  await ev(`new Promise((res)=>{const q=indexedDB.open('ai-food-log');q.onsuccess=()=>{const d=q.result;const t=d.transaction('entries','readwrite');const n=new Date();const day=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0');t.objectStore('entries').put({id:'big',date:day,meal:'dinner',name:'Huge meal',grams:900,calories:2000,protein:100,carbs:10,fat:5,createdAt:Date.now(),time:'18:00'});t.oncomplete=()=>{d.close();res()}}})`)
  await send('Page.navigate', { url: SITE }); await wait(1200)
  c = await card()
  await shot(`${tag}-p2-over`)
  check(`${tag}: over target still shows eaten`, c.includes('3,250') && c.includes('196'), c)
  check(`${tag}: over target turns those bars red`, (await bars('.bg-danger')) === 2, await bars('.bg-danger'))
  check(`${tag}: and the number`, await ev(`document.querySelector('[data-calories]').classList.contains('text-danger')`))
  await click(desk ? 'Show left' : 'Remaining'); await wait(250)
  c = await card()
  check(`${tag}: switching back works`, /calories over/i.test(c) && c.includes('1,050'), c)
}

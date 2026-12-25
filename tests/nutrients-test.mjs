// Fiber, sugar and sodium: folded away on Today, unknown never counted as zero, optional targets in Settings (off by default).
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'
import { sumExtras } from '../src/services/nutrition.ts'

const { send, ev, shot, click, text, check, finish } = await openChrome(9419, S + '/shots-nutrients')
const s = sumExtras([{ fiber: 3, sodium: 100 }, { fiber: 2.5 }, {}])
check('totals only count foods that have a number', s.fiber.total === 5.5 && s.fiber.unknown === 1 && s.sodium.total === 100 && s.sodium.unknown === 2 && s.sugar.known === 0)

await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const put = (table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('food-log-profile-test');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const TODAY = await ev(`new Date().toLocaleDateString('en-CA')`)
const now = Date.now()
await put('entries', [
  { id: 'a', date: TODAY, meal: 'breakfast', name: 'Oats', grams: 60, calories: 228, protein: 8, carbs: 40, fat: 4, fiber: 6, sugar: 1, sodium: 2, createdAt: now - 7200e3, time: '08:00' },
  { id: 'b', date: TODAY, meal: 'lunch', name: 'Soup', grams: 300, calories: 180, protein: 9, carbs: 20, fat: 5, fiber: 4, sodium: 800, createdAt: now - 3600e3, time: '12:00' },
  { id: 'c', date: TODAY, meal: 'lunch', name: 'Typed sandwich', grams: 200, calories: 450, protein: 20, carbs: 45, fat: 18, createdAt: now - 3500e3, time: '12:05' },
])
await send('Page.reload'); await wait(1300)
const section = () => ev(`document.querySelector('[aria-label="More nutrients"]')?.innerText ?? ''`)
check('folded away by default, so the main card stays calm', (await text()).includes('More nutrients') && !(await section()))
await click('More nutrients'); await wait(300)
let t = await section()
check('fiber adds up the foods that have it', t.includes('10g'), t)
check('sugar: only one food has it', t.includes('1g') && /Sugar[\s\S]*2 unknown/.test(t), t)
check('sodium in mg', t.includes('802 mg'), t)
check('unknown is shown, never zero', t.includes('1 unknown') && (await text()).includes("isn't counted as zero"))
check('no targets unless set', (t.match(/no target/g) ?? []).length === 3)
await shot('01-nutrients-phone')
await send('Page.reload'); await wait(1200)
check('it stays open once opened', !!(await section()))

await click('Settings'); await click('Daily targets'); await wait(300)
check('targets are off by default', (await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Fiber (g)'))?.querySelector('input').value`)) === '')
await ev(`(()=>{const set=(l,v)=>{const i=[...document.querySelectorAll('label')].find(x=>x.innerText.trim().startsWith(l)).querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}))};set('Fiber (g)','30');set('Sodium (mg)','700')})()`); await wait(400)
await click('Today'); await wait(400)
t = await section()
check('a target shows on Today', t.includes('of 30 g') && t.includes('of 700 mg'), t)
check('going over a limit shows in red', await ev(`[...document.querySelectorAll('[aria-label="More nutrients"] p')].some(p=>p.innerText.includes('802 mg')&&getComputedStyle(p).color==='rgb(179, 38, 30)')`))
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(400)
check('desktop: shown too', !!(await section()))
await shot('02-nutrients-desktop')
finish()

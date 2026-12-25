// The chat's + button: a small menu sliding up from the bottom with Scan a barcode, Scan a label, Take a photo and
// Choose from photos. Whatever comes back is a draft card to check and log. A barcode that isn't found, or a label
// that can't be read, is said in the chat with a photo offered instead. Made-up data and a pretend AI only.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'
import { startWorker, SECRET } from './mf.mjs'

const w = await startWorker(8799)
const { send, ev, shot, click, byAria, text, chooseFiles, check, finish } = await openChrome(9433, S + "/shots-chatplus")

// A small made-up "photo".
const png = (() => {
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(16, 0); ihdr.writeUInt32BE(16, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc(16 * (1 + 16 * 3), 0x80)
  for (let y = 0; y < 16; y++) raw[y * 49] = 0
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
})()
const PHOTO = S + '/chatplus-plate.png'
writeFileSync(PHOTO, png)

// Open Food Facts knows one granola barcode and nothing else. A label read can be made to fail.
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__failLabel=false;const real=window.fetch.bind(window);window.fetch=async(u,o)=>{u=String(u);
    const J=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{'Content-Type':'application/json'}});
    if(u.includes('/api/v2/product/40000001'))return J({status:1,product:{code:'40000001',product_name:'Crunchy granola',brands:'Hilltop',serving_quantity:45,nutriments:{'energy-kcal_100g':450,proteins_100g:10,carbohydrates_100g:60,fat_100g:18}}});
    if(u.includes('openfoodfacts'))return J({status:0});
    if(window.__failLabel&&(u.includes('/ai/read-label')||u.includes('/ai/read-front')))return J({error:'Could not read a nutrition label from that photo'},502);
    return real(u,o)}`,
})
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.navigate', { url: 'http://localhost:4179/?chat' }); await wait(1500)
const put = (dbName, table, rows) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const t=d.transaction('${table}','readwrite');${JSON.stringify(rows)}.forEach(r=>t.objectStore('${table}').put(r));t.oncomplete=()=>{d.close();res()}}})`)
const all = (dbName, table) => ev(`new Promise((res)=>{const q=indexedDB.open('${dbName}');q.onsuccess=()=>{const d=q.result;const g=d.transaction('${table}').objectStore('${table}').getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
await put('food-log-shared', 'device', [{ id: 'main', workerUrl: w.url, appSecret: SECRET }])
await put('food-log-profile-test', 'settings', [{ id: 'main', calories: 2000, protein: 150, carbs: 200, fat: 60 }])
await send('Page.reload'); await wait(1800)

const menu = () => ev(`(()=>{const m=document.querySelector('[role=menu]');if(!m)return null;const r=m.getBoundingClientRect();const items=[...m.querySelectorAll('[role=menuitem]')].map(b=>({t:b.getAttribute('aria-label'),icon:!!b.querySelector('svg')}));return {items,bottom:Math.round(r.bottom),h:innerHeight,fits:r.left>=0&&r.right<=innerWidth+1&&document.documentElement.scrollWidth<=innerWidth}})()`)
const plus = () => ev(`(()=>{const p=document.querySelector('button[aria-label="More options"]');if(!p)return null;const a=p.getBoundingClientRect();return {round:getComputedStyle(p).borderRadius,same:a.width===40&&a.height===40,plus:!!p.querySelector('svg'),camera:!!document.querySelector('button[aria-label="Add a photo"]')}})()`)
const drafts = () => ev(`[...document.querySelectorAll('section[aria-label="Draft"]')].map(s=>s.innerText)`)
const lastMessage = () => ev(`[...document.querySelectorAll('[role=log] p')].at(-1)?.innerText ?? ''`)
/** A real tap on the screen at this spot. */
const tapAt = async (x, y) => {
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  await wait(300)
}
const NAMES = ['Scan a barcode', 'Scan a label', 'Take a photo', 'Choose from photos', 'Vitamins and minerals']

// ---- The button and the menu
const p = await plus()
check('the camera button is now a round + button, 40 px like the box beside it', p && p.plus && p.same && p.round !== '0px' && !p.camera, JSON.stringify(p))
check('the chat has no mic button: the keyboard has its own', !(await ev(`!!document.querySelector('button[aria-label="Speak"]')`)))
await click('More options'); await wait(400)
let m = await menu()
check('phone: + opens a menu with its choices, each with an icon', m && JSON.stringify(m.items.map((i) => i.t)) === JSON.stringify(NAMES) && m.items.every((i) => i.icon), JSON.stringify(m))
check('phone: the menu sits at the bottom and fits', m && m.bottom === m.h && m.fits, JSON.stringify(m))
await shot('1-menu-phone')
await tapAt(20, 200)
check('tapping outside the menu closes it', !(await menu()))

// ---- Scan a barcode: found
await click('More options'); await click('Scan a barcode'); await wait(500)
check('Scan a barcode opens the scanner, with the menu closed', (await ev(`!!document.querySelector('button[aria-label="Close scanner"]')`)) && !(await menu()))
await byAria('Barcode digits', '40000001'); await click('Look up'); await wait(1800)
let d = await drafts()
check('a found barcode becomes a draft card in the chat', d.length === 1 && /Crunchy granola/.test(d[0]) && /Log it/.test(d[0]) && /Scanned a barcode/.test(await text()), JSON.stringify(d))
check('at its serving size', /45 g|45g/.test(d[0]), d[0])
await shot('2-barcode-draft')
await click('Log it'); await wait(900)
const e1 = await all('food-log-profile-test', 'entries')
check('and it logs like a typed food', e1.some((e) => /Crunchy granola/.test(e.name) && e.grams === 45), JSON.stringify(e1.map((e) => [e.name, e.grams])))

// ---- Scan a barcode: not found
await click('More options'); await click('Scan a barcode'); await wait(500)
await byAria('Barcode digits', '99999999'); await click('Look up'); await wait(2500)
check('a barcode that isn\'t found is said in the chat', /couldn't find barcode 99999999/.test(await text()), (await text()).slice(-300))
check('with "Take a photo" and "Scan the label" offered', (await ev(`[...document.querySelectorAll('[role=log] button')].map(b=>b.innerText.trim()).join('|')`)).includes('Take a photo|Scan the label'))
await shot('3-barcode-missing')
await click('Scan the label'); await wait(500)
check('"Scan the label" opens the label scan for that barcode, asking for the front first', /Not in the food databases/.test(await text()) && /Product front/.test(await text()))
await chooseFiles('input[aria-label="Photo"]', [PHOTO]); await wait(1200)
await click('Take Nutrition Facts photo'); await chooseFiles('input[aria-label="Photo"]', [PHOTO]); await wait(1500)
await click('Save food'); await wait(1500)
d = await drafts()
check('a saved label becomes a draft card too', /Scanned a label/.test(await text()) && /Crunchy Granola Bar|Granola/.test(d.at(-1) ?? ''), JSON.stringify(d.at(-1)))
const saved = (await all('food-log-shared', 'foods')).find((f) => f.barcode === '99999999')
check('and the food is saved with the barcode, so it scans next time', saved?.source === 'label', JSON.stringify(saved))

// ---- Scan a label: can't be read
await ev('window.__failLabel=true')
await click('More options'); await click('Scan a label'); await wait(500)
check('Scan a label opens the two-photo label scan, front first', /Scan a nutrition label/.test(await text()) && /Product front/.test(await text()))
await click('Take Nutrition Facts photo'); await chooseFiles('input[aria-label="Photo"]', [PHOTO]); await wait(1500)
await click('Close'); await wait(500)
check('a label that can\'t be read is said in the chat, with a photo offered', /couldn't read that label/.test(await lastMessage()) && (await ev(`[...document.querySelectorAll('[role=log] button')].at(-1)?.innerText.trim()`)) === 'Take a photo', await lastMessage())
await ev('window.__failLabel=false')
const msgs = (await all('food-log-profile-test', 'chat')).length
await click('More options'); await click('Scan a label'); await wait(400); await click('Close'); await wait(400)
check('closing the label scan without trying says nothing', (await all('food-log-profile-test', 'chat')).length === msgs)

// ---- Take a photo, and Choose from photos
check('Take a photo uses the camera directly', await ev(`document.querySelector('input[aria-label="Camera photo"]').getAttribute('capture')==='environment'`))
check('Choose from photos uses the photo picker', await ev(`!document.querySelector('input[aria-label="Photo file"]').hasAttribute('capture')`))
await ev(`(()=>{window.__picked=[];for(const l of ['Camera photo','Photo file']){const i=document.querySelector('input[aria-label="'+l+'"]');i.click=()=>window.__picked.push(l)}})()`)
await click('More options'); await click('Take a photo'); await wait(200)
await click('More options'); await click('Choose from photos'); await wait(200)
check('each choice opens its own picker, and the menu closes', JSON.stringify(await ev('window.__picked')) === JSON.stringify(['Camera photo', 'Photo file']) && !(await menu()), JSON.stringify(await ev('window.__picked')))
await chooseFiles('input[aria-label="Camera photo"]', [PHOTO]); await wait(2500)
d = await drafts()
check('a camera photo becomes a draft card', d.length >= 3 && /Log it/.test(d.at(-1)) && (await ev(`!!document.querySelector('[role=log] img[alt="Photo I sent"]')`)), JSON.stringify(d.at(-1)))
await chooseFiles('input[aria-label="Photo file"]', [PHOTO]); await wait(2500)
check('a chosen photo becomes a draft card', (await drafts()).length === d.length + 1)

// ---- Desktop
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(600)
await click('More options'); await wait(400)
m = await menu()
check('desktop: the menu shows them all and fits', m && m.items.length === 5 && m.fits, JSON.stringify(m))
await shot('4-menu-desktop')
// Escape on a computer goes through the same closing list as the phone's Back button.
await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(300)
check('Escape (Back on the phone) closes the menu', !(await menu()))
check('desktop: nothing runs off the side', await ev('document.documentElement.scrollWidth <= innerWidth'))

// ---- The chat opened from Classic's floating button has the same + menu
await send('Emulation.setDeviceMetricsOverride', PHONE); await wait(400)
await put('food-log-profile-test', 'settings', [{ id: 'main', calories: 2000, protein: 150, carbs: 200, fat: 60, uiMode: 'classic' }])
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1800)
await click('Open chat'); await wait(600)
await click('More options'); await wait(400)
m = await menu()
check('the floating chat has the + menu too', m && m.items.length === 5 && m.bottom === m.h, JSON.stringify(m))
await shot('5-menu-floating')
await tapAt(20, 200)
check('tapping outside closes just the menu, not the chat', !(await menu()) && (await ev(`!!document.querySelector('[role=log]')`)))
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(600)
await click('More options'); await wait(400)
m = await menu()
check('desktop floating chat: the menu shows and fits', m && m.items.length === 5 && m.fits, JSON.stringify(m))
check('desktop floating chat: the menu opens inside the chat window, by the +', await ev(`(()=>{const m=document.querySelector('[role=menu]').getBoundingClientRect();const c=document.querySelector('[role=log]').getBoundingClientRect();return m.left>=c.left-1&&m.right<=c.right+1})()`))
await shot('6-menu-floating-desktop')
await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(300)
check('Escape (Back on the phone) closes just the menu, not the chat', !(await menu()) && (await ev(`!!document.querySelector('[role=log]')`)))

w.stop()
finish()

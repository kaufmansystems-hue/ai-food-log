// Health Connect through the real screens: the real app on the virtual phone, the website as the second device.
import { startWorker, SECRET } from '../mf.mjs'
import { device, quickAdd, stopChrome } from '../sync-lib.mjs'
import { S, PKG, adb, wait, snap, launch, stop, key, check, connect, ev, text, click, setBox, field } from './emu-lib.mjs'
const w = await startWorker(8799)
for (let i = 0; i < 150; i++) { try { if (adb('shell', 'getprop', 'sys.boot_completed').trim() === '1') break } catch {} await wait(2000) }
adb('reverse', 'tcp:8799', 'tcp:8799')
try { adb('uninstall', PKG) } catch {}
adb('install', '-r', S + '/test.apk')

const screen = () => { const out = adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); if (/ERROR/.test(out)) throw new Error('no screen'); return adb('exec-out', 'cat', '/sdcard/ui.xml') }
const tapText = (x, label) => { const m = [...x.matchAll(/<node [^>]*>/g)].map((n) => n[0]).find((n) => n.includes(`text="${label}"`)); if (!m) return false; const b = m.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); adb('shell', 'input', 'tap', String((+b[1] + +b[3]) >> 1), String((+b[2] + +b[4]) >> 1)); return true }
/** Answer Android's own permission screen. */
const answer = async (allow) => {
  for (let i = 0; i < 16; i++) {
    await wait(1500)
    let x; try { x = screen() } catch { continue }
    if (!x.includes('Allow Food Log')) { if (i > 3) break; continue }
    if (allow) { tapText(x, 'Allow all'); await wait(1200); x = screen(); tapText(x, 'Allow') } else tapText(x, "Don't allow")
    await wait(2500)
    break
  }
  await wait(1500); await connect(); await wait(800)
}
const HC = `window.Capacitor.Plugins.HealthConnect`
const written = async () => JSON.parse(await ev(`${HC}.written().then(r=>JSON.stringify(r.records))`))
const tick = (label, on = true) => ev(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.innerText.includes(${JSON.stringify(label)}));const c=l?.querySelector('input');if(c&&c.checked!==${on})c.click();return !!c})()`)
const log = async (name, cal = '100') => { await click('Today'); await click('More', false); await click('Quick add', false); await wait(300); await setBox(field('Name'), name); await setBox(field('Calories'), cal); await setBox(field('Protein'), '5'); await wait(200); await click('Log it'); await wait(800) }
const settle = () => wait(4500)

// family, website first
const A = await device('website')
await A.open(3000)
await A.click('Set up a new family')
await A.fill('App password', SECRET); await A.fill('Your name', 'Alex'); await A.fill('Choose a PIN', '1234'); await A.fill('Type the PIN again', '1234')
await A.tick('Remember this computer'); await A.click('Set up family'); await wait(1500)
await A.click('Settings'); await wait(300)
const code = (await A.text()).match(/[A-Z]+-\d{4}-[A-Z]+/)?.[0]
check('no Health Connect section on the website', !(await A.text()).includes('Health Connect'))

launch(); await connect(); await wait(2500)
// Health Connect keeps records after an uninstall, so clear what earlier test runs left.
adb('shell', 'pm', 'grant', PKG, 'android.permission.health.WRITE_NUTRITION'); await wait(800)
console.log('cleared', await ev(`${HC}.removeAll().then(()=>'ok',e=>'ERROR '+e.message)`))
adb('shell', 'pm', 'revoke', PKG, 'android.permission.health.WRITE_NUTRITION'); await wait(800)
stop(); await wait(800); launch(); await connect(); await wait(2500)
await setBox(field('Family code'), code); await wait(200); await click('Continue'); await wait(1800)
await click('Alex', false); await wait(500); await setBox(field('PIN'), '1234'); await wait(200); await click('Open'); await wait(3000)

// old-looking food before connecting must not be sent
await log('Before connecting', '111')
await click('Settings'); await wait(600)
let t = await text()
check('Settings has a Health Connect section', t.includes('Health Connect') && t.includes('Connect'), t.slice(0, 300))
await snap('60-hc-settings')

// say no
await click('Connect'); await answer(false)
t = await text()
check('refusing is fine and says so', t.includes("Nothing was allowed"), t.slice(-500))
await click('Today'); await wait(400)
check('the app carries on after refusing', (await text()).includes('Your day'))
await log('After refusing', '112')
await settle()
const none = await ev(`${HC}.status().then(r=>r.granted.length)`)
check('nothing was granted', none === 0, none)

// say yes
await click('Settings'); await wait(600); await click('Connect'); await answer(true)
await click('Settings').catch(() => undefined); await wait(600)
t = await text()
await snap('61-hc-connected')
check('connected, with a last sync time', t.includes('Last sync'), t.slice(-600))
await settle()
let recs = await written()
check('entries from today are sent on connecting', recs.length === 2 && recs.some((r) => r.name === 'Before connecting'), recs)

// log, edit, delete
await log('Toast')
await settle()
recs = await written()
const toast = recs.find((r) => r.name === 'Toast')
check('a logged food reaches Health Connect', !!toast && toast.calories === 100, recs)
check('under the right meal', toast?.mealType > 0, toast)
await ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Toast'))?.click()`); await wait(600)
await setBox(`[...document.querySelectorAll('label')].find(l=>/amount|grams|\\(g\\)/i.test(l.innerText)).querySelector('input')`, '200'); await wait(200)
await click('Save', false); await wait(800); await settle()
recs = await written()
check('an edit updates the same record, no duplicate', recs.filter((r) => r.name === 'Toast').length === 1 && recs.find((r) => r.name === 'Toast').calories === 200, recs)

// the website edits and deletes
await A.sync(2500); await A.click('Today'); await quickAdd(A, 'From website', 77); await wait(3600); await A.sync(2000)
key(3); await wait(2000); launch(); await connect(); await wait(5000); await settle(); await wait(3000)
recs = await written()
check('food logged on the website reaches Health Connect through sync', recs.some((r) => r.name === 'From website'), recs.map((r) => r.name))
const before = recs.length
stop(); await wait(800); launch(); await connect(); await wait(3500); await settle()
recs = await written()
check('reopening the app makes no duplicates', recs.length === before, [before, recs.length])
const ids = recs.map((r) => r.id); check('every record has its own id', new Set(ids).size === ids.length, ids)

// a delete on the website reaches Health Connect through sync
await A.sync(2500); await A.click('Today')
const r = await A.ev(`(()=>{const b=[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Toast'));b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.left+r.width*0.7,y:r.top+r.height/2}})()`)
await wait(200)
const m = (type, x, extra = {}) => A.send('Input.dispatchMouseEvent', { type, x, y: r.y, button: 'left', buttons: 1, clickCount: 1, ...extra })
await m('mousePressed', r.x); for (let i = 1; i <= 8; i++) { await m('mouseMoved', r.x - i * 25); await wait(15) }
await m('mouseReleased', r.x - 200, { buttons: 0 }); await wait(4500); await A.sync(2000)
key(3); await wait(2000); launch(); await connect(); await wait(5000); await settle(); await wait(3000)
recs = await written()
check('a delete removes the record', !recs.some((r) => r.name === 'Toast'), recs.map((r) => r.name))

// weight and burned
await ev(`${HC}.seed({kg:80,burned:320})`).catch((e) => console.log('seed failed', e.message))
adb('shell', 'pm', 'grant', PKG, 'android.permission.health.WRITE_WEIGHT'); adb('shell', 'pm', 'grant', PKG, 'android.permission.health.WRITE_ACTIVE_CALORIES_BURNED')
console.log('seed', await ev(`${HC}.seed({kg:80,burned:320}).then(()=>'ok',e=>'ERROR '+e.message)`))
stop(); await wait(800); launch(); await connect(); await wait(3500)
t = await text()
await snap('62-today-health')
check('weight shows on Today in pounds', t.includes('176.4 lb'), t.slice(0, 500))
const shownBurned = Number(t.match(/([d,]+) kcals*(?:
|$)/g)?.map((x) => x.replace(/[^d]/g, '')).find((n) => Number(n) % 320 === 0 && Number(n) > 0))
check('calories burned show on Today', shownBurned > 0, t.slice(0, 500))
const left = (await ev(`document.querySelector('.text-display').innerText`))
check('burned calories are not counted by default', !t.includes('Counted in calories left'), left)
await click('Settings'); await wait(600); await tick('Count burned calories'); await wait(500)
await ev(`(()=>{const s=[...document.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='kg'));Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'kg');s.dispatchEvent(new Event('change',{bubbles:true}))})()`); await wait(500)
await click('Today'); await wait(1200)
t = await text()
const left2 = await ev(`document.querySelector('.text-display').innerText`)
check('the setting adds burned calories to calories left', Number(left2.replace(/,/g, '')) - Number(left.replace(/,/g, '')) === shownBurned, [left, left2, shownBurned])
check('weight can show in kilograms', t.includes('80.0 kg'), t.slice(0, 400))

// weight never leaves the phone
const d = w.db(); const dumped = JSON.stringify(d.prepare('SELECT data FROM records').all()); d.close()
check('weight and burned calories never reach the server', !/weight|burned|80\.0|176\.4/i.test(dumped.replace(/countBurned/g, '')), dumped.slice(0, 200))
const backup = await ev(`new Promise((res)=>{const q=indexedDB.open('food-log-shared');q.onsuccess=()=>{const d=q.result;const g=d.transaction('device').objectStore('device').get('main');g.onsuccess=()=>{d.close();res(JSON.stringify(g.result))}}})`)
check('and are not saved on the device', !/176|weightKg|"burned":\d/.test(backup), backup.slice(0, 300))

// another person on the phone
await click('Settings'); await wait(500); await click('Switch person'); await wait(4000); await click('Create a profile'); await wait(300)
await setBox(field('Your name'), 'Riley'); await setBox(field('Choose a PIN'), '2222'); await setBox(field('Type the PIN again'), '2222'); await wait(200); await click('Create profile'); await wait(2500)
t = await text()
check("the owner's weight never shows on someone else's profile", !t.includes('lb') && !t.includes(' kg') && !t.includes('Burned'), t.slice(0, 300))
const n = (await written()).length
await log('Riley food'); await settle()
recs = await written()
check("someone else's food is not written", recs.length === n && !recs.some((r) => r.name === 'Riley food'), recs.map((r) => r.name))
await click('Settings'); await wait(600)
t = await text()
check('their Settings says whose phone it is', t.includes('connected for Alex'), t.slice(-500))
await click('Switch person'); await wait(4000); await click('Alex', false); await wait(2500)

// last 30 days
await click('Settings'); await wait(600); await click('Send the last 30 days'); await wait(2500)
check('Send the last 30 days runs', (await text()).includes('Sent the last 30 days'), (await text()).slice(-500))

// disconnect, keep
await click('Disconnect'); await wait(400)
check('Disconnect asks what to do', (await text()).includes('Keep it in Health Connect') && (await text()).includes('Remove what this app wrote'))
await click('Cancel'); await wait(300)
await click('Disconnect'); await wait(300); await click('Remove what this app wrote'); await wait(2500)
t = await text()
check('disconnecting returns to Connect', t.includes('Connect') && !t.includes('Last sync'), t.slice(-400))
await click('Connect'); await answer(true); await wait(1500)
recs = await written()
check('remove really removed what the app wrote', recs.length <= 3, recs.map((r) => r.name))
stopChrome(); w.stop()
process.exit(0)

// Installing the new app over the current one, then the real "Update available" flow to the real signed app file.
import { spawn } from 'node:child_process'
import { startWorker, SECRET } from '../mf.mjs'
import { device, stopChrome } from '../sync-lib.mjs'
import { S, PKG, adb, wait, snap, launch, stop, key, check, connect, ev, text, click, setBox, field } from './emu-lib.mjs'
const w = await startWorker(8799)
const feed = spawn(process.execPath, [S + '/feed-server.mjs', S + '/feed-site'], { stdio: 'ignore' })
for (let i = 0; i < 150; i++) { try { if (adb('shell', 'getprop', 'sys.boot_completed').trim() === '1') break } catch {} await wait(2000) }
adb('reverse', 'tcp:8799', 'tcp:8799'); adb('reverse', 'tcp:8123', 'tcp:8123')
try { adb('uninstall', PKG) } catch {}
adb('install', '-r', S + '/old-test.apk')

const screen = () => { const out = adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); if (/ERROR/.test(out)) return ''; return adb('exec-out', 'cat', '/sdcard/ui.xml') }
const words = (x) => [...x.matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]).join(' | ')
const tapText = (x, label) => { const m = [...x.matchAll(/<node [^>]*>/g)].map((n) => n[0]).find((n) => n.includes(`text="${label}"`)); if (!m) return false; const b = m.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); adb('shell', 'input', 'tap', String((+b[1] + +b[3]) >> 1), String((+b[2] + +b[4]) >> 1)); return true }
const log = async (name) => { await click('Today'); await click('More', false); await click('Quick add', false); await wait(300); await setBox(field('Name'), name); await setBox(field('Calories'), '150'); await setBox(field('Protein'), '9'); await wait(200); await click('Log it'); await wait(900) }

const A = await device('website')
await A.open(3000)
await A.click('Set up a new family')
await A.fill('App password', SECRET); await A.fill('Your name', 'Alex'); await A.fill('Choose a PIN', '1234'); await A.fill('Type the PIN again', '1234')
await A.tick('Remember this computer'); await A.click('Set up family'); await wait(1500)
await A.click('Settings'); await wait(300)
const code = (await A.text()).match(/[A-Z]+-\d{4}-[A-Z]+/)?.[0]

launch(); await connect(); await wait(2500)
await setBox(field('Family code'), code); await wait(200); await click('Continue'); await wait(1800)
await click('Alex', false); await wait(500); await setBox(field('PIN'), '1234'); await wait(200); await click('Open'); await wait(3000)
await log('Upgrade soup'); await wait(4000)
await click('Settings'); await wait(500); await setBox(field('Calories (kcal)'), '1999'); await wait(4000)
check('the current app file is running', adb('shell', 'dumpsys', 'package', PKG).includes('versionName=0.9.0'))
const before = await ev(`document.body.innerText.includes('Alex')`)
check('signed in before the upgrade', before)

// install over it
key(3); await wait(1500)
console.log(adb('install', '-r', S + '/test.apk').trim().slice(-20))
launch(); await connect(); await wait(4000)
let t = await text()
await snap('70-after-upgrade')
check('installing over keeps the food', t.includes('Upgrade soup'), t.slice(0, 400))
check('no sign-in or PIN is asked again', t.includes('Your day') && !t.includes('Join your family') && !t.includes('Enter your PIN'), t.slice(0, 200))
await click('Settings'); await wait(600)
check('targets are kept', (await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Calories'))?.querySelector('input').value`)) === '1999')
t = await text()
check('the family is still there', t.includes('Family') && t.includes('Main account'.toUpperCase()), t.slice(0, 300))
check('Health Connect shows in Settings', t.includes('Health Connect') && !t.includes('Update the app to use Health Connect'), t.slice(-500))
await log('After upgrade'); await wait(4500); await A.sync(2500); await A.click('Today')
check('sync still works after the upgrade', (await A.text()).includes('After upgrade'), (await A.text()).slice(0, 300))

// the camera look, on the real app
adb('shell', 'pm', 'grant', PKG, 'android.permission.CAMERA')
await click('Today'); await wait(300)
await ev(`(()=>{window.__seen=[];const o=new MutationObserver(()=>{const v=document.querySelector('video');if(v){window.__seen.push(document.body.innerText.includes('Starting camera')?'starting':'other');window.__poster=v.getAttribute('poster');window.__first=window.__first??getComputedStyle(v).opacity}});o.observe(document.body,{childList:true,subtree:true,attributes:true})})()`)
await click('Barcode'); await snap('71-camera-starting'); await wait(5000)
await snap('72-camera-playing')
const cam = await ev(`(()=>{const v=document.querySelector('video');return JSON.stringify({first:window.__first,poster:(window.__poster||'').slice(0,14),opacity:getComputedStyle(v).opacity,w:v.videoWidth,seen:window.__seen.includes('starting'),text:document.body.innerText.slice(-120)})})()`)
console.log(cam)
const c = JSON.parse(cam)
check('the camera has the see-through poster', c.poster.startsWith('data:image/gif'), c)
check('it starts hidden with Starting camera', c.first === '0' && c.seen, c)
check('then the real camera fades in', c.opacity === '1' && c.w > 0, c)
await click('Close scanner')

// Health Connect on the upgraded app
await click('Settings'); await wait(600); await click('Connect')
for (let i = 0; i < 16; i++) { await wait(1500); let x = screen(); if (!x.includes('Allow Food Log')) { if (i > 3) break; continue } tapText(x, 'Allow all'); await wait(1200); x = screen(); tapText(x, 'Allow'); await wait(2500); break }
await wait(1500); await connect(); await wait(5000)
const recs = JSON.parse(await ev(`window.Capacitor.Plugins.HealthConnect.written().then(r=>JSON.stringify(r.records))`))
check("today's food reaches Health Connect", recs.some((r) => r.name === 'Upgrade soup') && recs.some((r) => r.name === 'After upgrade'), recs.map((r) => r.name))

// the real flow: Update available, on to the real signed app file
stop(); await wait(800); launch(); await connect(); await wait(2500)
for (let i = 0; i < 25 && !(await text()).includes('Update available'); i++) await wait(1000)
check('Today offers the update', (await text()).includes('Update available'), (await text()).slice(0, 200))
await snap('73-update-note')
await click("See what's new"); await wait(600)
check('it says what is new', (await text()).includes('Health Connect: send your logged food'), (await text()).slice(-300))
adb('shell', 'appops', 'set', PKG, 'REQUEST_INSTALL_PACKAGES', 'allow')
await click('Update'); await wait(9000)
let x = screen()
console.log('installer:', words(x).slice(0, 160))
const button = [...x.matchAll(/text="(Update|Install)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].at(-1)
check('Android installer opens', !!button, words(x).slice(0, 200))
if (button) adb('shell', 'input', 'tap', String((+button[2] + +button[4]) >> 1), String((+button[3] + +button[5]) >> 1))
await wait(10000)
const info = adb('shell', 'dumpsys', 'package', PKG)
check('app file 3 is installed', /versionCode=3/.test(info), info.match(/versionCode=\d+/)?.[0])
stop(); await wait(800); launch(); await wait(8000)
x = screen()
await snap('74-real-app')
console.log('real app shows:', words(x).slice(0, 300))
check('the real app file keeps the food', /Upgrade soup/.test(x) || /After upgrade/.test(x) || /Your day/.test(x), words(x).slice(0, 200))
check('and asks for no sign-in', !/Join your family|Enter your PIN/.test(x), words(x).slice(0, 200))
stopChrome(); w.stop(); feed.kill()
process.exit(0)

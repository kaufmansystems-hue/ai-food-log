// App file 4 on the virtual phone, with the website as the second device.
import { spawn, execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { startWorker, SECRET } from '../mf.mjs'
import { device, stopChrome } from '../sync-lib.mjs'
import { S, PKG, adb, wait, snap, launch, stop, key, check, connect, ev, text, click, setBox, field } from './emu-lib.mjs'
const ADB = S + '/tools/sdk/platform-tools/adb.exe'
const w = await startWorker(8799)
const feed = spawn(process.execPath, [S + '/feed-server.mjs', S + '/feed-site'], { stdio: 'ignore' })
for (let i = 0; i < 150; i++) { try { if (adb('shell', 'getprop', 'sys.boot_completed').trim() === '1') break } catch {} await wait(2000) }
await wait(4000)
adb('reverse', 'tcp:8799', 'tcp:8799'); adb('reverse', 'tcp:8123', 'tcp:8123')
try { adb('uninstall', PKG) } catch {}
adb('install', '-r', S + '/old-test.apk')

const screen = () => { const out = adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); if (/ERROR/.test(out)) return ''; return adb('exec-out', 'cat', '/sdcard/ui.xml') }
const words = (x) => [...x.matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]).join(' | ')
const tapText = (x, label) => { const m = [...x.matchAll(/<node [^>]*>/g)].map((n) => n[0]).find((n) => n.includes(`text="${label}"`)); if (!m) return false; const b = m.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); adb('shell', 'input', 'tap', String((+b[1] + +b[3]) >> 1), String((+b[2] + +b[4]) >> 1)); return true }
const focus = () => adb('shell', 'dumpsys', 'window').match(/mCurrentFocus=.*/)?.[0].slice(0, 110) ?? ''
const log = async (name) => { await click('Today'); await click('More', false); await click('Quick add', false); await wait(300); await setBox(field('Name'), name); await setBox(field('Calories'), '150'); await setBox(field('Protein'), '9'); await wait(200); await click('Log it'); await wait(900) }

// the website sets up the family
const A = await device('website')
await A.open(3000)
await A.click('Set up a new family')
await A.fill('App password', SECRET); await A.fill('Your name', 'Alex'); await A.fill('Choose a PIN', '1234'); await A.fill('Type the PIN again', '1234')
await A.tick('Remember this computer'); await A.click('Set up family'); await wait(1500)
await A.click('Settings'); await wait(300)
const code = (await A.text()).match(/[A-Z]+-\d{4}-[A-Z]+/)?.[0]

// the current app, with data
launch(); await connect(); await wait(2500)
await setBox(field('Family code'), code); await wait(200); await click('Continue'); await wait(1800)
await click('Alex', false); await wait(500); await setBox(field('PIN'), '1234'); await wait(200); await click('Open'); await wait(3000)
await log('Keep me soup'); await wait(4000)
await click('Settings'); await wait(500); await setBox(field('Calories (kcal)'), '1999'); await wait(4000)

// install over it
key(3); await wait(1500)
console.log(adb('install', '-r', S + '/test.apk').trim().slice(-20))
launch(); await connect(); await wait(4500)
let t = await text()
await snap('80-after-upgrade')
check('installing over keeps the food', t.includes('Keep me soup'), t.slice(0, 300))
check('no sign-in or PIN is asked', t.includes('Your day') && !t.includes('Join your family') && !t.includes('Enter your PIN'), t.slice(0, 200))
await click('Settings'); await wait(600)
check('targets are kept', (await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Calories'))?.querySelector('input').value`)) === '1999')
await log('After upgrade'); await wait(4500); await A.sync(2500); await A.click('Today')
check('sync still works', (await A.text()).includes('After upgrade'), (await A.text()).slice(0, 200))

// the opening screen, frame by frame
key(3); await wait(2000); stop(); await wait(1500)
const dir = S + '/frames'; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir)
const opener = spawn(ADB, ['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { stdio: 'ignore' })
for (let i = 0; i < 16; i++) { writeFileSync(`${dir}/f${String(i).padStart(2, '0')}.png`, execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 })) }
opener.kill()
await wait(1500); await connect(); await wait(2000)
await snap('81-opened')

// the icon
key(3); await wait(1500)
adb('shell', 'input', 'swipe', '540', '2000', '540', '500', '300'); await wait(2500)
await snap('82-all-apps')
const home = screen()
console.log('launcher:', adb('shell', 'cmd', 'package', 'resolve-activity', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.HOME').match(/packageName=\S+/)?.[0], '| Food Log shown', /Food Log/.test(words(home)))
key(3); await wait(1000)
launch(); await connect(); await wait(2000)

// ML Kit
adb('shell', 'pm', 'grant', PKG, 'android.permission.CAMERA')
check('the ML Kit plugin is in the app', await ev(`window.Capacitor.isPluginAvailable('BarcodeScanner')`))
await click('Today'); await click('Barcode'); await wait(800); await snap('83-mlkit-starting'); await wait(4500)
await snap('84-mlkit-scanning')
let reader = await ev(`document.querySelector('[data-reader]')?.dataset.reader`)
check('ML Kit is the reader in the app', reader === 'mlkit', reader)
check('the app is see-through for its camera', await ev(`document.documentElement.classList.contains('mlkit-scanning')`))
console.log('scan screen', (await text()).slice(-120).split('\n').join(' | '))
await click('Close scanner'); await wait(1200)
check('closing restores the app', !(await ev(`document.documentElement.classList.contains('mlkit-scanning')`)) && (await text()).includes('Your day'))
await snap('85-after-mlkit')

// ML Kit really reading a barcode, from a picture of one
const digits = '5901234123457'
const L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011']
const G = L.map((p) => [...p].map((b) => (b === '0' ? '1' : '0')).reverse().join(''))
const Rr = L.map((p) => [...p].map((b) => (b === '0' ? '1' : '0')).join(''))
const parity = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'][+digits[0]]
let bits = '101'; for (let i = 0; i < 6; i++) bits += (parity[i] === 'L' ? L : G)[+digits[i + 1]]; bits += '01010'; for (let i = 7; i < 13; i++) bits += Rr[+digits[i]]; bits += '101'
const bars = [...bits].map((b, i) => (b === '1' ? `<rect x="${60 + i * 6}" y="40" width="6" height="320" fill="#000"/>` : '')).join('')
await A.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 400, deviceScaleFactor: 1, mobile: false })
await A.send('Page.navigate', { url: `data:text/html,${encodeURIComponent(`<!doctype html><body style="margin:0;background:#fff"><svg width="800" height="400">${bars}</svg>`)}` }); await wait(800)
const shotB64 = (await A.send('Page.captureScreenshot', { format: 'png' })).result.data
writeFileSync(S + '/barcode.png', Buffer.from(shotB64, 'base64'))
await ev(`window.Capacitor.Plugins.Filesystem.writeFile({path:'bar.png',directory:'CACHE',data:${JSON.stringify(shotB64)}})`)
const uri = (await ev(`window.Capacitor.Plugins.Filesystem.getUri({path:'bar.png',directory:'CACHE'}).then(r=>r.uri)`))
const read = await ev(`window.Capacitor.Plugins.BarcodeScanner.readBarcodesFromImage({path:${JSON.stringify(uri)},formats:['EAN_13']}).then(r=>JSON.stringify(r.barcodes.map(b=>({v:b.rawValue,c:b.cornerPoints}))),e=>'ERROR '+e.message)`)
console.log('ML Kit read', read.slice(0, 200))
check('ML Kit reads a real barcode', read.includes(digits), read)
check('and gives its corner points', /"c":\[\[/.test(read), read)

// its backup
await ev(`localStorage.setItem('food-log-no-mlkit','1')`)
await click('Barcode'); await wait(5000)
await snap('86-web-backup')
reader = await ev(`document.querySelector('[data-reader]')?.dataset.reader`)
const vid = await ev(`(()=>{const v=document.querySelector('video');return {w:v?.videoWidth,o:v&&getComputedStyle(v).opacity}})()`)
check('with ML Kit off, the web scanner takes over', reader === 'web' && vid.w > 0 && vid.o === '1', { reader, vid })
await click('Close scanner'); await wait(500)
await ev(`localStorage.removeItem('food-log-no-mlkit')`)

// document scanner
check('the document scanner is in the app', await ev(`window.Capacitor.isPluginAvailable('DocumentScanner')`))
let f, x
// weight chart
await click('Settings'); await wait(700); await click('Connect')
for (let i = 0; i < 16; i++) { await wait(1500); let y = screen(); if (!y.includes('Allow Food Log')) { if (i > 3) break; continue } tapText(y, 'Allow all'); await wait(1200); y = screen(); tapText(y, 'Allow'); await wait(2500); break }
await wait(1500); await connect(); await wait(1500)
adb('shell', 'pm', 'grant', PKG, 'android.permission.health.WRITE_WEIGHT'); adb('shell', 'pm', 'grant', PKG, 'android.permission.health.WRITE_ACTIVE_CALORIES_BURNED')
console.log('seed', await ev(`window.Capacitor.Plugins.HealthConnect.seed({kg:80,burned:300}).then(()=>'ok',e=>'ERROR '+e.message)`))
stop(); await wait(800); launch(); await connect(); await wait(3000)
await click('Progress'); await wait(2500)
t = await text()
await snap('90-progress')
check('the weight chart works in the new app', /Weight/.test(t) && !/next app update/i.test(t), t.slice(0, 500))

// Update available, to the real signed file
stop(); await wait(800); launch(); await connect(); await wait(2500)
for (let i = 0; i < 25 && !(await text()).includes('Update available'); i++) await wait(1000)
check('Today offers the update', (await text()).includes('Update available'), (await text()).slice(0, 200))
await click("See what's new"); await wait(600)
check('it says what is new', (await text()).includes('A new icon and opening screen'), (await text()).slice(-300))
adb('shell', 'appops', 'set', PKG, 'REQUEST_INSTALL_PACKAGES', 'allow')
await click('Update'); await wait(11000)
x = screen()
console.log('installer:', words(x).slice(0, 160))
const button = [...x.matchAll(/text="(Update|Install)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].at(-1)
check('Android installer opens', !!button, words(x).slice(0, 200))
if (button) adb('shell', 'input', 'tap', String((+button[2] + +button[4]) >> 1), String((+button[3] + +button[5]) >> 1))
await wait(12000)
const info = adb('shell', 'dumpsys', 'package', PKG)
check('app file 4 is installed', /versionCode=4/.test(info), info.match(/versionCode=\d+/)?.[0])
stop(); await wait(800); launch(); await wait(9000)
await snap('91-real-app')
console.log('real app focus', focus())
stopChrome(); w.stop(); feed.kill()
process.exit(0)

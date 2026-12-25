// Final checks with real taps on the virtual phone.
import { startWorker, SECRET } from '../mf.mjs'
import { device, stopChrome } from '../sync-lib.mjs'
import { S, PKG, adb, wait, snap, launch, stop, key, check, connect, ev, text, click, setBox, field } from './emu-lib.mjs'
const w = await startWorker(8799)
for (let i = 0; i < 150; i++) { try { if (adb('shell', 'getprop', 'sys.boot_completed').trim() === '1') break } catch {} await wait(2000) }
adb('reverse', 'tcp:8799', 'tcp:8799')
try { adb('uninstall', PKG) } catch {}
adb('install', '-r', S + '/test.apk')
const screen = () => { const out = adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); if (/ERROR/.test(out)) return ''; return adb('exec-out', 'cat', '/sdcard/ui.xml') }
const words = (x) => [...x.matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]).join(' | ')
const realTap = (x, label) => { const m = [...x.matchAll(/<node [^>]*>/g)].map((n) => n[0]).find((n) => n.includes(`text="${label}"`) || n.includes(`content-desc="${label}"`)); if (!m) return false; const b = m.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); adb('shell', 'input', 'tap', String((+b[1] + +b[3]) >> 1), String((+b[2] + +b[4]) >> 1)); return true }
const focus = () => adb('shell', 'dumpsys', 'window').match(/mCurrentFocus=.*/)?.[0].slice(0, 110) ?? ''
const inApp = () => focus().includes('foodlog/com.example.foodlog.MainActivity')
const backToApp = async () => { for (let i = 0; i < 4 && !inApp(); i++) { key(4); await wait(2200) } await connect(); await wait(800) }

const A = await device('website')
await A.open(3000)
await A.click('Set up a new family')
await A.fill('App password', SECRET); await A.fill('Your name', 'Alex'); await A.fill('Choose a PIN', '1234'); await A.fill('Type the PIN again', '1234')
await A.tick('Remember this computer'); await A.click('Set up family'); await wait(1500)
await A.click('Settings'); await wait(300)
const code = (await A.text()).match(/[A-Z]+-\d{4}-[A-Z]+/)?.[0]
launch(); await connect(); await wait(2500)
await snap('100-join')
await setBox(field('Family code'), code); await wait(200); await click('Continue'); await wait(1800)
await click('Alex', false); await wait(500); await setBox(field('PIN'), '1234'); await wait(200); await click('Open'); await wait(3000)

// ML Kit with the app's look around the camera
adb('shell', 'pm', 'grant', PKG, 'android.permission.CAMERA')
await click('Barcode'); await wait(12000)
await snap('101-mlkit-framed')
console.log('reader', await ev(`document.querySelector('[data-reader]')?.dataset.reader`))
await click('Close scanner'); await wait(1200)

// document scanner: not ready on this phone, so a real tap goes to the phone's camera or gallery
await click('Scan a nutrition label'); await wait(1500)
console.log('module ready:', await ev(`window.Capacitor.Plugins.DocumentScanner.isGoogleDocumentScannerModuleAvailable().then(r=>r.available,e=>'ERROR '+e.message)`))
let x = screen()
const ok = realTap(x, 'Take Nutrition Facts photo')
console.log('tapped for real', ok)
await wait(6000)
await snap('102-doc-not-ready')
let f = focus(); x = screen()
console.log('scanner not ready:', f, '::', words(x).slice(0, 220))
check('no Google error screen', !/Something went wrong/.test(words(x)), words(x).slice(0, 200))
check('the phone camera or gallery opens instead', !inApp(), f)
await backToApp()

await ev(`localStorage.setItem('food-log-no-doc-scanner','1')`)
x = screen(); realTap(x, 'Take Product front photo'); await wait(5000)
await snap('103-doc-off')
f = focus()
console.log('scanner off:', f)
check('with the scanner turned off, the same backup opens', !inApp(), f)
await backToApp()
await ev(`localStorage.removeItem('food-log-no-doc-scanner')`)
await click('Close').catch(() => undefined)

// Themed icon on the home screen
key(3); await wait(1500)
adb('shell', 'content', 'update', '--uri', 'content://com.google.android.apps.nexuslauncher.grid_control/icon_themed', '--bind', 'boolean_value:b:true')
adb('shell', 'input', 'swipe', '540', '2000', '540', '500', '300'); await wait(2500)
x = screen()
const m = [...x.matchAll(/<node [^>]*>/g)].map((n) => n[0]).find((n) => /(text|content-desc)="Food Log"/.test(n))
const b = m?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
console.log('icon at', b?.slice(1).join(','))
if (b) adb('shell', 'input', 'draganddrop', String((+b[1] + +b[3]) >> 1), String((+b[2] + +b[4]) >> 1), '540', '1100', '2500')
await wait(3000); key(3); await wait(2500)
await snap('104-home-themed')
stopChrome(); w.stop()
process.exit(0)

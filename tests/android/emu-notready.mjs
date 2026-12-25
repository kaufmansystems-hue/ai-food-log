import { PKG, adb, wait, snap, launch, stop, key, check, connect, ev, click } from './emu-lib.mjs'
const screen = () => { const out = adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); if (/ERROR/.test(out)) return ''; return adb('exec-out', 'cat', '/sdcard/ui.xml') }
const realTap = (x, label) => { const m = [...x.matchAll(/<node [^>]*>/g)].map((n) => n[0]).find((n) => n.includes(`text="${label}"`) || n.includes(`content-desc="${label}"`)); if (!m) return false; const b = m.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); adb('shell', 'input', 'tap', String((+b[1] + +b[3]) >> 1), String((+b[2] + +b[4]) >> 1)); return true }
const focus = () => adb('shell', 'dumpsys', 'window').match(/mCurrentFocus=.*/)?.[0].slice(0, 120) ?? ''
stop(); await wait(800); launch(); await connect(); await wait(3000)
console.log('flag', await ev(`localStorage.getItem('food-log-no-doc-scanner')`), 'module', await ev(`window.Capacitor.Plugins.DocumentScanner.isGoogleDocumentScannerModuleAvailable().then(r=>r.available)`))
await click('Scan a nutrition label'); await wait(1500)
let tapped = false; for (let i = 0; i < 8 && !tapped; i++) { await wait(1500); tapped = realTap(screen(), 'Take Product front photo') }; console.log('tapped', tapped)
await wait(6000)
const f = focus()
await snap('105-not-ready')
console.log(f)
check('scanner not ready: a real tap opens the phone picker, with no error', !f.includes('foodlog/com.example') && !/gms/.test(f), f)
key(4); await wait(2000)
process.exit(0)

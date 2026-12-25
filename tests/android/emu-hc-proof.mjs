// The proof: does Health Connect give full access to an app installed outside the Play Store?
import { S, PKG, adb, wait, snap, launch, check, connect, ev } from './emu-lib.mjs'
for (let i = 0; i < 150; i++) { try { if (adb('shell', 'getprop', 'sys.boot_completed').trim() === '1') break } catch {} await wait(2000) }
await wait(5000)
try { adb('uninstall', PKG) } catch {}
adb('install', '-r', S + '/test.apk')
console.log('installed by:', adb('shell', 'pm', 'list', 'packages', '-i', PKG).trim().slice(0, 100))
launch(); await connect(); await wait(2500)
const HC = `window.Capacitor.Plugins.HealthConnect`
const call = (m, a = {}) => ev(`${HC}.${m}(${JSON.stringify(a)}).then(r=>JSON.stringify(r),e=>'ERROR '+(e.message||e))`)
const st = await call('status')
console.log('status', st)
check('Health Connect is available', st.includes('"available"'), st)

const screen = () => { const out = adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); if (/ERROR/.test(out)) throw new Error('no screen yet'); return adb('exec-out', 'cat', '/sdcard/ui.xml') }
const words = (x) => [...x.matchAll(/text="([^"]+)"/g)].map((m) => m[1]).join(' | ')
const tap = (x, label) => { const m = [...x.matchAll(/<node [^>]*>/g)].map((n) => n[0]).find((n) => n.includes(`text="${label}"`)); if (!m) return false; const b = m.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); adb('shell', 'input', 'tap', String((+b[1] + +b[3]) >> 1), String((+b[2] + +b[4]) >> 1)); return true }

await ev(`(window.__r=null,${HC}.connect({kinds:['food','weight','burned']}).then(r=>window.__r=JSON.stringify(r),e=>window.__r='ERROR '+(e.message||e)),1)`)
let x = ''
const seen = []
for (let i = 0; i < 40; i++) {
  await wait(2500)
  try { x = screen() } catch { continue }
  const w = words(x)
  const focus = adb('shell', 'dumpsys', 'window').match(/mCurrentFocus=.*/)?.[0].slice(0, 90)
  console.log(i, focus, '::', w.slice(0, 240))
  if (focus?.includes('foodlog') && i > 3) break
  seen.push(w)
  if (/Allow all/.test(w) && !seen.flagged) { seen.flagged = true; await snap('50-hc-permissions'); tap(x, 'Allow all'); await wait(1500); continue }
  if (tap(x, 'Allow') || tap(x, 'Get started') || tap(x, 'Continue') || tap(x, 'Next') || tap(x, 'Done')) { await wait(2500) }
}
check('Android shows the Health Connect permission screen', seen.some((w) => /Allow|nutrition|Nutrition|Weight/i.test(w) && !w.includes('Your day')), seen.slice(0, 3))
await wait(1500); await connect(); await wait(800)
console.log('connect result:', await ev('window.__r'))
const s2 = await call('status')
console.log('status', s2)
const granted = JSON.parse(s2).granted ?? []
check('all three permissions were granted', ['food', 'weight', 'burned'].every((k) => granted.includes(k)), s2)

const entry = { id: 'proof-1', version: 1, name: 'Proof oats', meal: 'breakfast', at: Date.now() - 3600e3, offsetSeconds: 0, calories: 300, protein: 10, carbs: 50, fat: 5, fiber: 8, sugar: 1, sodium: 120 }
console.log('write', await call('write', { entries: [entry] }))
let w = JSON.parse(await call('written'))
console.log(JSON.stringify(w).slice(0, 400))
check('a record was written', w.records?.length === 1 && w.records[0].name === 'Proof oats' && w.records[0].calories === 300, w)
check('with fiber, sugar and sodium', w.records[0].fiber === 8 && Math.abs(w.records[0].sodium - 0.12) < 1e-6, w.records[0])
check('with its meal', w.records[0].mealType === 1, w.records[0])
await call('write', { entries: [{ ...entry, version: 2, calories: 450 }] })
w = JSON.parse(await call('written'))
check('an edit replaces it, no duplicate', w.records.length === 1 && w.records[0].calories === 450, w)
await call('write', { entries: [{ ...entry, version: 1, calories: 999 }] })
w = JSON.parse(await call('written'))
check('an older version cannot overwrite it', w.records.length === 1 && w.records[0].calories === 450, w)
await call('remove', { ids: ['proof-1'] })
w = JSON.parse(await call('written'))
check('a delete removes it', w.records.length === 0, w)
const r = await call('read', { from: Date.now() - 86400e3, to: Date.now() })
console.log('read', r)
check('reading weight and burned calories is allowed', !r.startsWith('ERROR'), r)
process.exit(0)

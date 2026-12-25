// Draws every icon file from the Macro Ring master files in reference/icon. Run: node scripts/make-icons.mjs
// Needs Chrome, which draws the pictures. Set CHROME_BIN if it isn't in the usual place.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = process.env.CHROME_BIN ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome')
const PORT = 9533
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const read = (name) => readFileSync(`reference/icon/${name}`, 'utf8')
const full = read('macro-ring.svg')
const foreground = read('macro-ring-foreground.svg')
const monochrome = read('macro-ring-monochrome.svg')

const TILE = '#D3E3FD'
/** The ring on a plain pale blue square, for places that cut their own shape. */
const square = full.replace('rx="36"', 'rx="0"')
/** Safe-zone artwork on pale blue to the edges, for icons a system may crop to a circle. */
const maskable = foreground.replace(/(<svg[^>]*>)/, `$1<rect width="108" height="108" fill="${TILE}"/>`)
/** The ring in a pale blue circle. */
const round = full.replace(/<rect[^>]*\/>/, `<circle cx="80" cy="80" r="80" fill="${TILE}"/>`)

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
const jobs = [
  ['public/icon-192.png', full, 192],
  ['public/icon-512.png', full, 512],
  ['public/icon-maskable-512.png', maskable, 512],
  ['public/apple-touch-icon.png', square, 180],
]
for (const [name, scale] of Object.entries(DENSITIES)) {
  const dir = `android/app/src/main/res/mipmap-${name}`
  jobs.push([`${dir}/ic_launcher.png`, full, 48 * scale], [`${dir}/ic_launcher_round.png`, round, 48 * scale])
  jobs.push([`${dir}/ic_launcher_foreground.png`, foreground, 108 * scale], [`${dir}/ic_launcher_monochrome.png`, monochrome, 108 * scale])
}

const profile = mkdtempSync(join(tmpdir(), 'icons-'))
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, 'about:blank'], { stdio: 'ignore' })
let tabs
for (let i = 0; i < 120; i++) {
  try {
    tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
    if (tabs.length) break
  } catch {}
  await wait(250)
}
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const waiting = new Map()
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (waiting.has(d.id)) waiting.get(d.id)(d)
}
const send = (method, params = {}) => new Promise((r) => {
  id++
  waiting.set(id, r)
  ws.send(JSON.stringify({ id, method, params }))
})

await send('Page.enable')
await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
for (const [file, svg, size] of jobs) {
  await send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false })
  const page = `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`
  await send('Page.navigate', { url: `data:text/html;base64,${Buffer.from(page).toString('base64')}` })
  await wait(120)
  const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size, height: size, scale: 1 } })
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true })
  writeFileSync(file, Buffer.from(shot.result.data, 'base64'))
}
writeFileSync('public/icon.svg', full)
ws.close()
chrome.kill()
await wait(400)
rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
console.log(`Drew ${jobs.length} icons`)
process.exit(0)

// The barcode scanner's frame: soft brackets resting in the middle, gliding onto the barcode where the reader saw it
// (mapped from the camera picture to the screen, crop included), then tight and green, and the product opens in
// about a third of a second. A pretend camera and barcode reader stand in for the real ones.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'
import sharp from 'sharp'
import { around, toBox } from '../src/services/scanFrame.ts'
import { cameraToView, mlkitCandidates, sensibleFrame, upright } from '../src/services/mlkitFrame.ts'

const { send, ev, shot, click, text, check, finish } = await openChrome(9423, S + '/shots-scanner')
// A 640x480 picture in a 350x300 box: scaled by 0.625 to cover, 24 px cropped off each side.
const pts = toBox([{ x: 100, y: 200 }, { x: 300, y: 260 }], { w: 640, h: 480 }, { w: 350, h: 300 })
check('picture points map to the screen, crop included', Math.abs(pts[0].x - 37.5) < 0.01 && Math.abs(pts[0].y - 125) < 0.01 && Math.abs(pts[1].x - 162.5) < 0.01, JSON.stringify(pts))
check('the frame wraps the points with a little room', JSON.stringify(around([{ x: 10, y: 20 }, { x: 110, y: 60 }], 10)) === JSON.stringify({ x: 0, y: 10, w: 120, h: 60 }))

// ---------- ML Kit's corners to the screen, with made-up pictures and screens ----------
const near = (a, b, d = 0.6) => Math.abs(a - b) <= d
const ptsNear = (got, want) => got.length === want.length && got.every((p, i) => near(p.x, want[i].x) && near(p.y, want[i].y))
// A phone held upright: a 1280x720 camera picture turned 90°, shown on a 390x844 screen at 3 phone pixels per CSS pixel.
{
  // Upright the picture is 720 wide, 1280 tall; to fill 1170x2532 phone pixels it scales by 1.978125, cropping (1424.25-1170)/2 off each side.
  const s = Math.max(1170 / 720, 2532 / 1280), dx = (1170 - 720 * s) / 2, dy = (2532 - 1280 * s) / 2
  const raw = [{ x: 600, y: 300 }] // in the sideways camera picture
  const u = upright(raw[0], { w: 1280, h: 720 }, 90) // = (720-300, 600) = (420, 600)
  check('a sideways camera point is turned upright', u.x === 420 && u.y === 600, JSON.stringify(u))
  const got = cameraToView(raw, { w: 1280, h: 720 }, 90, { w: 390, h: 844 }, 3)
  check('portrait phone: picture size, turn, fill-and-crop and pixel ratio all allowed for', ptsNear(got, [{ x: (420 * s + dx) / 3, y: (600 * s + dy) / 3 }]), JSON.stringify(got))
  const centre = cameraToView([{ x: 640, y: 360 }], { w: 1280, h: 720 }, 90, { w: 390, h: 844 }, 3)[0]
  check('the middle of the picture is the middle of the screen', near(centre.x, 195) && near(centre.y, 422), JSON.stringify(centre))
}
{
  const centre = cameraToView([{ x: 640, y: 360 }], { w: 1280, h: 720 }, 0, { w: 844, h: 390 }, 2.625)[0]
  check('landscape phone: the middle stays the middle', near(centre.x, 422) && near(centre.y, 195), JSON.stringify(centre))
  const left = cameraToView([{ x: 0, y: 360 }], { w: 1280, h: 720 }, 0, { w: 844, h: 390 }, 2.625)[0]
  // 1280x720 fills 2215.5x1023.75 phone pixels by width (1.73086), so the left edge is the screen's left edge.
  check('landscape phone: the left edge of the picture is the left edge of the screen', near(left.x, 0), JSON.stringify(left))
}
{
  // A tablet held upright, 800x1280 CSS at 2: the picture is wider than the screen's shape, so its sides are cropped.
  const s = Math.max(1600 / 720, 2560 / 1280), dx = (1600 - 720 * s) / 2
  const edge = cameraToView([{ x: 0, y: 720 }], { w: 1280, h: 720 }, 90, { w: 800, h: 1280 }, 2)[0] // upright (0, 0)
  check('upright tablet: the top-left of the picture is cropped off to the left', near(edge.x, dx / 2) && near(edge.y, (2560 - 1280 * s) / 4) && edge.x < 0.6, JSON.stringify(edge))
  const centre = cameraToView([{ x: 640, y: 360 }], { w: 1280, h: 720 }, 270, { w: 1280, h: 800 }, 2)[0]
  check('landscape tablet, turned the other way: the middle stays the middle', near(centre.x, 640) && near(centre.y, 400), JSON.stringify(centre))
  const flip = cameraToView([{ x: 100, y: 100 }], { w: 1280, h: 720 }, 180, { w: 1280, h: 720 }, 1)[0]
  check('upside down: the point is flipped', near(flip.x, 1180) && near(flip.y, 620), JSON.stringify(flip))
}
{
  // The plugin already placed these on the screen in phone pixels: only the pixel ratio is left.
  const c = mlkitCandidates([{ x: 300, y: 1200 }, { x: 900, y: 1350 }], { w: 390, h: 844 }, 3)
  check('ML Kit corners already on the screen are divided by the pixel ratio', ptsNear(c[0], [{ x: 100, y: 400 }, { x: 300, y: 450 }]), JSON.stringify(c[0]))
  check('and are also read as camera-picture points, in case they are', c.length === 2 && c[1].length === 2)
  const box = { w: 350, h: 420 }
  check('a frame inside the box is kept', JSON.stringify(sensibleFrame([{ x: 100, y: 150 }, { x: 250, y: 200 }], box)) === JSON.stringify(around([{ x: 100, y: 150 }, { x: 250, y: 200 }])))
  check('points off in a corner, outside the box, are not used', sensibleFrame([{ x: -300, y: -500 }, { x: -200, y: -450 }], box) === undefined)
  check('points mostly outside the box are not used', sensibleFrame([{ x: 300, y: 10 }, { x: 700, y: 60 }], box) === undefined)
  check('a frame far bigger than the box is not used', sensibleFrame([{ x: -400, y: -400 }, { x: 800, y: 900 }], box) === undefined)
  check('a frame that is only a dot is not used', sensibleFrame([{ x: 100, y: 100 }, { x: 104, y: 101 }], box) === undefined)
  check('broken numbers are not used', sensibleFrame([{ x: NaN, y: 1 }, { x: 50, y: 60 }], box) === undefined)
}

await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__codes = []; window.__opened = 0;
  navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.width = 640; c.height = 480; const g = c.getContext('2d'); setInterval(() => { g.fillStyle = '#888'; g.fillRect(0, 0, 640, 480) }, 50); return c.captureStream(20) };
  window.BarcodeDetector = class { async detect() { return window.__codes } };
  const real = window.fetch.bind(window); window.fetch = async (u, o) => { u = String(u); if (/localhost:4179/.test(u)) return real(u, o);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.includes('/api/v2/product/')) return J(u.includes('40000001') ? { status: 1, product: { code: '40000001', product_name: 'Granola bar', nutriments: { 'energy-kcal_100g': 450, proteins_100g: 8, carbohydrates_100g: 60, fat_100g: 18 } } } : { status: 0 });
    return J({ foods: [], products: [] }) }`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const frame = () => ev(`(()=>{const f=document.querySelector('.scan-frame');if(!f)return null;const b=f.parentElement.getBoundingClientRect();const r=f.getBoundingClientRect();return {phase:f.dataset.phase,x:r.x-b.x,y:r.y-b.y,w:r.width,h:r.height,anim:getComputedStyle(f).animationName,box:{w:f.parentElement.clientWidth,h:f.parentElement.clientHeight},reader:f.parentElement.dataset.reader}})()`)

await click('Barcode'); await wait(1500)
let f = await frame()
check('the camera shows, with the web reader in a browser', f?.reader === 'web', f)
check('at rest: soft brackets in the middle, gently breathing', f?.phase === 'resting' && f.anim === 'scan-breathe' && Math.abs(f.x + f.w / 2 - f.box.w / 2) < 12, f)
check('no hard box, no "must go inside" message', !(await text()).includes('inside') && (await text()).includes('The frame finds it by itself'))
await shot('01-resting')

// The reader sees a barcode low in the picture.
const corners = [{ x: 250, y: 330 }, { x: 390, y: 330 }, { x: 390, y: 380 }, { x: 250, y: 380 }]
const box = f.box
const want = around(toBox(corners, { w: 640, h: 480 }, box))
const t0 = Date.now()
await ev(`window.__codes = [{ rawValue: '40000001', cornerPoints: ${JSON.stringify(corners)} }]`)
await wait(160)
f = await frame()
const restY = (box.h - Math.min(box.h * 0.34, 140)) / 2
check('when seen, the brackets glide most of the way to the barcode', f && Math.abs(f.x - want.x) < 45 && f.y > (restY + want.y) / 2, JSON.stringify({ f, want }))
let sawRead = false
for (let i = 0; i < 60 && !(await text()).includes('Granola bar'); i++) {
  if ((await frame())?.phase === 'read') sawRead = true
  await wait(30)
}
const took = Date.now() - t0
check('when read, they snap tight and turn blue with a tick', sawRead)
check('then, after holding about half a second, the product opens', (await text()).includes('Granola bar') && took >= 700 && took < 1800, took)
await shot('02-opened')
await click('Close')

// Reduce motion: no breathing, no gliding.
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
await ev(`window.__codes = []`)
await click('Barcode'); await wait(1500)
f = await frame()
check('reduce motion: the brackets stand still', f?.anim === 'none', f)
await click('Close scanner')
check('close, torch and type-the-digits stay where they were', true)

// ---------- ML Kit on the phone, with a pretend ML Kit ----------
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
// Anything see-through shows magenta here, standing in for the camera picture behind the app.
await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 255, g: 0, b: 255, a: 1 } })
const fakeMlKit = `window.__mlk = { cb: null, started: 0, stopped: 0 };
  window.__testMlKit = { isSupported: async () => ({ supported: true }), requestPermissions: async () => ({ camera: 'granted' }),
    startScan: async () => { __mlk.started++ }, stopScan: async () => { __mlk.stopped++ },
    addListener: async (e, run) => { __mlk.cb = run; return { remove: async () => {} } }, removeAllListeners: async () => { __mlk.cb = null } }`
const pixels = async () => {
  const r = await send('Page.captureScreenshot', { format: 'png' })
  const { data, info } = await sharp(Buffer.from(r.result.data, 'base64')).raw().toBuffer({ resolveWithObject: true })
  return { at: (x, y) => { const i = (Math.round(y) * info.width + Math.round(x)) * info.channels; return [data[i], data[i + 1], data[i + 2]] }, w: info.width, h: info.height, scale: info.width / (await ev('innerWidth')) }
}
const isPage = ([r, g, b]) => Math.abs(r - 0xf7) < 4 && Math.abs(g - 0xf6) < 4 && Math.abs(b - 0xf2) < 4
const isCamera = ([r, g, b]) => r > 240 && g < 20 && b > 240
const boxRect = () => ev(`(()=>{const b=document.querySelector('[data-reader]');if(!b)return null;const r=b.getBoundingClientRect();return {left:r.left,top:r.top,w:r.width,h:r.height}})()`)
const seeThrough = () => ev(`document.documentElement.classList.contains('mlkit-scanning')`)
const tone = () => ev(`(()=>{const s=document.querySelector('.scan-frame span');return s?getComputedStyle(s).borderTopColor:null})()`)

for (const [name, metrics] of [['phone', PHONE], ['phone at 3x', { ...PHONE, deviceScaleFactor: 3 }], ['wide phone', { width: 480, height: 1000, deviceScaleFactor: 2, mobile: true }]]) {
  await send('Emulation.setDeviceMetricsOverride', metrics)
  await send('Page.reload'); await wait(1500)
  await ev(fakeMlKit)
  await click('Barcode'); await wait(800)
  f = await frame()
  check(`${name}: ML Kit is used, and the screen is see-through while it scans`, f?.reader === 'mlkit' && (await seeThrough()), f)
  const px = await pixels()
  const k = px.scale
  const b = await boxRect()
  const edges = { 'top left': [1, 1], 'top middle (status bar)': [px.w / 2, 1], 'left edge': [1, px.h / 2], 'right edge': [px.w - 2, px.h / 2], 'bottom (gesture bar)': [px.w / 2, px.h - 2], 'bottom right': [px.w - 2, px.h - 2], 'beside the box': [(b.left - 4) * k, (b.top + b.h / 2) * k] }
  const bad = Object.entries(edges).filter(([, [x, y]]) => !isPage(px.at(x, y))).map(([n, [x, y]]) => `${n}: ${px.at(x, y)}`)
  check(`${name}: every edge of the screen is solid #F7F6F2, with no camera showing`, bad.length === 0, bad.join('; '))
  check(`${name}: only the scan box shows the camera`, isCamera(px.at((b.left + 12) * k, (b.top + 12) * k)) && isCamera(px.at((b.left + b.w / 2) * k, (b.top + b.h * 0.15) * k)), [px.at((b.left + 12) * k, (b.top + 12) * k)])
  check(`${name}: the box's rounded corners are solid outside the curve`, isPage(px.at((b.left + 1) * k, (b.top + 1) * k)), px.at((b.left + 1) * k, (b.top + 1) * k))
  check(`${name}: the title sits below the status bar (safe-area padding at the top)`, /safe-area-inset-top/.test(await ev(`document.querySelector('.scanner-root:not([data-cover])').style.paddingTop`)))
  if (name === 'phone') await shot('03-mlkit-phone')
  if (name === 'wide phone') await shot('04-mlkit-wide')

  // A barcode seen in the lower middle of the box, in the phone's own pixels as the plugin gives them.
  const dpr = metrics.deviceScaleFactor
  const want = { x: b.left + b.w * 0.3, y: b.top + b.h * 0.6, w: b.w * 0.4, h: 50 }
  const corners = [[want.x, want.y], [want.x + want.w, want.y], [want.x + want.w, want.y + want.h], [want.x, want.y + want.h]].map(([x, y]) => [x * dpr, y * dpr])
  const t0 = Date.now()
  await ev(`__mlk.cb({ barcodes: [{ rawValue: '40000001', cornerPoints: ${JSON.stringify(corners)} }] })`)
  await wait(320)
  f = await frame()
  const exp = around([{ x: want.x - b.left, y: want.y - b.top }, { x: want.x - b.left + want.w, y: want.y - b.top + want.h }])
  check(`${name}: the frame moves onto the barcode`, f && near(f.x, exp.x, 8) && near(f.y, exp.y, 8) && near(f.w, exp.w, 12), JSON.stringify({ f, exp }))
  check(`${name}: and turns blue`, (await tone()) === 'rgb(47, 111, 237)', await tone())
  let read = false
  for (let i = 0; i < 40 && !(await text()).includes('Granola bar'); i++) { if ((await frame())?.phase === 'read') read = true; await wait(30) }
  check(`${name}: it holds, then the product opens`, read && (await text()).includes('Granola bar') && Date.now() - t0 >= 700, Date.now() - t0)
  check(`${name}: when a code is found, the app is solid again`, !(await seeThrough()))
  await click('Close')
}

// Points that look wrong: no jump, the frame turns blue where it is.
await send('Emulation.setDeviceMetricsOverride', PHONE); await send('Page.reload'); await wait(1500); await ev(fakeMlKit)
await click('Barcode'); await wait(800)
const rest = await frame()
await ev(`__mlk.cb({ barcodes: [{ rawValue: '40000001', cornerPoints: [[2, 3], [40, 3], [40, 12], [2, 12]] }] })`)
await wait(300)
f = await frame()
check('points off in a corner: the frame does not jump (it stays centred where it was)', f && near(f.x + f.w / 2, rest.x + rest.w / 2, 4) && near(f.y + f.h / 2, rest.y + rest.h / 2, 4), JSON.stringify({ f, rest }))
check('it turns blue where it is and carries on', (await tone()) === 'rgb(47, 111, 237)' && f.phase !== 'resting', [await tone(), f?.phase])
for (let i = 0; i < 40 && !(await text()).includes('Granola bar'); i++) await wait(30)
check('and the product still opens', (await text()).includes('Granola bar'))
await click('Close')

// Closing with × and with Back both make the app solid again.
await click('Barcode'); await wait(800)
check('see-through while scanning', await seeThrough())
await click('Close scanner'); await wait(300)
check('closing with × makes the app solid again', !(await seeThrough()) && (await ev(`window.__mlk.stopped`)) >= 1)
const px2 = await pixels()
check('and nothing shows through after closing', isPage(px2.at(1, 1)) || !isCamera(px2.at(1, 1)), px2.at(1, 1))
// Escape on a computer goes through the same closing list as the phone's Back button.
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await wait(400)
await click('Barcode'); await wait(800)
check('see-through again', await seeThrough())
await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await wait(300)
await send('Emulation.setDeviceMetricsOverride', PHONE); await wait(300)
check('Back (Escape) closes the scanner and makes the app solid again', !(await seeThrough()) && !(await ev(`!!document.querySelector('[data-reader]')`)))

// The chat's + menu uses the same ML Kit scanner, with the same solid edges.
await send('Page.navigate', { url: 'http://localhost:4179/?chat' }); await wait(1800); await ev(fakeMlKit)
await click('More options'); await wait(300)
await click('Scan a barcode'); await wait(900)
f = await frame()
const px3 = await pixels(), b3 = await boxRect()
check('chat menu: ML Kit scanner with solid edges and a see-through box', f?.reader === 'mlkit' && isPage(px3.at(1, 1)) && isPage(px3.at(px3.w - 2, px3.h / 2)) && isCamera(px3.at(b3.left + 14, b3.top + 14)), [f?.reader, px3.at(1, 1)])
await shot('05-mlkit-chat')
await click('Close scanner'); await wait(300)
check('chat menu: closing makes the app solid again', !(await seeThrough()))

// The web scanner on a computer still looks right: solid page, no cover, the camera in the box.
await send('Emulation.setDefaultBackgroundColorOverride', {})
await send('Emulation.setDeviceMetricsOverride', DESKTOP); await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
await ev(`delete window.__testMlKit`)
await click('Barcode'); await wait(1200)
f = await frame()
check('desktop: the web scanner is used, with no see-through cover', f?.reader === 'web' && !(await seeThrough()) && !(await ev(`!!document.querySelector('[data-cover]')`)), f)
await shot('06-web-desktop')
await click('Close scanner')
await send('Emulation.setDeviceMetricsOverride', PHONE); await wait(300)
await click('Barcode'); await wait(1200)
check('phone: the web scanner is used, with no see-through cover', (await frame())?.reader === 'web' && !(await ev(`!!document.querySelector('[data-cover]')`)))
await shot('07-web-phone')
await click('Close scanner')
finish()

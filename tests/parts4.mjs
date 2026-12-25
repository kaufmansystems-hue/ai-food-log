// The barcode scanner's camera: starting, playing and failing.
export async function part4({ tag, seed, click, text, ev, check, shot, wait }) {
  await seed()
  const video = () => ev(`(()=>{const v=document.querySelector('video');return {poster:v.getAttribute('poster'),opacity:getComputedStyle(v).opacity}})()`)
  const box = `document.querySelector('video').parentElement`

  // Still starting: the camera hasn't answered yet.
  await ev(`(()=>{window.__letCamera=null;navigator.mediaDevices.getUserMedia=()=>new Promise((go)=>{window.__letCamera=()=>{const c=document.createElement('canvas');c.width=320;c.height=240;const x=c.getContext('2d');setInterval(()=>{x.fillStyle='#000';x.fillRect(0,0,320,240)},50);go(c.captureStream(20))}})})()`)
  await click('Barcode'); await wait(350)
  let v = await video()
  await shot(`${tag}-p4-starting`)
  check(`${tag}: the video has a see-through poster, so no gray play button`, v.poster?.startsWith('data:image/gif'), v)
  check(`${tag}: the video stays hidden until it plays`, v.opacity === '0', v)
  check(`${tag}: it says Starting camera`, (await text()).includes('Starting camera…'))
  check(`${tag}: the background is the app's light slate`, (await ev(`getComputedStyle(${box}).backgroundColor`)) === 'rgb(248, 250, 252)', await ev(`getComputedStyle(${box}).backgroundColor`))
  check(`${tag}: the loading ring is the app's green`, (await ev(`getComputedStyle(document.querySelector('.macro-ring-part')).stroke`)) === 'rgb(56, 109, 87)')
  check(`${tag}: the text uses the app's font and color`, await ev(`(()=>{const s=getComputedStyle(document.querySelector('[role=status]'));return s.color==='rgb(15, 23, 42)'&&s.fontFamily===getComputedStyle(document.body).fontFamily})()`))
  check(`${tag}: no scan frame yet`, !(await ev(`!!document.querySelector('.border-brand')`)))
  check(`${tag}: the digits box is there from the start`, await ev(`!!document.querySelector('input[aria-label="Barcode digits"]')`))

  // Playing
  await ev(`window.__letCamera()`); await wait(900)
  v = await video()
  await shot(`${tag}-p4-playing`)
  check(`${tag}: the camera fades in once playing`, v.opacity === '1', v)
  check(`${tag}: the fade is gentle`, (await ev(`getComputedStyle(document.querySelector('video')).transitionDuration`)) === '0.3s')
  check(`${tag}: Starting camera has gone`, !(await text()).includes('Starting camera'))
  // The old fixed green box became soft corner brackets that find the barcode (Part 11 of round 2).
  check(`${tag}: soft corner brackets rest in the middle`, (await ev(`document.querySelectorAll('.scan-frame[data-phase=resting] span').length`)) === 4)
  check(`${tag}: the hint shows`, (await text()).includes('Point the camera at a barcode'))
  await click('Close scanner')

  // Failing
  await ev(`navigator.mediaDevices.getUserMedia=()=>Promise.reject(new Error('no camera'))`)
  await click('Barcode'); await wait(500)
  await shot(`${tag}-p4-failed`)
  const t = await text()
  check(`${tag}: a failed camera says so plainly`, t.includes("The camera couldn't start") && !t.includes('Starting camera'), t.slice(-200))
  check(`${tag}: no loading ring stays behind`, !(await ev(`!!document.querySelector('.macro-ring')`)))
  check(`${tag}: the video stays hidden`, (await video()).opacity === '0')
  check(`${tag}: the digits box still works`, await ev(`!!document.querySelector('input[aria-label="Barcode digits"]')`))
  await click('Close scanner')
}

// Imported diary entries sync to a second device like any other entry, and edits and deletes follow.
// Two separate browsers and a private Worker with made-up data; nothing real is touched.
import { writeFileSync } from 'node:fs'
import { startWorker } from './mf.mjs'
import { S, device, wait, stopChrome, problems, googleSignIn, startFamily, joinWithCode } from './sync-lib.mjs'
const w = await startWorker(8799)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 320)}`) }
const has = async (d, text) => (await d.text()).includes(text)
const entriesOf = async (d) => (await d.store(`food-log-profile-${(await d.device()).profileId}`, 'entries')) ?? []

try {
  const A = await device('A')
  await A.open(3500)
  const code = await startFamily(A, 'alex', 'Millers')
  check('family set up', !!code)

  const TODAY = await A.ev(`new Date().toLocaleDateString('en-CA')`)
  const csv = `${S}/sync-servings.csv`
  writeFileSync(csv, ['Day,Time,Group,Food Name,Amount,Category,Energy (kcal),Protein (g),Carbs (g),Fat (g)', `${TODAY},9:15 AM,Breakfast,"Imported oats",80.00 g,Cereal,300.00,10.00,50.00,6.00`, `${TODAY},,Lunch,"Imported soup",250.00 g,Soup,180.00,9.00,20.00,5.00`].join('\n'))
  await A.click('Import'); await wait(300)
  const { result: { root } } = await A.send('DOM.getDocument', { depth: -1 })
  const { result: { nodeId } } = await A.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[aria-label="Import file"]' })
  await A.send('DOM.setFileInputFiles', { nodeId, files: [csv] })
  for (let i = 0; i < 40 && !(await has(A, 'Check before saving')); i++) await wait(250)
  await A.click('Import without a backup'); await A.click('Import now'); await wait(1200)
  check('imported on A', (await has(A, 'Imported 2 diary entries')), (await A.text()).slice(-300))
  await A.click('Back'); await wait(3600); await A.sync(2000)

  const B = await device('B')
  await B.open()
  await googleSignIn(B, 'alex'); await wait(2500)
  check('imported entries reach the other device', await has(B, 'Imported oats') && await has(B, 'Imported soup'), (await B.text()).slice(0, 500))
  const onB = await entriesOf(B)
  const oats = onB.find((e) => e.name === 'Imported oats')
  check('with the same numbers, day, meal and time', oats?.calories === 300 && oats.date === TODAY && oats.meal === 'breakfast' && oats.time === '09:15' && oats.imported === 'cronometer', oats)

  // Edit on B, then delete on A.
  await B.ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Imported oats'))?.click()`); await wait(400)
  await B.ev(`(()=>{const i=document.querySelector('input[type=number][inputmode=decimal]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'40');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(150)
  await B.click('Save', false); await wait(3600); await B.sync(); await A.sync(2000)
  check('an edit on B reaches A', (await entriesOf(A)).find((e) => e.name === 'Imported oats')?.calories === 150, (await entriesOf(A)).find((e) => e.name === 'Imported oats'))
  await A.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }); await A.reload(1500)
  await A.click('Today'); await wait(300)
  await A.ev(`[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Delete Imported soup')?.click()`); await wait(500)
  check('deleted on A', !(await entriesOf(A)).some((e) => e.name === 'Imported soup'))
  await wait(3100); await A.sync(); await B.sync(2000)
  check('a delete on A reaches B', !(await entriesOf(B)).some((e) => e.name === 'Imported soup'), (await entriesOf(B)).map((e) => e.name))
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)

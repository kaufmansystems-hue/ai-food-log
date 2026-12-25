// The Backups section in Settings, through the real screens and a private test Worker with pretend storage:
// when backups were made, my own on or off, Back up now, and Restore with a preview, Merge and Replace (asked twice).
import { startWorker } from './mf.mjs'
import { device, quickAdd, wait, stopChrome, problems, googleSignIn, startFamily, joinWithCode } from './sync-lib.mjs'
const w = await startWorker(8799)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 400)}`) }
// The Restore list: "Mine" and "Family", 3 newest each, then Show older by month.
const openAllMine = async (d) => {
  await d.ev(`[...document.querySelectorAll('[aria-label="Mine backups"] button')].find(b=>b.innerText.startsWith('Show older'))?.click()`); await wait(300)
  await d.ev(`document.querySelectorAll('[aria-label="Mine backups"] button[aria-expanded="false"]').forEach(b=>b.click())`); await wait(300)
}
const pickMine = (d, last = false) => d.ev(`(()=>{const b=[...document.querySelectorAll('[aria-label="Mine backups"] li button')];(${last}?b.at(-1):b[0])?.click()})()`)
const card = (d) => d.ev(`[...document.querySelectorAll('section')].find(s=>s.querySelector('h2')?.innerText==='Backups')?.innerText ?? ''`)

try {
  const A = await device('A')
  await A.open(3500)
  const code = await startFamily(A, 'alex', 'Millers')
  await A.click('Settings'); await wait(1500)
  let t = await card(A)
  check('Settings has a Backups section', t.includes('Family backup') && t.includes('My backup'), t)
  check('before the first night it says when the first one is', t.includes('The first one is tonight at 2:10 am'), t)
  check('it says what my backup holds, and that weight never is', t.includes('Weight and calories burned are never included'))
  check('my backup is on by default', (await A.ev(`document.querySelector('button[aria-label="My personal backup"]').getAttribute('aria-checked')`)) === 'true')
  check('it says backups are in the database for now', t.includes('kept in the family database for now'))
  await A.shot('30-backups-empty')

  await quickAdd(A, 'Backup toast', 120); await wait(3800); await A.sync(1500)
  await A.click('Settings'); await wait(1200)
  await A.click('Back up now'); await wait(2500)
  t = await card(A)
  check('Back up now makes a backup', t.includes('Backup made') && /Family backup \(foods and recipes\): last made (today|tonight) at/.test(t) && /My backup: last made/.test(t), t)
  await A.click('Back up now'); await wait(2000)
  check('with nothing new, it says so', (await card(A)).includes('Nothing has changed since the last backup'))

  // Restore: preview, then Merge.
  await pickMine(A); await wait(1200)
  t = await card(A)
  check('picking a backup shows what it holds first', t.includes('It holds 1 diary entry') && t.includes('Merge') && t.includes('Replace'), t)
  await A.ev(`[...document.querySelectorAll('section')].find(s=>s.querySelector('h2')?.innerText==='Backups').scrollIntoView({block:'start'})`); await wait(300)
  await A.shot('31-backups-preview')
  // Delete the entry, then merge it back.
  await A.click('Today'); await wait(400)
  await A.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }); await A.reload(1500)
  await A.click('Today'); await wait(400)
  await A.ev(`[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Delete Backup toast')?.click()`); await wait(3800); await A.sync(1500)
  const diary = async () => ((await A.store(`food-log-profile-${(await A.device()).profileId}`, 'entries')) ?? []).map((e) => e.name)
check('the entry is gone', !(await diary()).includes('Backup toast'), await diary())
  await A.click('Settings'); await wait(1500)
  await pickMine(A); await wait(1200)
  await A.click('Merge'); await wait(3500)
  check('Merge adds back what was missing', (await card(A)).includes('Added back 1 thing'), await card(A))
  await A.sync(2000); await A.click('Today'); await wait(800)
  check('and it is back in the diary', (await diary()).includes('Backup toast'), await diary())

  // Replace asks twice.
  await quickAdd(A, 'Later snack', 90); await wait(3800); await A.sync(1500)
  await A.click('Settings'); await wait(1500)
  await openAllMine(A); await pickMine(A, true); await wait(1200)
  await A.click('Replace'); await wait(300)
  check('Replace explains and asks again', (await card(A)).includes('A backup of how things are now is made first'))
  await A.click('Continue'); await wait(300)
  await A.click('Yes, replace everything'); await wait(3500)
  check('Replace puts things back, and says a backup of before is in the list', (await card(A)).includes('A backup of how things were just before is in the list'), await card(A))
  await A.sync(2000); await A.click('Today'); await wait(800)
  check('the later snack is gone after Replace', !(await diary()).includes('Later snack') && (await diary()).includes('Backup toast'), await diary())
  await A.shot('32-after-replace')

  // Many backups: Mine and Family headings, the 3 newest each, then Show older grouped by month, each month closed.
  {
    const pid = (await A.device()).profileId
    const db = w.db()
    const add = db.prepare('INSERT INTO backups (key, scope, created_at, seq, counts, parts, size) VALUES (?, ?, ?, 1, ?, 0, 0)')
    for (const [i, at] of [Date.UTC(2026, 9, 3, 7), Date.UTC(2026, 9, 4, 7), Date.UTC(2026, 9, 5, 7), Date.UTC(2026, 8, 20, 7), Date.UTC(2026, 8, 21, 7)].entries()) add.run(`personal/${pid}/old-${i}`, pid, at, JSON.stringify({ entries: 3 }))
    db.close()
    await A.click('Today'); await wait(300); await A.click('Settings'); await wait(1800)
    const group = (name) => A.ev(`(()=>{const s=document.querySelector('[aria-label="${name} backups"]');return s?{rows:s.querySelectorAll('li').length,text:s.innerText}:null})()`)
    let mine = await group('Mine')
    const family = await group('Family')
    check('the Restore list has a "Mine" heading and a "Family" heading', mine?.text.startsWith('MINE') || /^Mine/i.test(mine?.text ?? ''), mine)
    check('and Family, for the family owner', !!family && /^Family/i.test(family.text), family)
    check('Mine shows only the 3 newest', mine.rows === 3, mine)
    check('with a Show older button', /Show older \(\d+\)/.test(mine.text), mine.text)
    await A.ev(`[...document.querySelectorAll('[aria-label="Mine backups"] button')].find(b=>b.innerText.startsWith('Show older')).click()`); await wait(400)
    mine = await group('Mine')
    const oct = new Date(Date.UTC(2026, 9, 4, 7)).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    const sep = new Date(Date.UTC(2026, 8, 20, 7)).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    check('older backups are grouped by month, newest month first', mine.text.includes(oct) && mine.text.includes(sep) && mine.text.indexOf(oct) < mine.text.indexOf(sep), mine.text)
    check('each month starts closed', mine.rows === 3, mine)
    await A.ev(`[...document.querySelectorAll('[aria-label="Mine backups"] button[aria-expanded]')].find(b=>b.innerText.includes(${JSON.stringify(sep)})).click()`); await wait(400)
    mine = await group('Mine')
    check('tapping a month opens it', mine.rows === 5, mine)
    await A.ev(`document.querySelector('[aria-label="Mine backups"]').scrollIntoView({block:'start'})`); await wait(200)
    await A.shot('33-backups-by-month')
    const kept = w.db(); const n = kept.prepare('SELECT COUNT(*) AS n FROM backups').get().n; kept.close()
    check('no backup is removed', n >= 5 + 3, n)
  }

  // No backup has worked for 3+ days: a red dot, never a card, and it goes once a backup works.
  {
    const d = w.db()
    d.prepare('DELETE FROM backup_runs').run()
    d.prepare('INSERT INTO backup_runs (at, ok, note) VALUES (?, 1, ?)').run(Date.now() - 5 * 864e5, 'made')
    d.prepare('INSERT INTO backup_runs (at, ok, note) VALUES (?, 0, ?)').run(Date.now() - 864e5, 'pretend failure')
    d.close()
    await A.reload(2500)
    await A.click('Today'); await wait(1200)
    const dots = () => A.ev(`document.querySelectorAll('[data-testid="backup-dot"]').length`)
    check('backups stopped 3+ days: a red dot shows', (await dots()) >= 1, await dots())
    check('in the side panel it says Backups need a look', (await A.text()).includes('Backups need a look'))
    check('and no card on Today', !(await A.text()).includes('since your last backup'))
    await A.click('Settings'); await wait(1500)
    check('Settings shows the dot by Backups, with what is wrong', (await card(A)).includes('No nightly backup has worked for 3 days or more') && (await A.ev(`!!document.querySelector('h2 [data-testid="backup-dot"]')`)), await card(A))
    await A.shot('34-backups-red-dot')
    await A.click('Back up now'); await wait(2500)
    check('the dot goes away once a backup works', (await dots()) === 0 && !(await card(A)).includes('No nightly backup has worked'), await dots())
  }

  // Turning my backup off is saved and reaches the Worker.
  await A.click('Settings'); await wait(1200)
  await A.click('My personal backup'); await wait(3800); await A.sync(1500)
  check('my backup can be turned off', (await card(A)).includes('My backup: off'), await card(A))

  // Someone else in the family sees none of Alex's backups or data.
  const B = await device('B')
  await B.open()
  await joinWithCode(B, 'riley', code)
  await B.click('Settings'); await wait(1500)
  check("someone else in the family sees none of Alex's data", !(await B.text()).includes('Backup toast'))
  check('and only the owner can restore the family backup', (await card(B)).includes("Only the family's owner can restore the family backup"), await card(B))
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)

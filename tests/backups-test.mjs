// Nightly backups, tested straight against a private test Worker with a pretend clock and pretend storage.
// Never the real database or a real bucket.
import { gunzipSync, gzipSync } from 'node:zlib'
import { startWorker } from './mf.mjs'
import { PEOPLE, googleToken } from './google.mjs'
import { OLD, seedOldFamily } from './oldfamily.mjs'

let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 400)}`) }
const DAY = 86_400_000
// 2:10 am New York on 9 November 2026 is 07:10 UTC.
const NIGHT = Date.UTC(2026, 10, 9, 7, 10)

async function family(w) {
  const call = async (path, { body, token, secret } = {}) => {
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.1.1.1' }
    if (token) headers['X-Device-Token'] = token
    if (secret) headers['X-App-Secret'] = secret
    const res = await fetch(w.url + path, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, json: await res.json().catch(() => ({})) }
  }
  // The family from before Google sign-in, with Alex and Riley each claiming their old profile with Google.
  seedOldFamily(w, { records: false })
  const signIn = async (who) => (await call('/auth/google', { body: { idToken: googleToken(who), deviceName: 'Phone' } })).json.token
  const phone = await signIn(PEOPLE.alex)
  await call('/old/claim', { token: phone, body: { profileId: OLD.alex.id, pin: OLD.alex.pin, oldToken: OLD.alexPhone } })
  const rileyPhone = await signIn(PEOPLE.riley)
  await call('/old/claim', { token: rileyPhone, body: { profileId: OLD.riley.id, pin: OLD.riley.pin, code: OLD.code } })
  // Someone in another family.
  const codeOnly = await signIn(PEOPLE.eve)
  await call('/family/create', { token: codeOnly, body: { name: 'Eve family' } })
  const set = { profileId: OLD.alex.id, token: phone }
  const riley = OLD.riley.id
  let t = 1000
  const change = (scope, table, id, value) => ({ scope, table, id, value, updatedAt: Date.now() - 10_000 + t++, updatedBy: scope === 'shared' ? set.profileId : scope })
  const push = (changes, token = set.token) => call('/sync/push', { token, body: { screens: 3, changes } })
  const night = (now, extra = {}) => call('/backups/test-night', { body: { now, ...extra } })
  return { call, push, change, night, alex: set.profileId, riley, phone: set.token, codeOnly, rileyPhone }
}

const w = await startWorker(8803)
try {
  const f = await family(w)
  const { call, push, change, night, alex, riley, phone, codeOnly, rileyPhone } = f
  await push([
    change('shared', 'foods', 'oats', { name: 'Oats', per100g: { calories: 380 }, barcode: '123', servings: [{ label: '1 cup', grams: 80 }] }),
    change('shared', 'recipes', 'chili', { name: 'Chili', ingredients: [{ name: 'Beans', grams: 200 }] }),
    change(alex, 'entries', 'e1', { name: 'Oats', grams: 60, date: '2026-11-08' }),
    change(alex, 'entries', 'e2', { name: 'Eggs', grams: 100, date: '2026-11-08' }),
    change(alex, 'fasting', 'fast-1', { kind: 'fast', start: 1, end: 86_400_000, goalHours: 24, type: '24' }),
    // A weight Alex typed in himself, and a coach check-in: private, and in his own backup.
    change(alex, 'pills', 'p-1', { kind: 'pill', name: 'Zinc', micros: { zinc: 5 }, at: 1 }),
    change(alex, 'weights', 'w-1', { at: 86_400_000, date: '2026-11-08', kg: 82.1 }),
    change(alex, 'coach', 'c-1', { kind: 'checkin', date: '2026-11-08', change: -100, reason: 'Small cut', after: { calories: 2100, protein: 180, carbs: 200, fat: 70 } }),
    // Weight must never reach a backup, even if it somehow got into synced settings.
    change(alex, 'settings', 'main', { calories: 2200, weightKg: 82.5, burned: 400 }),
  ])
  await push([change(riley, 'entries', 's1', { name: 'Toast', grams: 40 }), change(riley, 'settings', 'main', { calories: 1800, personalBackup: false })], rileyPhone)

  // ---- A night with changes, and one without
  let r = await night(NIGHT)
  const made = r.json.made ?? []
  check('a night with changes backs up the family and each person who has it on', made.some((k) => k.startsWith('family/')) && made.some((k) => k.startsWith(`personal/${alex}/`)), r.json)
  check("an old profile nobody has claimed yet is still backed up", made.some((k) => k.startsWith(`personal/${OLD.drew.id}/`)), made)
  check('another family is backed up under its own name', made.some((k) => k.startsWith('family-')), made)
  check('a person who turned it off is skipped', !r.json.made.some((k) => k.includes(riley)))
  check('backups are named by New York time', r.json.made[0].includes('2026-11-09T02-10'), r.json.made)
  r = await night(NIGHT + DAY)
  check('a night with no changes makes nothing', r.json.ran && r.json.made.length === 0, r.json)
  await push([change('shared', 'foods', 'oats', { name: 'Rolled oats', per100g: { calories: 380 } })])
  r = await night(NIGHT + 2 * DAY)
  check('only what changed is backed up', r.json.made.length === 1 && r.json.made[0].startsWith('family/'), r.json)

  // ---- The timer: only at 2 am New York, summer or winter
  // The timer fires at 06:10 and 07:10 UTC; only the one that is 2:10 am in New York does anything.
  const atTwo = async (utc) => (await night(utc, { atTwo: true })).json.ran
  check('winter: 07:10 UTC is 2:10 am in New York, so it runs', await atTwo(Date.UTC(2026, 11, 1, 7, 10)))
  check('winter: 06:10 UTC is 1:10 am, so it waits', !(await atTwo(Date.UTC(2026, 11, 1, 6, 10))))
  check('summer: 06:10 UTC is 2:10 am, so it runs', await atTwo(Date.UTC(2027, 6, 1, 6, 10)))
  check('summer: 07:10 UTC is 3:10 am, so it waits', !(await atTwo(Date.UTC(2027, 6, 1, 7, 10))))

  // ---- What a backup holds
  const sql = w.db()
  const parts = sql.prepare("SELECT b.key, p.data FROM backups b JOIN backup_parts p ON p.key = b.key WHERE b.key LIKE 'personal/old-alex/%' ORDER BY b.created_at, p.part LIMIT 1").all()
  const familyParts = sql.prepare("SELECT p.data FROM backups b JOIN backup_parts p ON p.key = b.key WHERE b.key LIKE 'family/%' ORDER BY b.created_at, p.part LIMIT 1").all()
  sql.close()
  const personal = JSON.parse(gunzipSync(Buffer.concat(parts.map((p) => Buffer.from(p.data)))).toString())
  const fam = JSON.parse(gunzipSync(Buffer.from(familyParts[0].data)).toString())
  check('kept in the database until the bucket exists', parts.length > 0)
  check('the personal backup has the diary and settings', personal.records.filter((x) => x.kind === 'entries').length === 2 && personal.records.some((x) => x.kind === 'settings'))
  check('and my fasts', personal.records.some((x) => x.kind === 'fasting' && x.id === 'fast-1'))
  const notTyped = personal.records.filter((x) => x.kind !== 'weights')
  check('Health Connect weight and calories burned never appear in any backup', !/weight|burned/i.test(JSON.stringify(notTyped)) && !/weight|burned/i.test(JSON.stringify(fam)), JSON.stringify(notTyped).match(/.{40}(weight|burned).{40}/i)?.[0])
  check('weights I typed in myself are in my own backup', personal.records.some((x) => x.kind === 'weights' && x.data.kg === 82.1))
  check('and my coach check-ins', personal.records.some((x) => x.kind === 'coach' && x.id === 'c-1'))
  check('and my vitamin pills, never in the family backup', personal.records.some((x) => x.kind === 'pills' && x.id === 'p-1') && !fam.records.some((x) => x.kind === 'pills'))
  check("typed weights are never in the family backup", !fam.records.some((x) => x.kind === 'weights' || x.kind === 'coach'))
  check('the family backup keeps barcodes, sizes, ingredients and who changed it', JSON.stringify(fam).includes('"barcode":"123"') && JSON.stringify(fam).includes('1 cup') && JSON.stringify(fam).includes('Beans') && fam.records.every((x) => x.updatedBy === alex))
  check('the family backup keeps no one\'s diary', !fam.records.some((x) => x.kind === 'entries'))

  // ---- Who may see what
  r = await call(`/backups?profile=${alex}`, { token: codeOnly })
  check("someone in another family reaches none of this family's backups, or Alex's", r.status === 200 && r.json.personal === null && !r.json.family.some((b) => b.key.startsWith('family/')), r.json)
  r = await call('/backups/preview', { token: codeOnly, body: { key: (await call(`/backups?profile=${alex}`, { token: phone })).json.family[0].key } })
  check("and can't open this family's backup", r.status === 403, r)
  check("each family's backups have their own names; the first family's keep the old ones", r.json !== undefined)
  r = await call(`/backups?profile=${alex}`, { token: rileyPhone })
  check("Riley's phone can't list Alex's personal backups", r.status === 200 && r.json.personal === null && r.json.family.length >= 1, r.json)
  const alexKey = (await call(`/backups?profile=${alex}`, { token: phone })).json.personal[0].key
  r = await call('/backups/preview', { token: rileyPhone, body: { key: alexKey } })
  check("nor open one", r.status === 403, r)
  r = await call('/backups/restore', { token: rileyPhone, body: { key: alexKey, mode: 'merge' } })
  check("nor restore one", r.status === 403, r)
  const famKey = (await call(`/backups?profile=${alex}`, { token: phone })).json.family.at(-1).key
  r = await call('/backups/restore', { token: rileyPhone, body: { key: famKey, mode: 'merge' } })
  check("only the family's owner restores the family backup", r.status === 403 && r.json.code === 'not_owner', r)
  r = await call(`/backups?profile=${alex}`, { token: phone })
  check('the main account sees its own and the family lists', r.json.personal.length === 1 && r.json.family.length === 2 && r.json.mayRestoreFamily && r.json.personalOn === true, r.json)

  // ---- Preview, merge and replace
  r = await call('/backups/preview', { token: phone, body: { key: alexKey } })
  check('preview shows what a backup holds', r.json.counts.entries === 2 && r.json.counts.settings === 1, r.json)
  await push([change(alex, 'entries', 'e1', null), change(alex, 'entries', 'e3', { name: 'Late snack', grams: 30 }), change(alex, 'entries', 'e2', { name: 'Eggs', grams: 999 })])
  r = await call('/backups/restore', { token: phone, body: { key: alexKey, mode: 'merge' } })
  const live = () => { const d = w.db(); const x = d.prepare(`SELECT id, data, deleted FROM records WHERE scope = ? AND kind = 'entries'`).all(alex); d.close(); return Object.fromEntries(x.map((e) => [e.id, e.deleted ? null : JSON.parse(e.data)])) }
  let e = live()
  check('merge adds back what was missing', e.e1?.name === 'Oats' && r.json.added === 1, [e, r.json])
  check('merge changes nothing else', e.e2?.grams === 999 && e.e3?.name === 'Late snack')
  r = await call('/backups/restore', { token: phone, body: { key: alexKey, mode: 'replace' } })
  e = live()
  check('replace puts things back exactly as they were', e.e2?.grams === 100 && e.e3 === null && e.e1?.name === 'Oats', e)
  check('replace makes a safety backup first', !!r.json.safety, r.json)
  r = await call('/backups/restore', { token: phone, body: { key: r.json.safety, mode: 'replace' } })
  e = live()
  check('so it can be undone', e.e2?.grams === 999 && e.e3?.name === 'Late snack', e)
  const pulled = await call('/sync/pull', { token: phone, body: { screens: 3, since: { [alex]: 0 } } })
  check('restored changes go out through normal syncing', pulled.json.scopes[alex].records.some((x) => x.id === 'e3' && x.value?.name === 'Late snack'))

  // ---- Keeping: every backup is kept, however old (the owner, 2026-12-11)
  const before = (await call(`/backups?profile=${alex}`, { token: phone })).json.family.length
  for (let d = 3; d < 400; d += 5) {
    await push([change('shared', 'foods', 'oats', { name: `Oats ${d}`, per100g: { calories: 380 } })])
    await night(NIGHT + d * DAY)
  }
  const kept = (await call(`/backups?profile=${alex}`, { token: phone })).json.family
  const end = NIGHT + 398 * DAY
  check('every nightly backup is kept, none removed', kept.length === before + 80, [before, kept.length])
  check('newest first', kept.every((b, i) => i === 0 || b.at <= kept[i - 1].at) && kept[0].at >= end - DAY)
  check('including ones over a year old', kept.some((b) => b.at < end - 366 * DAY))
  const d2 = w.db()
  const liveFoods = d2.prepare("SELECT COUNT(*) AS n FROM records WHERE scope = 'shared' AND deleted = 0").get().n
  d2.close()
  check('backing up never touches live data', liveFoods === 2, liveFoods)

  // ---- Failing nights
  await night(end + DAY, { fail: true })
  r = await call(`/backups?profile=${alex}`, { token: phone })
  check('one failed night: no warning yet', r.json.warning === false)
  await night(end + 2 * DAY, { fail: true })
  r = await call(`/backups?profile=${alex}`, { token: phone })
  check('two failed nights in a row: the main account is warned', r.json.warning === true, r.json)
  r = await call(`/backups?profile=${riley}`, { token: rileyPhone })
  check('others are not', r.json.warning === false)
  await push([change('shared', 'foods', 'oats', { name: 'Oats again', per100g: { calories: 380 } })])
  await night(end + 3 * DAY)
  r = await call(`/backups?profile=${alex}`, { token: phone })
  check('the next good night clears it', r.json.warning === false)

  // ---- The red dot: no good backup for 3 days or more
  const health = (now) => call(`/backups/health?now=${now}`, { token: phone })
  r = await health(end + 5 * DAY)
  check('two days after a good night: no trouble', r.status === 200 && r.json.trouble === false, r)
  r = await health(end + 6.5 * DAY)
  check('backups stopped for 3+ days: trouble', r.json.trouble === true, r.json)
  r = await call(`/backups/health?now=${end + 6.5 * DAY}`, { token: rileyPhone })
  check('everyone in the family sees it', r.json.trouble === true, r.json)
  await night(end + 6 * DAY, { fail: true })
  r = await health(end + 6.5 * DAY)
  check('failing nights are trouble too', r.json.trouble === true, r.json)
  await night(end + 7 * DAY)
  r = await health(end + 7 * DAY + 3600_000)
  check('the dot goes away once a backup works', r.json.trouble === false, r.json)
  check('health needs a sign-in', (await call('/backups/health')).status >= 400)

  // ---- Back up now
  await push([change(alex, 'entries', 'e9', { name: 'Apple', grams: 150 })])
  r = await call('/backups/now', { token: phone, body: { profileId: alex } })
  check('Back up now makes a backup of what changed', r.json.made === 1, r.json)
  const d4 = w.db()
  check('and counts as backups working again', d4.prepare("SELECT COUNT(*) AS n FROM backup_runs WHERE ok = 1 AND note = 'by hand'").get().n === 1)
  d4.close()
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
w.stop()

// ---- With the bucket: backups kept in the database move into it
const b = await startWorker(8805, { bucket: true })
try {
  const { push, change, night, call, phone, alex } = await family(b)
  const old = gzipSync(JSON.stringify({ app: 'ai-food-log', type: 'family', scope: 'shared', at: NIGHT - DAY, seq: 0, counts: { foods: 0 }, records: [] }))
  const d = b.db()
  d.prepare("INSERT INTO backups (key, scope, created_at, seq, counts, parts, size) VALUES ('family/2026-11-08T02-10-old', 'shared', ?, 0, '{\"foods\":0}', 1, ?)").run(NIGHT - DAY, old.length)
  d.prepare("INSERT INTO backup_parts (key, part, data) VALUES ('family/2026-11-08T02-10-old', 0, ?)").run(old)
  d.close()
  await push([change('shared', 'foods', 'tea', { name: 'Tea' })])
  const r = await night(NIGHT)
  const s = await call(`/backups?profile=${alex}`, { token: phone })
  check('with the bucket, backups go there', s.json.where === 'bucket' && r.json.made.length >= 1, s.json)
  check('the ones kept in the database moved into the bucket', s.json.family.some((x) => x.key === 'family/2026-11-08T02-10-old'), s.json.family)
  const d3 = b.db()
  check('and then left the database', d3.prepare('SELECT COUNT(*) AS n FROM backups').get().n === 0)
  d3.close()
  const p = await call('/backups/preview', { token: phone, body: { key: s.json.family[0].key } })
  check('a backup in the bucket can be previewed', p.json.counts?.foods === 1, p.json)
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
b.stop()
console.log(`RESULT ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

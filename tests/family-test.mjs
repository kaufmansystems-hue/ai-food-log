// The Worker's sign-in, family and sync rules, tested straight against a private test Worker, skipping the screens.
// Google sign-ins are made up and signed with a made-up key the test Worker trusts; forged ones are refused.
// Also: claiming old PIN profiles so nobody loses anything, and old app screens never being told to wipe themselves.
import { startWorker, SECRET } from './mf.mjs'
import { CLIENT_ID, OTHER_KEY, googleToken } from './google.mjs'
import { OLD, seedOldFamily } from './oldfamily.mjs'

const w = await startWorker(8801)
const sql = () => w.db()
const one = (q, ...a) => { const d = sql(); const r = d.prepare(q).get(...a); d.close(); return r }
const all = (q) => { const d = sql(); const r = d.prepare(q).all(); d.close(); return r }
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; if (!ok) console.log(`FAIL  ${n} -> ${JSON.stringify(x).slice(0, 300)}`) }
const call = async (path, { body, token, secret, ip = '1.1.1.1', method } = {}) => {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }
  if (token) headers['X-Device-Token'] = token
  if (secret) headers['X-App-Secret'] = secret
  const res = await fetch(w.url + path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, json: await res.json().catch(() => ({})) }
}
const SCREENS = 3
const food = (id, name, updatedAt, by = 'a') => ({ scope: 'shared', table: 'foods', id, value: { id, name, updatedAt }, updatedAt, updatedBy: by })
const push = (token, changes, screens = SCREENS) => call('/sync/push', { token, body: { screens, changes } })
const pull = (token, since) => call('/sync/pull', { token, body: { screens: SCREENS, since } })
const now = Date.now()
const person = (sub, name) => ({ sub, email: `${sub}@example.com`, name })
const signIn = async (p, extra = {}, deviceName = 'Phone') => call('/auth/google', { body: { idToken: googleToken({ ...p, ...extra }), deviceName } })

// The old PIN family is already there when the new Worker arrives.
seedOldFamily(w)

// ---------- Google sign-in ----------
let r = await call('/auth/config')
check('the app can ask which Google client to use', r.status === 200 && r.json.clientId === CLIENT_ID, r)
const ann = person('ann', 'Ann'), bob = person('bob', 'Bob'), cat = person('cat', 'Cat'), eve = person('eve', 'Eve')
r = await signIn(ann)
check('a real Google sign-in gives this device its own login', r.status === 200 && r.json.token?.length === 64 && r.json.user.email === 'ann@example.com' && r.json.family === null, r)
const annT = r.json.token, annScope = r.json.scope
r = await signIn(ann, {}, 'Laptop')
check('signing in again on another device is the same person, with a second login', r.status === 200 && r.json.scope === annScope && r.json.token !== annT, r)
const annLaptop = r.json.token
r = await call('/auth/google', { body: { idToken: googleToken({ ...bob, key: OTHER_KEY }), deviceName: 'X' } })
check('a forged sign-in (not signed by Google) is refused', r.status === 401 && r.json.code === 'bad_google', r)
r = await signIn(bob, { aud: 'someone-elses-app.apps.googleusercontent.com' })
check('a sign-in made for another app is refused', r.status === 401 && r.json.code === 'bad_google', r)
r = await signIn(bob, { exp: Math.floor(Date.now() / 1000) - 3600 })
check('an expired sign-in is refused', r.status === 401, r)
r = await signIn(bob, { verified: false })
check('an email Google has not checked is refused', r.status === 401, r)
r = await signIn(bob, { iss: 'https://evil.example.com' })
check('a sign-in from anyone but Google is refused', r.status === 401, r)
r = await call('/auth/google', { body: { idToken: googleToken(bob).split('.').slice(0, 2).join('.') + '.', deviceName: 'X' } })
check('a sign-in with no signature is refused', r.status === 401, r)
r = await call('/auth/google', { body: { idToken: 'garbage', deviceName: 'X' } })
check('nonsense is refused', r.status === 401, r)
r = await call('/me', { token: 'made-up-token' })
check('a made-up login is refused, and only asks to sign in again', r.status === 401 && r.json.code === 'not_signed_in', r)

// ---------- Families ----------
r = await call('/family/create', { token: annT, body: { name: 'Ann family' } })
check('anyone signed in can create a family, and owns it', r.status === 200 && r.json.family.isOwner && /^[A-Z]+-\d{4}$/.test(r.json.family.code), r)
const code = r.json.family.code
r = await signIn(bob); const bobT = r.json.token, bobScope = r.json.scope
r = await call('/family/join', { token: bobT, body: { code: 'WRONG-0000' } })
check('a wrong join code is refused', r.status === 403 && r.json.code === 'bad_code', r)
r = await call('/family/join', { token: bobT, body: { code: code.toLowerCase().replace('-', ' ') } })
check('the join code works however it is typed', r.status === 200 && r.json.family.name === 'Ann family' && !r.json.family.isOwner, r)
check('only the owner sees the join code', r.json.family.code === undefined, r.json.family)
r = await call('/family/join', { token: bobT, body: { code } })
check('a person is in one family at a time', r.status === 409 && r.json.code === 'in_family', r)
r = await call('/family/create', { token: bobT, body: { name: 'Another' } })
check("and can't start another while in one", r.status === 409, r)
r = await call('/me', { token: annT })
check('the owner sees everyone in the family', r.json.family.members.length === 2 && r.json.family.members.some((m) => m.name === 'Bob' && !m.isOwner && m.userId) && r.json.family.members.some((m) => m.isMe && m.isOwner), r.json)
const bobUser = r.json.family.members.find((m) => m.name === 'Bob').userId
r = await call('/family/code', { token: bobT, body: {} })
check('only the owner can make a new code', r.status === 403 && r.json.code === 'not_owner', r)
r = await call('/family/code', { token: annT, body: {} })
const code2 = r.json.code
check('the owner can', r.status === 200 && code2 !== code && /^[A-Z]+-\d{4}$/.test(code2), r)
r = await signIn(cat); const catT = r.json.token
r = await call('/family/join', { token: catT, body: { code } })
check('the old code stops working', r.status === 403, r)
r = await call('/family/join', { token: catT, body: { code: code2 } })
check('the new code works', r.status === 200 && r.json.family.members.length === 3, r)
r = await call('/me', { token: bobT })
check('people already in the family stay in it', r.json.family?.name === 'Ann family')

// ---------- Privacy: shared foods within the family, everything else private ----------
r = await push(annT, [food('f1', 'Rice', now, annScope), { scope: annScope, table: 'entries', id: 'e1', value: { id: 'e1', name: 'Rice' }, updatedAt: now, updatedBy: annScope }])
check("a family member's food and diary are saved", r.status === 200, r)
r = await pull(bobT, { shared: 0 })
check('the family shares foods', r.status === 200 && r.json.scopes.shared.records.some((x) => x.id === 'f1'), r)
r = await pull(bobT, { [annScope]: 0 })
check("but nobody can read someone else's diary", r.status === 403 && r.json.code === 'locked', r)
r = await pull(bobT, { shared: 0, [annScope]: 0 })
check('asking for both is refused whole', r.status === 403, r)
r = await push(bobT, [{ scope: annScope, table: 'entries', id: 'hack', value: { id: 'hack' }, updatedAt: now + 1, updatedBy: bobScope }])
check("or write it", r.status === 403, r)
for (const kind of ['entries', 'meals', 'habits', 'settings', 'fasting', 'weights', 'coach']) {
  r = await push(bobT, [{ scope: 'shared', table: kind, id: 'x', value: { id: 'x' }, updatedAt: now, updatedBy: bobScope }])
  check(`${kind} can never be filed as shared`, r.status === 400, r)
}
r = await push(bobT, [{ scope: bobScope, table: 'foods', id: 'x', value: { id: 'x' }, updatedAt: now, updatedBy: bobScope }])
check('foods cannot be filed as private', r.status === 400, r)
r = await push(bobT, [
  { scope: bobScope, table: 'weights', id: 'w1', value: { id: 'w1', at: now, date: '2026-11-27', kg: 80 }, updatedAt: now, updatedBy: bobScope },
  { scope: bobScope, table: 'coach', id: 'c1', value: { id: 'c1', kind: 'checkin', date: '2026-11-27', change: 0, reason: 'x', after: {} }, updatedAt: now, updatedBy: bobScope },
  { scope: bobScope, table: 'fasting', id: 'fast1', value: { id: 'fast1', kind: 'fast', start: now, goalHours: 16, type: '16:8' }, updatedAt: now, updatedBy: bobScope },
])
check("a person's typed weights, coach and fasting are saved as theirs", r.status === 200, r)
r = await pull(annT, { [bobScope]: 0 })
check('and the family owner cannot see them either', r.status === 403, r)
r = await pull(bobT, { [bobScope]: 0 })
check('they come back to their owner', r.status === 200 && ['weights', 'coach', 'fasting'].every((k) => r.json.scopes[bobScope].records.some((x) => x.table === k)), r)
r = await signIn(eve); const eveT = r.json.token
await call('/family/create', { token: eveT, body: { name: 'Eve family' } })
r = await pull(eveT, { shared: 0 })
check("another family doesn't see this family's foods", r.status === 200 && !r.json.scopes.shared.records.some((x) => x.id === 'f1'), r)
r = await push(eveT, [food('f1', 'Eve rice', now + 5, 'eve')])
r = await pull(annT, { shared: 0 })
check("and its foods never reach this family, even with the same id", r.json.scopes.shared.records.find((x) => x.id === 'f1').value.name === 'Rice', r)

// ---------- The AI ----------
r = await call('/ai/parse-food', { token: bobT, body: { text: '2 eggs' } })
check('a family member can use the AI', r.status === 200, r)
r = await signIn(person('nofam', 'Nofam')); const noFamT = r.json.token
r = await call('/ai/parse-food', { token: noFamT, body: { text: '2 eggs' } })
check('someone signed in but in no family cannot', r.status === 403 && r.json.code === 'no_family', r)
r = await pull(noFamT, { shared: 0 })
check('nor sync', r.status === 403 && r.json.code === 'no_family', r)
r = await call('/ai/parse-food', { secret: SECRET, body: { text: '2 eggs' } })
check('the app password still works for the AI (for scripts)', r.status === 200, r)
r = await call('/ai/parse-food', { body: { text: '2 eggs' } })
check('nobody else can', r.status === 401, r)

// ---------- Syncing rules (unchanged) ----------
await push(annT, [food('f2', 'Rice v2', now + 100, annScope)])
await push(bobT, [food('f2', 'Rice v1', now + 50, bobScope)])
r = await pull(annT, { shared: 0 })
check('an older change never beats a newer one', r.json.scopes.shared.records.find((x) => x.id === 'f2').value.name === 'Rice v2', r)
await push(bobT, [food('f2', 'Rice v3', now + 200, bobScope)])
r = await pull(annT, { shared: 0 })
const f2 = r.json.scopes.shared.records.find((x) => x.id === 'f2')
check('a newer change wins, and says who', f2.value.name === 'Rice v3' && f2.updatedBy === bobScope, f2)
const last = r.json.scopes.shared.last
r = await pull(annT, { shared: last })
check('nothing new means nothing sent', r.json.scopes.shared.records.length === 0, r)
await push(annT, [{ scope: 'shared', table: 'foods', id: 'd1', value: { id: 'd1', name: 'Soup' }, updatedAt: now + 300, updatedBy: annScope }])
await push(bobT, [{ scope: 'shared', table: 'foods', id: 'd1', value: null, updatedAt: now + 400, updatedBy: bobScope }])
r = await pull(annT, { shared: 0 })
check('a delete reaches other devices', r.json.scopes.shared.records.find((x) => x.id === 'd1').value === null, r)
r = await call('/sync/deleted', { token: annT })
check('Recently deleted has it, and who', r.json.deleted.some((x) => x.id === 'd1' && x.value.name === 'Soup' && x.deletedBy === bobScope), r)
r = await call('/sync/deleted', { token: eveT })
check("another family's Recently deleted doesn't", !r.json.deleted.some((x) => x.id === 'd1'), r)
r = await push(annT, Array.from({ length: 60 }, (_, i) => ({ scope: 'shared', table: 'foods', id: `m${i}`, value: null, updatedAt: now + 500, updatedBy: annScope })))
check('wiping most of the library at once is refused', r.status === 409 && r.json.code === 'too_many_deletes', r)
r = await push(annT, [food('z', 'Z', now)], 2)
check('out-of-date screens are asked to update', r.status === 426 && r.json.code === 'update_needed', r)

// ---------- Owners and members ----------
r = await call('/family/remove', { token: bobT, body: { userId: 'x' } })
check('only the owner can remove someone', r.status === 403, r)
const catUser = (await call('/me', { token: annT })).json.family.members.find((m) => m.name === 'Cat').userId
r = await call('/family/remove', { token: annT, body: { userId: catUser } })
check('the owner can remove someone', r.status === 200 && r.json.family.members.length === 2, r)
r = await pull(catT, { shared: 0 })
check("someone removed can't see the family's foods any more", r.status === 403 && r.json.code === 'no_family', r)
r = await call('/me', { token: catT })
check("but they're still signed in, with their own data kept", r.status === 200 && r.json.family === null, r)
r = await call('/family/leave', { token: annT, body: {} })
check("the owner can't leave while others are in the family", r.status === 409, r)
r = await call('/family/leave', { token: bobT, body: {} })
check('a member can leave', r.status === 200 && r.json.family === null, r)
r = await call('/family/join', { token: bobT, body: { code: code2 } })
check('and join again with the code', r.status === 200, r)
r = await pull(bobT, { [bobScope]: 0 })
check('and still has all their own data', r.json.scopes[bobScope].records.length === 3, r)

// ---------- Signing out ----------
r = await call('/auth/signout', { token: annLaptop, body: {} })
check('signing out works', r.status === 200, r)
r = await call('/me', { token: annLaptop })
check("that device's login stops working at once", r.status === 401 && r.json.code === 'not_signed_in', r)
r = await call('/me', { token: annT })
check("Ann's other device stays signed in", r.status === 200, r)

// ---------- Moving the old PIN family over ----------
r = await call('/sync/pull', { token: OLD.alexPhone, body: { screens: 2, since: { shared: 0 } } })
check('a phone still on the old screens is only asked to update, never told to forget its data', r.status === 426 && r.json.code === 'update_needed', r)
r = await call('/ai/parse-food', { token: OLD.rileyPhone, body: { text: 'egg' } })
check('the same for the AI', r.status === 426, r)
r = await call('/family/profiles', { token: OLD.alexPhone })
check('old PIN routes are gone', r.status === 426 || r.status === 404, r)
r = await call('/sync/pull', { token: OLD.removed, body: { screens: 2, since: { shared: 0 } } })
check('a device removed back then is still removed', r.status === 401 && r.json.code === 'removed', r)

const oldAlex = person('alex-google', 'Alex K'), oldRiley = person('riley-google', 'Riley K'), oldDrew = person('drew-google', 'Drew K')
r = await signIn(oldAlex); const alexT = r.json.token
check('after signing in, the app knows there are old profiles to claim', r.json.oldProfiles === 3, r)
r = await call('/old/profiles', { token: alexT, body: {} })
check('the old profile names need proof of the old family', r.status === 403, r)
r = await call('/old/profiles', { token: alexT, body: { oldToken: OLD.removed } })
check("a removed device's old login isn't proof", r.status === 403, r)
r = await call('/old/profiles', { token: alexT, body: { oldToken: OLD.alexPhone } })
check("this phone's old login is proof", r.status === 200 && r.json.profiles.length === 3 && r.json.profiles.some((p) => p.name === 'Alex' && p.isMain), r)
r = await call('/old/claim', { token: alexT, body: { profileId: OLD.alex.id, pin: '0000', oldToken: OLD.alexPhone } })
check('a wrong old PIN is refused', r.status === 403 && r.json.code === 'bad_pin', r)
r = await call('/old/claim', { token: alexT, body: { profileId: OLD.alex.id, pin: OLD.alex.pin, oldToken: OLD.alexPhone } })
check('the right old PIN claims the old profile', r.status === 200 && r.json.scope === OLD.alex.id && r.json.family.isOwner && r.json.family.members.length === 1, r)
r = await pull(alexT, { shared: 0, [OLD.alex.id]: 0 })
check("Alex's old diary, targets and the family's old foods are all his now", r.status === 200 && r.json.scopes[OLD.alex.id].records.some((x) => x.id === 'e-alex') && r.json.scopes[OLD.alex.id].records.some((x) => x.table === 'settings') && r.json.scopes.shared.records.some((x) => x.id === 'oats'), r)
check('nothing was copied or moved: the data is where it always was', one("SELECT COUNT(*) AS n FROM records WHERE scope = ?", OLD.alex.id).n === 2)
check('the old PIN is never usable again', one('SELECT pin_hash FROM profiles WHERE id = ?', OLD.alex.id).pin_hash === '')
r = await call('/old/claim', { token: alexT, body: { profileId: OLD.riley.id, pin: OLD.riley.pin, oldToken: OLD.alexPhone } })
check('a person claims only one old profile', r.status === 409, r)
r = await signIn(oldRiley); const rileyT = r.json.token
r = await call('/old/profiles', { token: rileyT, body: { code: 'WRONG-0000-CODE' } })
check('a wrong old family code is refused', r.status === 403, r)
r = await call('/old/profiles', { token: rileyT, body: { code: OLD.code.toLowerCase() } })
check('on a new device, the old family code is proof instead', r.status === 200 && r.json.profiles.length === 2 && !r.json.profiles.some((p) => p.id === OLD.alex.id), r)
r = await call('/old/claim', { token: rileyT, body: { profileId: OLD.alex.id, pin: OLD.alex.pin, code: OLD.code } })
check('a claimed profile cannot be claimed again', r.status === 404, r)
r = await call('/old/claim', { token: rileyT, body: { profileId: OLD.riley.id, pin: OLD.riley.pin, code: OLD.code } })
check('Riley claims hers and joins the old family', r.status === 200 && r.json.scope === OLD.riley.id && !r.json.family.isOwner && r.json.family.members.length === 2, r)
r = await pull(rileyT, { [OLD.riley.id]: 0 })
check('with her diary and typed weight', r.json.scopes[OLD.riley.id].records.some((x) => x.id === 'e-riley') && r.json.scopes[OLD.riley.id].records.some((x) => x.table === 'weights'), r)
r = await pull(rileyT, { [OLD.alex.id]: 0 })
check("and still none of Alex's", r.status === 403, r)
r = await pull(alexT, { [OLD.riley.id]: 0 })
check("nor Alex any of hers", r.status === 403, r)
// Someone who already started a new diary can't take over an old one.
r = await signIn(oldDrew); const drewT = r.json.token
await call('/family/create', { token: drewT, body: { name: 'Drew new' } })
r = await call('/old/claim', { token: drewT, body: { profileId: OLD.drew.id, pin: OLD.drew.pin, code: OLD.code } })
check("someone in another family is told to leave it first", r.status === 409, r)
r = await signIn(person('guesser', 'Guesser')); const guessT = r.json.token
for (let i = 0; i < 5; i++) await call('/old/claim', { token: guessT, body: { profileId: OLD.drew.id, pin: '9999', oldToken: OLD.rileyPhone } })
r = await call('/old/claim', { token: guessT, body: { profileId: OLD.drew.id, pin: OLD.drew.pin, oldToken: OLD.rileyPhone } })
check('after 5 wrong old PINs even the right one must wait', r.status === 429 && r.json.code === 'pin_wait', r)
r = await call('/me', { token: alexT })
check('Drew is still to be claimed, and his data is untouched', r.json.oldProfiles === 1 && one('SELECT COUNT(*) AS n FROM claims').n === 2)
const joined = await call('/family/code', { token: alexT, body: {} })
r = await signIn(person('newkid', 'New kid')); const kidT = r.json.token
r = await call('/family/join', { token: kidT, body: { code: joined.json.code } })
check("someone new can join the old family with its owner's new join code", r.status === 200 && r.json.family.members.length === 3, r)
r = await pull(kidT, { shared: 0 })
check("and sees the old family's foods", r.json.scopes.shared.records.some((x) => x.id === 'oats'), r)

// ---------- Nothing stored as it is ----------
const leaked = JSON.stringify(all('SELECT * FROM sessions')) + JSON.stringify(all('SELECT * FROM users'))
check('logins and Google sign-ins are never stored as they are', ![annT, bobT, alexT, rileyT].some((t) => leaked.includes(t)) && !leaked.includes('eyJ'))

// ---- wrong app passwords are limited per connection
const ai = (secret, ip) => call('/ai/parse-food', { secret, ip, body: { text: '1 apple' } })
r = await ai(SECRET, '7.7.7.7')
check('the right app password uses the AI', r.status === 200, r)
for (let i = 0; i < 10; i++) r = await ai('guess-' + i, '7.7.7.7')
check('ten wrong app passwords are each refused', r.status === 401, r)
r = await ai(SECRET, '7.7.7.7')
check('after ten wrong ones, even the right password waits', r.status === 429 && r.json.code === 'password_wait', r)
r = await ai(SECRET, '8.8.8.8')
check('another connection is not affected', r.status === 200, r)
r = await pull(alexT, { shared: 0 })
check('signed-in devices are not affected', r.status === 200, r)
{ const d = sql(); d.prepare("UPDATE tries SET since = ? WHERE key LIKE 'password:%'").run(Date.now() - 2 * 3_600_000); d.close() }
r = await ai(SECRET, '7.7.7.7')
check('an hour later the password works again', r.status === 200, r)
check('connection addresses are never stored as they are', !JSON.stringify(all('SELECT * FROM tries')).includes('7.7.7.7'))

console.log(`WORKER ${pass} passed, ${fail} failed`)
w.stop()
process.exit(fail ? 1 : 0)

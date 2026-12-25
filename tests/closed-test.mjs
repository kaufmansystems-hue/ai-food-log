// New families closed, as on the real Worker: a stranger with a Google account gets nothing, while the family that is
// already there, its join code and coaches' codes work as before.
import { readFileSync } from 'node:fs'
import { startWorker } from './mf.mjs'
import { googleToken } from './google.mjs'
import { OLD, seedOldFamily } from './oldfamily.mjs'

let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 300)}`) }
check('new families are closed in the real settings', /^NEW_FAMILIES = "closed"$/m.test(readFileSync(process.env.REPO + '/worker/wrangler.toml', 'utf8')))

for (const [what, newFamilies, creators] of [['closed, whatever the other setting says', 'closed', 'stranger@example.com,*'], ['closed when the setting is missing', '', '']]) {
  const w = await startWorker(8811, { newFamilies, creators })
  const call = async (path, token, body) => { const res = await fetch(w.url + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(token && { 'X-Device-Token': token }) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: res.status, json: await res.json().catch(() => ({})) } }
  const signIn = async (who) => (await call('/auth/google', null, { idToken: googleToken({ sub: `g-${who}`, email: `${who}@example.com`, name: who }), deviceName: 'Phone' })).json.token
  const ai = (token) => call('/ai/parse-food', token, { text: 'two eggs' })
  seedOldFamily(w)
  check(`${what}: the app is told, so it shows no "Start a new family" button`, (await call('/auth/config')).json.newFamilies === false)

  const stranger = await signIn('stranger')
  let r = await call('/family/create', stranger, { name: 'Strangers' })
  check(`${what}: a stranger can't start a family`, r.status === 403 && r.json.code === 'no_new_families', r)
  check(`${what}: or use the AI`, (await ai(stranger)).status === 403)
  r = await call('/sync/pull', stranger, { screens: 3, since: { shared: 0 } })
  check(`${what}: or see the family's foods`, r.status === 403 && !JSON.stringify(r.json).includes('oats'), r)

  const alex = await signIn('alex'), riley = await signIn('riley')
  r = await call('/old/claim', alex, { profileId: OLD.alex.id, pin: OLD.alex.pin, code: OLD.code })
  check(`${what}: the family already there still works`, r.status === 200 && r.json.family.isOwner && (await ai(alex)).status === 200, r)
  const code = (await call('/family/code', alex, {})).json.code
  r = await call('/family/join', riley, { code })
  check(`${what}: someone with the join code still gets in, and can use the AI`, r.status === 200 && (await ai(riley)).status === 200, r)

  const client = await signIn('client')
  r = await call('/coaching/accept', client, { code: (await call('/coaching/invite', alex, {})).json.code })
  check(`${what}: a coach's code still works`, r.status === 200 && r.json.family.members.length === 1, r)
  r = await call('/family/code', client, {})
  check(`${what}: but their own space can't be turned into a new family`, r.status === 403 && r.json.code === 'no_new_families', r)
  w.stop(); await new Promise((r) => setTimeout(r, 1500))
}
console.log(`RESULT ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

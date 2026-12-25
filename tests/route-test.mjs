// The website's own door to the Worker (functions/api): the real function on a private website, with a private test Worker
// behind it. Old and new addresses reach the same foods, recipes and meals, and every check still works through the door.
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startWorker } from './mf.mjs'
import { googleToken } from './google.mjs'

const OUT = process.env.TEST_OUT, REPO = process.env.REPO
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 400)}`) }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const w = await startWorker(8809)
// Outside the project, or it would use the project's own settings.
const dir = mkdtempSync(join(tmpdir(), 'food-log-route-'))
cpSync(`${OUT}/dist-sync`, `${dir}/dist`, { recursive: true }); cpSync(`${REPO}/functions`, `${dir}/functions`, { recursive: true })
// The website's real settings, joined to the private test Worker instead of the live one.
const real = readFileSync(`${REPO}/wrangler.toml`, 'utf8')
check('the website is joined to the live Worker by name', /binding = "WORKER"\s+service = "ai-food-log-worker"/.test(real) && /^name = "ai-food-log-worker"$/m.test(readFileSync(`${REPO}/worker/wrangler.toml`, 'utf8')))
writeFileSync(`${dir}/wrangler.toml`, real.replace('service = "ai-food-log-worker"', 'service = "food-log-test"'))
const site = spawn(process.execPath, [`${REPO}/node_modules/wrangler/bin/wrangler.js`, 'pages', 'dev', '--port', '8810', '--ip', '127.0.0.1', '--inspector-port', '9810'], { cwd: dir, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''; site.stdout.on('data', (d) => (log += d)); site.stderr.on('data', (d) => (log += d))
const NEW = 'http://127.0.0.1:8810/api', OLD = w.url
let up = false
for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(NEW + '/health', { signal: AbortSignal.timeout(5000) })).ok } catch {} if (!up) await wait(500) }

const call = async (base, path, { body, token, ip = '1.1.1.1', origin, method, secret } = {}) => {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...(token && { 'X-Device-Token': token }), ...(origin && { Origin: origin }), ...(secret && { 'X-App-Secret': secret }) }
  const res = await fetch(base + path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
  const text = await res.text(); let json = {}; try { json = JSON.parse(text) } catch {}
  return { status: res.status, json, text, headers: res.headers }
}
try {
  check('the door opens', up, log.slice(-900))
  const APP = 'https://localhost'
  let r = await call(NEW, '/sync/pull', { method: 'OPTIONS', origin: APP })
  check('the Android app may use it', r.status === 204 && r.headers.get('access-control-allow-origin') === APP, r)
  r = await call(NEW, '/sync/pull', { method: 'OPTIONS', origin: 'https://somewhere-else.example' })
  check('another website may not', r.status === 403 && !r.headers.get('access-control-allow-origin'), r)
  r = await call(NEW, '/me', { origin: 'https://somewhere-else.example' })
  check('nor by asking directly', r.status === 403, r)

  // A phone that signed in at the old address, with foods and meals already saved there.
  const idToken = googleToken({ sub: 'g-alex', email: 'alex@example.com', name: 'Alex' })
  r = await call(OLD, '/auth/google', { body: { idToken, deviceName: 'Phone' } })
  const token = r.json.token, scope = r.json.scope
  await call(OLD, '/family/create', { token, body: { name: 'Millers' } })
  const now = Date.now()
  const item = (sc, table, id, value, at = now) => ({ scope: sc, table, id, value: { id, ...value }, updatedAt: at, updatedBy: scope })
  const per100g = { calories: 100, protein: 5, carbs: 10, fat: 4 }
  r = await call(OLD, '/sync/push', { token, body: { screens: 3, changes: [
    item('shared', 'foods', 'custom', { name: 'My own granola', per100g, defaultServingGrams: 50, source: 'user', shared: true }),
    item('shared', 'foods', 'scanned', { name: 'Scanned crackers', barcode: '012345678905', per100g, defaultServingGrams: 30, source: 'off', shared: true }),
    item('shared', 'recipes', 'recipe', { name: 'My soup', ingredients: [] }),
    item(scope, 'meals', 'meal', { name: 'My breakfast', items: [] }),
    item(scope, 'entries', 'entry', { name: 'Toast', grams: 40, date: '2026-12-01' }),
  ] } })
  check('foods, a recipe, a meal and a diary entry are saved the old way', r.status === 200, r)
  const seen = async (base) => { const p = await call(base, '/sync/pull', { token, body: { screens: 3, since: { shared: 0, [scope]: 0 } } }); return { p, records: Object.values(p.json.scopes ?? {}).flatMap((s) => s.records) } }
  const before = await seen(OLD), after = await seen(NEW)
  const has = (l, id) => l.records.some((x) => x.id === id && x.value)
  check('the same sign-in still works through the door', after.p.status === 200, after.p)
  for (const [id, what] of [['custom', 'custom food'], ['scanned', 'scanned food'], ['recipe', 'recipe'], ['meal', 'saved meal'], ['entry', 'diary entry']]) check(`the ${what} is there`, has(after, id), after.records.map((x) => x.id))
  check('and everything is exactly the same as before', after.records.length >= 5 && JSON.stringify(after.records) === JSON.stringify(before.records))
  r = await call(NEW, '/sync/push', { token, body: { screens: 3, changes: [item('shared', 'foods', 'later', { name: 'Added later', per100g, defaultServingGrams: 10, source: 'user', shared: true }, now + 5)] } })
  check('a food saved through the door shows on phones still using the old address', r.status === 200 && has(await seen(OLD), 'later'), r)

  // Everything the Worker refuses, it still refuses.
  r = await call(NEW, '/sync/pull', { body: { screens: 3, since: { shared: 0 } } })
  check('no login, no data', r.status === 401 && !r.text.includes('granola'), r)
  const eve = (await call(NEW, '/auth/google', { ip: '3.3.3.3', body: { idToken: googleToken({ sub: 'g-eve', email: 'eve@example.com', name: 'Eve' }), deviceName: 'X' } })).json
  r = await call(NEW, '/sync/pull', { token: eve.token, body: { screens: 3, since: { [scope]: 0 } } })
  check("someone else can't read them", r.status === 403 && !r.text.includes('Toast'), r)

  // Answers that arrive bit by bit, searches with a question mark, and big photos.
  r = await call(NEW, '/ai/parse-food-stream', { token, body: { text: 'two eggs and toast' } })
  check('foods arrive line by line', r.status === 200 && r.text.trim().split('\n').length >= 2 && r.text.includes('"done":true'), r)
  r = await call(NEW, '/usda/search?q=apple', { token })
  check('a search keeps its words', r.status === 200 && r.json.foods?.length > 0, r)
  r = await call(NEW, '/ai/voice', { token, body: { audio: 'A'.repeat(3_000_000), type: 'audio/webm' } })
  check('something big gets through to the Worker', r.status === (await call(OLD, '/ai/voice', { token, body: { audio: 'A'.repeat(3_000_000), type: 'audio/webm' } })).status, r)

  // Wrong tries are counted for each connection, not for everyone together.
  let last; for (let i = 0; i < 12; i++) last = await call(NEW, '/usda/search?q=apple', { secret: 'wrong', ip: '7.7.7.7' })
  check('too many wrong passwords are stopped', last.status === 429, last)
  r = await call(NEW, '/usda/search?q=apple', { secret: 'wrong', ip: '8.8.4.4' })
  check('without stopping anyone else', r.status === 401, r)

  const first = new RegExp(readFileSync(`${REPO}/src/services/ai.ts`, 'utf8').match(/FIRST_ADDRESS = \/(.*)\/i/)[1], 'i')
  check("a phone that saved the Worker's first address moves to the door; an address of someone's own is kept", first.test('https://ai-food-log-worker.somebody.workers.dev/') && !first.test('https://my-worker.somebody.workers.dev') && !first.test('http://localhost:8787'))
  r = await fetch('http://127.0.0.1:8810/landing.html')
  check('the website itself is served as before', r.status === 200 && (await r.text()).includes('Fuel Log'))
} catch (e) { fail++; console.log('STOPPED', e) }
site.kill(); w.stop()
await wait(500)
try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch {}
console.log(`RESULT ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

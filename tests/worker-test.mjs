// Runs the real worker code with a made-up secret and a fake Anthropic. Never reads worker/.dev.vars.
import { pathToFileURL } from 'node:url'
const { default: worker } = await import(pathToFileURL(process.env.TEST_OUT + '/worker-bundle.mjs').href)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + x}`) }
const call = async (path, body, env) => {
  const res = await worker.fetch(new Request('https://w.test' + path, { method: 'POST', headers: { 'X-App-Secret': 's' }, body: JSON.stringify(body) }), { APP_ORIGIN: 'http://x', APP_SECRET: 's', ...env })
  return { status: res.status, json: await res.json() }
}
let reply = '{}'; let sent = null
globalThis.fetch = async (url, o) => {
  if (!String(url).includes('anthropic')) throw new Error('unexpected network: ' + url)
  sent = JSON.parse(o.body)
  return new Response(JSON.stringify({ content: [{ type: 'text', text: reply }] }), { status: 200 })
}
const real = { ANTHROPIC_API_KEY: 'fake' }
const mock = { MOCK_AI: 'true' }
const image = { mediaType: 'image/jpeg', data: 'AAAA' }
const item = { text: '2 cups rice', name: 'Rice', grams: 370, calories: 480, protein: 9, carbs: 105, fat: 1 }

let r = await call('/ai/read-front', { image }, mock); check('mock front', r.json.front?.name && r.json.front?.brand)
reply = '{"name":"Oat Crunch","brand":"Acme"}'; r = await call('/ai/read-front', { image }, real)
check('front reads name and brand', r.status === 200 && r.json.front.name === 'Oat Crunch' && r.json.front.brand === 'Acme', JSON.stringify(r))
check('front sends the photo', sent.messages[0].content[0].type === 'image')
reply = '{}'; r = await call('/ai/read-front', { image }, real); check('not a product is a clear failure', r.status === 422 && /product name/.test(r.json.error), JSON.stringify(r))
r = await call('/ai/read-front', { image: { mediaType: 'x', data: 'A' } }, mock); check('bad image refused', r.status === 400)

// Vitamins and minerals: estimates for foods, and what a pill holds.
reply = '{"foods":[{"i":1,"micros":{"iron":2.345,"zinc":9000,"note":1}},{"i":7,"micros":{"iron":1}}]}'
r = await call('/ai/estimate-micros', { foods: [{ name: 'Blah' }, { name: 'Chili', calories: 110, ingredients: ['beans', 5] }] }, real)
check('estimates come back in the order asked, with only sensible numbers', JSON.stringify(r.json.foods) === '[null,{"iron":2.35}]', JSON.stringify(r))
check('the estimate asks with the name, numbers and ingredients', /Chili/.test(sent.messages[0].content[0].text) && /beans/.test(sent.messages[0].content[0].text))
r = await call('/ai/estimate-micros', { foods: Array(16).fill({ name: 'x' }) }, real); check('at most 15 foods at once', r.status === 400)
r = await call('/ai/estimate-micros', { foods: 'x' }, real); check('a list is needed', r.status === 400)
reply = '{"name":"Vitamin D3","serving":"1 softgel","micros":{"vitaminD":125,"iron":-2}}'; r = await call('/ai/read-pill', { image }, real)
check('a pill label gives its name, serving and amounts', JSON.stringify(r.json.pill) === '{"name":"Vitamin D3","serving":"1 softgel","micros":{"vitaminD":125}}' && sent.messages[0].content[0].type === 'image', JSON.stringify(r))
reply = '{}'; r = await call('/ai/read-pill', { image }, real); check('not a label gives nothing', r.status === 200 && !Object.keys(r.json.pill.micros).length)

reply = JSON.stringify({ name: 'Rice bowl', servings: 2, items: [item] })
r = await call('/recipe/import', { text: 'Rice bowl\n2 cups rice' }, real)
check('pasted recipe works', r.status === 200 && r.json.recipe.via === 'text' && r.json.recipe.ingredients.length === 1 && r.json.recipe.sourceUrl === '', JSON.stringify(r))
reply = '{}'; r = await call('/recipe/import', { text: 'hello there' }, real); check('no recipe says so', r.status === 422 && /Couldn't find/.test(r.json.error), JSON.stringify(r))
reply = '{"name":"X","servings":1,"items":[]}'; r = await call('/recipe/import', { text: 'x' }, real); check('no ingredients is a failure', r.status === 422 && !r.json.recipe, JSON.stringify(r))
reply = 'sorry, no json here'; r = await call('/recipe/import', { text: 'x' }, real); check('junk reply is a failure', r.status === 422 && !r.json.recipe, JSON.stringify(r))
reply = '{"name":"cut off'; r = await call('/recipe/import', { text: 'x' }, real); check('broken reply is a failure', r.status === 422, JSON.stringify(r))
r = await call('/recipe/import', { text: '   ' }, real); check('blank text refused', r.status === 400)
r = await call('/recipe/import', { text: 'a'.repeat(12001) }, real); check('too long refused plainly', r.status === 400 && /too long/.test(r.json.error))
r = await call('/recipe/import', { text: 'no numbers here' }, mock); check('mock fails without ingredients', r.status === 422)
r = await call('/recipe/import', { text: '2 cups rice' }, mock); check('mock works', r.status === 200 && r.json.recipe.ingredients.length > 0)
r = await call('/recipe/import', { url: 'https://evil.example/x' }, mock); check('link allowlist still enforced', r.status === 403)
r = await call('/recipe/import', { url: 'https://www.allrecipes.com/recipe/1/' }, mock); check('link import still works', r.status === 200 && r.json.recipe.sourceUrl.includes('allrecipes'))
// ---- streaming, and the model comparison
const lines = async (res) => (await res.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l))
const post = (path, body, env, secret = 's') => worker.fetch(new Request('https://w.test' + path, { method: 'POST', headers: { 'X-App-Secret': secret }, body: JSON.stringify(body) }), { APP_ORIGIN: 'https://a.test', APP_SECRET: 's', ...env })
const sse = (pieces) => { const enc = new TextEncoder(); return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('event: message_start\ndata: {"type":"message_start"}\n\n')); c.enqueue(enc.encode('data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hmm"}}\n\n')); for (const p of pieces) { const s = 'data: ' + JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: p } }) + '\n\n'; c.enqueue(enc.encode(s.slice(0, 9))); c.enqueue(enc.encode(s.slice(9))) } c.close() } }), { status: 200 }) }
const food = (name, calories) => JSON.stringify({ name, grams: 100, calories, protein: 1, carbs: 2, fat: 3 })
let stream = null; let upstream = 200; let upstreamBody = '{}'
const plain = globalThis.fetch
globalThis.fetch = async (url, o) => { const body = JSON.parse(o.body); sent = body; if (upstream !== 200) return new Response(upstreamBody, { status: upstream }); return body.stream ? sse(stream) : plain(url, o) }
stream = [food('Eggs', 150).slice(0, 12), food('Eggs', 150).slice(12) + '\n' + food('Toast', 130).slice(0, 5), food('Toast', 130).slice(5) + '\n']
let out = await lines(await post('/ai/parse-food-stream', { text: 'eggs and toast' }, real))
check('foods arrive one per line, even split across pieces', out.length === 3 && out[0].item?.name === 'Eggs' && out[1].item?.name === 'Toast' && out[2].done === true, JSON.stringify(out))
check('asks the AI to stream', sent.stream === true)
stream = ['```\n', food('Eggs', 150) + '\n', 'not json\n', food('', 1) + '\n', '```\n', food('Toast', 130)]
out = await lines(await post('/ai/parse-food-stream', { text: 'x' }, real))
check('skips junk lines, and a last line with no ending', out.filter((l) => l.item).map((l) => l.item.name).join() === 'Eggs,Toast' && out.at(-1).done, JSON.stringify(out))
stream = ['{"items":[', food('Eggs', 150), ',', food('Toast', 130), ']}']
out = await lines(await post('/ai/parse-food-stream', { text: 'x' }, real))
check('a single list still works', out.filter((l) => l.item).length === 2 && out.at(-1).done, JSON.stringify(out))
stream = ['I cannot help']
out = await lines(await post('/ai/parse-food-stream', { text: 'x' }, real))
check('an unreadable answer ends with a reason', out.at(-1).code === 'bad_reply', JSON.stringify(out))
out = await lines(await post('/ai/parse-food-stream', { text: '2 eggs' }, mock))
check('test mode streams too', out[0].item && out.at(-1).done, JSON.stringify(out))
let res = await post('/ai/parse-food-stream', { text: '' }, real); check('empty text refused', res.status === 400)
res = await post('/ai/parse-food-stream', { text: 'x' }, real, 'wrong'); check('stream needs the password', res.status === 401)
res = await post('/ai/parse-food-stream', { text: 'x' }, {}); check('missing key says so', (await res.json()).code === 'ai_key')
upstream = 401; res = await post('/ai/parse-food-stream', { text: 'x' }, real); check('refused key says so', res.status === 502 && (await res.json()).code === 'ai_key')
upstream = 429; res = await post('/ai/parse-food', { text: 'x' }, real); check('busy says so', (await res.json()).code === 'ai_busy')
upstream = 400; upstreamBody = '{"error":{"message":"Your credit balance is too low"}}'; res = await post('/ai/parse-food', { text: 'x' }, real); check('no credit says so', (await res.json()).code === 'ai_credit')
upstream = 200
stream = [food('Eggs', 150) + '\n']
await lines(await post('/ai/parse-food-stream', { text: 'x' }, { ...real, MODEL: 'big', TYPED_MODEL: 'small' })); check('TYPED_MODEL is used for typed meals', sent.model === 'small')
await lines(await post('/ai/parse-food-stream', { text: 'x' }, { ...real, MODEL: 'big' })); check('otherwise MODEL', sent.model === 'big')
reply = '{"items":[' + food('Eggs', 150) + ']}'
res = await post('/ai/compare', { text: 'x', model: 'claude-haiku-5-5', effort: 'low' }, real); const body = await res.json()
check('compare runs the chosen model', res.status === 200 && sent.model === 'claude-haiku-5-5' && sent.output_config.effort === 'low' && body.items.length === 1, JSON.stringify(body))
res = await post('/ai/compare', { text: 'x', model: 'claude-opus-5-5' }, real); check('compare refuses other models', res.status === 400)
res = await post('/ai/compare', { text: 'x', model: 'claude-haiku-5-5' }, real, 'wrong'); check('compare needs the password', res.status === 401)

// The live Worker only accepts the website and the Android app, not a test website on someone's computer.
const { readFileSync } = await import('node:fs')
const liveOrigins = readFileSync(process.env.REPO + '/worker/wrangler.toml', 'utf8').match(/^APP_ORIGIN = "(.*)"/m)?.[1].split(',') ?? []
check('the live Worker accepts only the website and the app', liveOrigins.join() === 'https://ai-food-log.pages.dev,https://localhost', liveOrigins.join())

// ---------- Voice: a recording turned into words by Cloudflare's speech AI ----------
{
  const b64 = (t) => Buffer.from(t).toString('base64')
  let v = await call('/ai/voice', { audio: b64('say:two eggs and toast'), type: 'audio/webm' }, mock)
  check('voice (pretend AI) turns a recording into words', v.status === 200 && v.json.text === 'two eggs and toast', JSON.stringify(v))
  let heard = null
  const AI = { run: async (model, input) => { heard = { model, input }; return { text: ' a banana \n' } } }
  v = await call('/ai/voice', { audio: 'AAAA', type: 'audio/webm;codecs=opus', language: 'en' }, { ...real, AI })
  check('voice uses the speech AI and tidies its words', v.status === 200 && v.json.text === 'a banana' && heard.model === '@cf/openai/whisper-large-v3-turbo' && heard.input.audio === 'AAAA' && heard.input.language === 'en', JSON.stringify([v, heard]))
  check('voice never sends the recording to Claude', sent === null || !JSON.stringify(sent).includes('AAAA'))
  v = await call('/ai/voice', { audio: 'AAAA', type: 'audio/webm' }, real)
  check('without the speech AI, voice says so with a code the app understands', v.status === 503 && v.json.code === 'voice_off', JSON.stringify(v))
  v = await call('/ai/voice', { audio: 'AAAA', type: 'audio/webm' }, { ...real, AI: { run: async () => { throw new Error('down') } } })
  check('a speech AI failure has the same code', v.status === 502 && v.json.code === 'voice_off', JSON.stringify(v))
  v = await call('/ai/voice', { audio: 'AAAA', type: 'text/html' }, mock)
  check('only audio is accepted', v.status === 400, JSON.stringify(v))
  v = await call('/ai/voice', { audio: 'A'.repeat(3_000_001), type: 'audio/webm' }, mock)
  check('a recording that is far too long is refused', v.status === 413, JSON.stringify(v))
  const r2 = await worker.fetch(new Request('https://w.test/ai/voice', { method: 'POST', body: JSON.stringify({ audio: 'AAAA', type: 'audio/webm' }) }), { APP_ORIGIN: 'http://x', APP_SECRET: 's', ...mock })
  check('voice needs the app password or a signed-in device', r2.status === 401, r2.status)
  check('the live Worker has the speech AI switched on', /^\[ai\]\s*\nbinding = "AI"/m.test(readFileSync(process.env.REPO + '/worker/wrangler.toml', 'utf8')))
}

// Chat answers with small slips still read (the owner, Dec 17 2026: a seven-food meal gave "Couldn't read the AI's answer").
{
  const items = '[{"name":"whole wheat bread","amount":4,"unit":"slice","grams":160},{"name":"avocado","amount":1/2,"unit":"piece","grams":75,},]'
  reply = 'Here you go:\n```json\n{"intent":"draft","items":' + items + ',"reply":"Got it, {all} of it."}\n```\nAnything else?'
  let r = await call('/ai/chat', { message: 'four slices of bread and half an avocado' }, real)
  check('chat reads an answer in a code fence, with a fraction and extra commas', r.status === 200 && r.json.items?.length === 2 && r.json.items[1].amount === 0.5, JSON.stringify(r.json))
  check('chat leaves the AI room for a long meal', sent?.max_tokens >= 4000, String(sent?.max_tokens))
  reply = '{"intent":"draft","items":[{"name":"tuna","amount":2,"unit":"can"'
  r = await call('/ai/chat', { message: 'two cans of tuna' }, real)
  check('an answer cut off part way still says it could not be read', r.status === 502 && r.json.code === 'bad_reply', JSON.stringify(r.json))
}

console.log(`\nWORKER ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

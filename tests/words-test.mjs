// The loading words: shown only for waits over half a second, one transition per wait, words every ~2 s with no repeats,
// Quiet Canvas colors at phone and desktop size, and nothing moving with reduce motion on.
import { DESKTOP, PHONE, S, openChrome, wait } from './cdp.mjs'
import { TRANSITIONS, WORDS, wordPicker } from '../src/services/loadingWords.ts'

const { send, ev, shot, click, byAria, text, check, finish } = await openChrome(9412, S + '/shots-words')

// ---- The word list and picker, on their own
check('44 words, as in the reference', WORDS.length === 44 && WORDS[0] === 'Simmering' && WORDS.at(-1) === 'Tickling the turnips', WORDS.length)
check('six transitions', TRANSITIONS.join() === 'fade,slot,blur,type,cascade,scramble')
{
  const next = wordPicker()
  const round = Array.from({ length: WORDS.length }, next)
  check('no repeats until the list runs out', new Set(round).size === WORDS.length)
  let back = true
  for (let r = 0; r < 30; r++) {
    const last = round.at(-1)
    const again = Array.from({ length: WORDS.length }, next)
    if (again[0] === last) back = false
    round.splice(0, round.length, ...again)
  }
  check('a new round never repeats the last word', back)
}

// ---- In the app: online search answers slowly or quickly, as set here
await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__delay = 2600; const real = window.fetch.bind(window);
  window.fetch = async (u, o) => { u = String(u);
    if (!/localhost:4179/.test(u)) { await new Promise(r => setTimeout(r, window.__delay)); return new Response(JSON.stringify({ foods: [], products: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }) }
    return real(u, o) }`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1800)
await click('Today'); await click('Search')

const state = () => ev(`[...document.querySelectorAll('[data-loading-words]')].map(e=>e.dataset.loadingWords).join()`)
const word = async () => (await ev(`document.querySelector('[data-loading-words] .lw-word')?.textContent ?? ''`)).replace(/\u00a0/g, ' ')

await ev('window.__delay = 150')
await byAria('Search for a food', 'quick')
await wait(250)
check('a quick wait shows nothing', ['', 'waiting'].includes(await state()), await state())
await wait(600)
check('and nothing after it ends', (await state()) === '', await state())

await ev('window.__delay = 20000')
await byAria('Search for a food', 'slow food')
await wait(300 + 250)
check('not shown in the first half second of a wait', (await state()) === 'waiting', await state())
await wait(800)
const picked = await state()
check('then shown, with one of the six transitions', TRANSITIONS.includes(picked), picked)
check('screen readers hear what it is for', (await text()).includes('Searching online'))
const seen = []
for (let i = 0; i < 20; i++) { seen.push((await word()).replace(/…$/, '')); await wait(500) }
// Typewriter and Scramble show part of a word on the way, so only whole words count here.
const words = [...new Set(seen.filter((w) => WORDS.includes(w)))]
check('words come from the list', picked === 'scramble' || seen.filter(Boolean).every((w) => WORDS.some((x) => x.startsWith(w))), seen.join(' | '))
check('words change about every 2 to 3 seconds', words.length >= 3 && words.length <= 7, words.join(' | '))
check('the transition stays the same for the whole wait', (await state()) === picked)
await shot('01-phone-' + picked)

const look = await ev(`(()=>{const el=document.querySelector('[data-loading-words]');const s=getComputedStyle(el.querySelector('.macro-ring-part'));const k=getComputedStyle(el.querySelector('.macro-ring-track'));const w=getComputedStyle(el.querySelector('.lw-word'));return {top:s.stroke, ring:k.stroke, ink:w.color, font:w.fontFamily, spin:s.animationName, right:el.getBoundingClientRect().right}})()`)
check('design colors', look.top === 'rgb(56, 109, 87)' && look.ring === 'rgb(241, 245, 249)' && look.ink === 'rgb(15, 23, 42)', JSON.stringify(look))
check('Geist font', look.font.includes('Geist'), look.font)
check('the Macro Ring fills in turn', look.spin === 'macro-ring-fill', look.spin)
check('fits on a phone', look.right <= 390)

// A new wait may get a different transition: over a few waits, more than one shows up.
const kinds = new Set([picked])
for (let i = 0; i < 8 && kinds.size < 2; i++) {
  await byAria('Search for a food', 'slow food ' + i)
  await wait(1200)
  kinds.add(await state())
}
check('each wait picks its own transition', kinds.size >= 2, [...kinds].join())

// ---- Desktop
await send('Emulation.setDeviceMetricsOverride', DESKTOP)
await wait(300)
await byAria('Search for a food', 'desk food')
await wait(1200)
check('shows on desktop too', TRANSITIONS.includes(await state()))
await shot('02-desktop')

// ---- Reduce motion: nothing moves, words still change
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
await send('Emulation.setDeviceMetricsOverride', PHONE)
await byAria('Search for a food', 'still food')
await wait(1200)
const still = await ev(`(()=>{const el=document.querySelector('[data-loading-words]');const all=[...el.querySelectorAll('.lw-w,.lw-ch,.lw-caret')];return {ring:getComputedStyle(el.querySelector('.macro-ring-part')).animationName,anim:all.map(e=>getComputedStyle(e).animationName), word:el.querySelector('.lw-word').textContent}})()`)
check('reduce motion: the words stand still', still.anim.every((a) => a === 'none'), still.anim.join())
check('reduce motion: the ring only fades, in turn', still.ring === 'macro-ring-still', still.ring)
check('reduce motion: the whole word shows at once', WORDS.includes(still.word), still.word)
const first = still.word
await wait(2500)
check('reduce motion: words still change', (await word()) !== first)
await shot('03-still')

// ---- The meal review waits the same way
await send('Emulation.setEmulatedMedia', { features: [] })
await ev('window.__delay = 4000')
await click('Today')
await byAria('What did you eat?', '2 eggs').catch(async () => {
  await ev(`(()=>{const i=document.querySelector('input[placeholder="What did you eat?"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'2 eggs');i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
})
await wait(200)
await click('Review food →')
await wait(900)
check('reading a meal shows the loading words', TRANSITIONS.includes(await state()) && (await text()).includes('Reading what you ate'), await state())
await shot('04-review')

finish()

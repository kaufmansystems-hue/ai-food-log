// Speaking in the Android app, with a pretend speech plugin that behaves like newer Android phones: words arrive as
// they're spoken, and the end may bring nothing more. Every way it ends must leave words in the box or a clear message.
import { SPEECH_TIMING, RECORD_TIMING, listenWith, listenWithPopup, recordWith, usePopup } from '../src/services/speech.ts'

let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x)}`) }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
Object.assign(SPEECH_TIMING, { lastWords: 120, afterWords: 40, longest: 2000 })
globalThis.navigator ??= { language: 'en-US' }
const mem = {}
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = String(v)), removeItem: (k) => delete mem[k] }

function fake({ available = true, granted = true, startFails, popupSays } = {}) {
  const on = {}
  const p = {
    stopped: 0,
    available: async () => ({ available }),
    requestPermissions: async () => ({ speechRecognition: granted ? 'granted' : 'denied' }),
    start: async (o) => { if (startFails) throw new Error(startFails); if (o.popup) return { matches: popupSays ? [popupSays] : [] } },
    stop: async () => { p.stopped++ },
    addListener: async (event, run) => { on[event] = run; return { remove: async () => delete on[event] } },
    emit: (event, data) => on[event]?.(data),
    listening: () => Object.keys(on).length,
  }
  return p
}
const run = (plugin) => {
  const out = { text: undefined, problem: 'not ended', working: false, ends: 0 }
  const stop = listenWith(plugin, { onText: (t) => (out.text = t), onWorking: () => (out.working = true), onEnd: (pr) => { out.problem = pr; out.ends++ } })
  return { out, stop }
}

{
  const p = fake(); const { out } = run(p); await wait(20)
  p.emit('partialResults', { matches: ['two eggs'] }); p.emit('partialResults', { matches: ['two eggs and toast'] })
  p.emit('listeningState', { status: 'stopped' }); await wait(200)
  check('ends by itself: the latest words go in the box', out.text === 'two eggs and toast' && out.problem === undefined && out.ends === 1, out)
  check('it shows it is working on the words', out.working)
  check('and stops listening for events', p.listening() === 0)
}
{
  const p = fake(); const { out, stop } = run(p); await wait(20)
  p.emit('partialResults', { matches: ['a banana'] })
  stop(); await wait(200)
  check('tapping stop keeps the words heard so far', out.text === 'a banana' && out.ends === 1 && p.stopped === 1, out)
}
{
  const p = fake(); const { out, stop } = run(p); await wait(20)
  p.emit('partialResults', { matches: ['oat'] }); stop(); await wait(10)
  p.emit('partialResults', { matches: ['oatmeal with berries'] }); await wait(100)
  check('the final words after stopping are used', out.text === 'oatmeal with berries' && out.ends === 1, out)
}
{
  const p = fake(); const { out, stop } = run(p); await wait(20)
  stop(); await wait(200)
  check('nothing heard says so, never stuck on Processing', out.text === undefined && out.problem === 'nothing-heard' && out.ends === 1, out)
}
{
  const p = fake({ startFails: 'No match' }); const { out } = run(p); await wait(50)
  check('a recognizer error ends clearly', out.problem === 'nothing-heard' && out.ends === 1, out)
}
{
  const p = fake({ granted: false }); const { out } = run(p); await wait(50)
  check('no microphone permission says so', out.problem === 'blocked', out)
}
{
  const p = fake(); const { out } = run(p); await wait(20)
  p.emit('partialResults', { matches: ['soup'] }); await wait(2300)
  check('a very long listen still ends, with the words', out.text === 'soup' && out.ends === 1 && p.stopped === 1, out)
}
{
  delete mem['speech-use-popup']
  const p = fake(); const { out, stop } = run(p); await wait(20)
  p.emit('partialResults', { matches: ['an apple'] }); stop(); await wait(200)
  check('when words come back, the quiet way stays', !usePopup(), mem)
}
{
  const p = fake(); const { out, stop } = run(p); await wait(20)
  stop(); await wait(200)
  check('when no words ever come back, the voice box is used next time', usePopup() && out.problem === 'nothing-heard', mem)
}
{
  const p = fake({ popupSays: 'two slices of toast' }); const out = {}
  listenWithPopup(p, { onText: (t) => (out.text = t), onWorking: () => {}, onEnd: (pr) => (out.problem = pr ?? 'none') }); await wait(30)
  check('the voice box puts its words in the box', out.text === 'two slices of toast' && out.problem === 'none', out)
}
{
  const p = fake({ startFails: '0' }); const out = {}
  listenWithPopup(p, { onText: (t) => (out.text = t), onWorking: () => {}, onEnd: (pr) => (out.problem = pr) }); await wait(30)
  check('closing the voice box says nothing was heard, and keeps it', out.problem === 'nothing-heard' && usePopup(), out)
}
{
  const p = fake({ startFails: 'No Activity found to handle Intent' }); const out = {}
  listenWithPopup(p, { onText: (t) => (out.text = t), onWorking: () => {}, onEnd: (pr) => (out.problem = pr) }); await wait(30)
  check('a phone with no voice box goes back to the quiet way', out.problem === 'failed' && !usePopup(), out)
}
// ---------- Recording, then the Worker's speech AI ----------
RECORD_TIMING.longest = 300
function rec({ micFails, says = '', sendFails, slowMic = 0, types = ['audio/webm;codecs=opus'] } = {}) {
  const t = { tracksStopped: 0, sent: null, started: 0 }
  class R {
    static isTypeSupported(x) { return types.includes(x) }
    constructor(stream, o) { this.state = 'inactive'; this.mimeType = o?.mimeType ?? '' }
    start() { this.state = 'recording'; t.started++ }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['sound'], { type: 'audio/webm' }) }); setTimeout(() => this.onstop?.(), 5) }
  }
  const parts = {
    getStream: async () => { await wait(slowMic); if (micFails) throw Object.assign(new Error('no'), { name: micFails }); return { getTracks: () => [{ stop: () => t.tracksStopped++ }] } },
    Recorder: R,
    transcribe: async (blob, type) => { t.sent = { size: blob.size, type }; if (sendFails) throw sendFails; return says },
  }
  const out = { text: undefined, problem: 'not ended', working: false, ends: 0 }
  const stop = recordWith(parts, { onText: (x) => (out.text = x), onWorking: () => (out.working = true), onEnd: (pr) => { out.problem = pr; out.ends++ } })
  return { t, out, stop }
}
{
  const { t, out, stop } = rec({ says: ' two eggs and toast ' }); await wait(20)
  check('recording starts when the mic is ready', t.started === 1)
  stop(); await wait(50)
  check('tapping stop sends the recording and puts the words in the box', out.text === 'two eggs and toast' && out.problem === undefined && out.ends === 1 && out.working, out)
  check('it sends the audio with its type, and lets go of the mic', t.sent?.type === 'audio/webm' && t.sent.size > 0 && t.tracksStopped === 1, t)
}
{
  const { out, stop } = rec({ says: '' }); await wait(20); stop(); await wait(50)
  check('a recording with no words says nothing was heard', out.problem === 'nothing-heard' && out.ends === 1, out)
}
{
  const { out } = rec({ micFails: 'NotAllowedError' }); await wait(30)
  check('a blocked microphone says so', out.problem === 'blocked' && out.ends === 1, out)
}
{
  const { out } = rec({ micFails: 'NotFoundError' }); await wait(30)
  check('no microphone says so', out.problem === 'no-mic', out)
}
{
  const { out, stop } = rec({ sendFails: Object.assign(new Error('x'), { code: 'offline', status: 0 }) }); await wait(20); stop(); await wait(50)
  check('no internet says so', out.problem === 'offline' && out.ends === 1, out)
}
{
  const { out, stop } = rec({ sendFails: Object.assign(new Error('x'), { code: 'voice_off', status: 503 }) }); await wait(20); stop(); await wait(50)
  check('when the speech AI is off, it ends clearly', out.problem === 'failed' && out.ends === 1, out)
}
{
  const { t, out, stop } = rec({ slowMic: 60, says: 'hi' }); await wait(10); stop(); await wait(120)
  check('stopping before the mic is ready ends clearly and lets go of the mic', out.problem === 'nothing-heard' && out.ends === 1 && t.tracksStopped === 1 && t.started === 0, [out, t])
}
{
  const { out } = rec({ says: 'a long story' }); await wait(450)
  check('a very long recording stops by itself and is still used', out.text === 'a long story' && out.ends === 1, out)
}
{
  const { out, stop } = rec({ says: 'soup', types: [] }); await wait(20); stop(); await wait(50)
  check('a phone that names no audio type still records', out.text === 'soup', out)
}
console.log(`RESULT ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

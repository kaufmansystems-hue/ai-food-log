import { isApp } from './native.ts'

interface RecognitionResult {
  results: ArrayLike<ArrayLike<{ transcript: string }>>
}
interface Recognition {
  lang: string
  interimResults: boolean
  onresult: ((e: RecognitionResult) => void) | null
  onerror: ((e: { error?: string }) => void) | null
  onspeechend: (() => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
}
type RecognitionCtor = new () => Recognition

const ctor = (): RecognitionCtor | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export const speechSupported = (): boolean => isApp() || !!ctor()

export type SpeechProblem = 'blocked' | 'no-mic' | 'offline' | 'nothing-heard' | 'failed'

const PROBLEMS: Record<string, SpeechProblem> = {
  'not-allowed': 'blocked',
  'service-not-allowed': 'blocked',
  'audio-capture': 'no-mic',
  network: 'offline',
  'no-speech': 'nothing-heard',
}

interface Handlers {
  onText: (text: string) => void
  /** The person stopped talking and the words are being worked out. */
  onWorking: () => void
  /** Always called once at the end, with what went wrong if anything did. */
  onEnd: (problem?: SpeechProblem) => void
}

/** The parts of the phone's speech plugin used here, so a pretend one can stand in for tests. */
export interface SpeechPlugin {
  available(): Promise<{ available: boolean }>
  requestPermissions(): Promise<{ speechRecognition: string }>
  start(o: { language: string; maxResults: number; partialResults: boolean; popup: boolean }): Promise<unknown>
  stop(): Promise<void>
  isListening?(): Promise<{ listening: boolean }>
  addListener(event: 'partialResults', run: (d: { matches?: string[] }) => void): Promise<{ remove: () => Promise<void> }>
  addListener(event: 'listeningState', run: (d: { status: 'started' | 'stopped' }) => void): Promise<{ remove: () => Promise<void> }>
}

/** How long to wait for the last words once listening has ended, and the longest one go can last. */
export const SPEECH_TIMING = { lastWords: 4000, afterWords: 500, longest: 60_000, check: 1000 }

/**
 * Some phones listen quietly but never hand back any words. When that happens, the next tap uses the phone's own voice
 * box instead (Google's "Speak now"), which works on far more phones. Remembered on this phone only.
 */
const POPUP_FLAG = 'speech-use-popup'
const store = (): Storage | undefined => {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}
export const usePopup = (): boolean => {
  try {
    return store()?.getItem(POPUP_FLAG) === '1'
  } catch {
    return false
  }
}
const setPopup = (on: boolean) => {
  try {
    if (on) store()?.setItem(POPUP_FLAG, '1')
    else store()?.removeItem(POPUP_FLAG)
  } catch {
    /* fine: it just won't be remembered */
  }
}

/** The phone's voice box: it shows its own "Speak now" screen and hands back the words, or says what went wrong. */
export function listenWithPopup(plugin: SpeechPlugin, { onText, onWorking, onEnd }: Handlers): () => void {
  let finished = false
  const finish = (text?: string, problem?: SpeechProblem) => {
    if (finished) return
    finished = true
    if (text) {
      onText(text)
      onEnd()
    } else onEnd(problem ?? 'nothing-heard')
  }
  void (async () => {
    if (!(await plugin.available()).available) return finish(undefined, 'failed')
    if ((await plugin.requestPermissions()).speechRecognition !== 'granted') return finish(undefined, 'blocked')
    const r = (await plugin.start({ language: navigator.language || 'en-US', maxResults: 1, partialResults: false, popup: true })) as { matches?: string[] } | undefined
    finish(r?.matches?.[0]?.trim())
  })().catch((e: unknown) => {
    const m = e instanceof Error ? e.message : String(e)
    // "0" is the voice box being closed without words. Anything else unexpected means this phone has no voice box,
    // so go back to the quiet way next time.
    if (/^0$|no match|no speech|didn't understand|timeout/i.test(m)) return finish(undefined, 'nothing-heard')
    if (/network/i.test(m)) return finish(undefined, 'offline')
    setPopup(false)
    finish(undefined, 'failed')
  })
  return () => {
    onWorking()
  }
}

/**
 * Listen with the phone's speech plugin. Words arrive bit by bit while talking; the latest are kept, and when listening
 * ends, by itself or because I tapped stop, they go into the box. It always ends in a clear state, never stuck.
 */
export function listenWith(plugin: SpeechPlugin, { onText, onWorking, onEnd }: Handlers): () => void {
  let latest = ''
  let finished = false
  let ending = false
  let started = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const removers: (() => Promise<void>)[] = []
  const finish = (problem?: SpeechProblem) => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    clearTimeout(longest)
    clearInterval(check)
    removers.forEach((r) => void r().catch(() => undefined))
    if (latest) {
      onText(latest)
      onEnd()
    } else {
      // Listening ran but not a single word came back: this phone's quiet listening doesn't work, so use its voice box next time.
      if (started && !problem) setPopup(true)
      onEnd(problem ?? 'nothing-heard')
    }
  }
  const finishIn = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(() => finish(), ms)
  }
  const end = () => {
    if (ending) return
    ending = true
    onWorking()
    finishIn(SPEECH_TIMING.lastWords)
  }
  const longest = setTimeout(() => {
    void plugin.stop().catch(() => undefined)
    end()
  }, SPEECH_TIMING.longest)
  // The plugin doesn't report errors once listening has begun, so check it is still listening.
  const check = setInterval(() => {
    if (finished || ending) return clearInterval(check)
    void plugin.isListening?.().then((r) => {
      if (!r.listening && started) end()
    }, () => undefined)
  }, SPEECH_TIMING.check)

  void (async () => {
    if (!(await plugin.available()).available) return finish('failed')
    if ((await plugin.requestPermissions()).speechRecognition !== 'granted') return finish('blocked')
    removers.push(
      (
        await plugin.addListener('partialResults', (d) => {
          const words = d.matches?.[0]?.trim()
          if (words) latest = words
          // Once listening has ended, the final words come in one last time; take them and finish.
          if (ending && words) finishIn(SPEECH_TIMING.afterWords)
        })
      ).remove,
    )
    removers.push((await plugin.addListener('listeningState', (d) => d.status === 'stopped' && end())).remove)
    if (finished) return
    await plugin.start({ language: navigator.language || 'en-US', maxResults: 1, partialResults: true, popup: false })
    started = true
  })().catch((e: unknown) => finish(e instanceof Error && /no match|no speech|didn't understand|timeout/i.test(e.message) ? 'nothing-heard' : 'failed'))

  return () => {
    void plugin.stop().catch(() => undefined)
    end()
  }
}

/** The phone's own speech recognition, for the app. */
function listenInApp(handlers: Handlers): () => void {
  let stop: () => void = () => undefined
  let stopped = false
  void import('@capacitor-community/speech-recognition')
    .then(({ SpeechRecognition }) => {
      const plugin = SpeechRecognition as unknown as SpeechPlugin
      stop = (usePopup() ? listenWithPopup : listenWith)(plugin, handlers)
      if (stopped) stop()
    })
    .catch(() => handlers.onEnd('failed'))
  return () => {
    stopped = true
    stop()
  }
}

/** What recording needs, so pretend ones can stand in for tests. */
export interface RecordingParts {
  getStream(): Promise<MediaStream>
  Recorder: typeof MediaRecorder
  /** Sends the recording to the Worker and gives back the words heard ('' for none). */
  transcribe(audio: Blob, type: string): Promise<string>
}

/** The longest one recording can last. */
export const RECORD_TIMING = { longest: 60_000 }

/**
 * After the Worker says its speech AI isn't working, go back to the phone's own listening on this phone.
 * It is tried again the next time the app opens.
 */
let workerVoiceOff = false

const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']

/**
 * Record with the microphone, then have the Worker's speech AI turn the recording into words. This works on any phone
 * with a microphone, whatever voice services it has. It always ends in a clear state, never stuck.
 */
export function recordWith(parts: RecordingParts, { onText, onWorking, onEnd }: Handlers): () => void {
  let finished = false
  let stopped = false
  let recorder: MediaRecorder | undefined
  let stream: MediaStream | undefined
  const release = () => {
    stream?.getTracks().forEach((t) => t.stop())
    stream = undefined
  }
  const finish = (problem?: SpeechProblem, text?: string) => {
    if (finished) return
    finished = true
    clearTimeout(longest)
    release()
    if (text) {
      onText(text)
      onEnd()
    } else onEnd(problem ?? 'nothing-heard')
  }
  const stop = () => {
    if (stopped || finished) return
    stopped = true
    onWorking()
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    else finish('nothing-heard')
  }
  const longest = setTimeout(stop, RECORD_TIMING.longest)

  void (async () => {
    try {
      stream = await parts.getStream()
    } catch (e) {
      const name = (e as { name?: string })?.name ?? ''
      return finish(/NotAllowed|Security|Permission/i.test(name) ? 'blocked' : /NotFound|Overconstrained|NotReadable/i.test(name) ? 'no-mic' : 'failed')
    }
    if (finished || stopped) {
      release()
      return finish('nothing-heard')
    }
    const type = AUDIO_TYPES.find((t) => parts.Recorder.isTypeSupported?.(t)) ?? ''
    const chunks: Blob[] = []
    recorder = type ? new parts.Recorder(stream, { mimeType: type }) : new parts.Recorder(stream)
    recorder.ondataavailable = (e) => {
      if (e.data?.size) chunks.push(e.data)
    }
    recorder.onerror = () => finish('failed')
    recorder.onstop = () => {
      release()
      const kind = (recorder?.mimeType || type || 'audio/webm').split(';')[0]
      const audio = new Blob(chunks, { type: kind })
      if (!audio.size) return finish('nothing-heard')
      parts.transcribe(audio, kind).then(
        (text) => finish(undefined, text.trim()),
        (e: unknown) => {
          // A WorkerError from ai.ts, read by its fields so this file loads without it.
          const { code, status } = (e ?? {}) as { code?: string; status?: number }
          if (code === 'offline' || code === 'unreachable' || code === 'timeout') return finish('offline')
          // The Worker can't turn speech into words right now: use the phone's own listening next time.
          if (code === 'voice_off' || status === 404) workerVoiceOff = true
          finish('failed')
        },
      )
    }
    recorder.start()
  })()

  return stop
}

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

/** The real microphone and the Worker. */
const realRecording = (): RecordingParts => ({
  getStream: () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }),
  Recorder: MediaRecorder,
  transcribe: async (audio, type) => {
    const language = (navigator.language || 'en').slice(0, 2).toLowerCase()
    const { workerFetch } = await import('./ai.ts')
    const { text } = await workerFetch<{ text?: string }>('/ai/voice', { audio: await blobToBase64(audio), type, language })
    return text ?? ''
  },
})

export const canRecord = (): boolean =>
  typeof MediaRecorder !== 'undefined' && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/** Listen once. Returns a stop function. */
export function listen(handlers: Handlers): () => void {
  if (isApp()) return canRecord() && !workerVoiceOff ? recordWith(realRecording(), handlers) : listenInApp(handlers)
  const { onText, onWorking, onEnd } = handlers
  const Ctor = ctor()
  if (!Ctor) {
    onEnd('failed')
    return () => undefined
  }
  let problem: SpeechProblem | undefined
  const rec = new Ctor()
  rec.lang = navigator.language || 'en-US'
  rec.interimResults = false
  rec.onresult = (e) => {
    const text = Array.from(e.results, (r) => r[0].transcript).join(' ').trim()
    if (text) onText(text)
  }
  rec.onerror = (e) => {
    if (e.error !== 'aborted') problem = PROBLEMS[e.error ?? ''] ?? 'failed'
  }
  rec.onspeechend = onWorking
  rec.onend = () => onEnd(problem)
  try {
    rec.start()
  } catch {
    onEnd('failed')
  }
  return () => {
    onWorking()
    rec.stop()
  }
}

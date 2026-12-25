import { HttpError, isMock, readJson, type Env } from '../http.ts'

/** Cloudflare's own speech-to-text AI. It runs inside Cloudflare, so it needs no extra key. */
const MODEL = '@cf/openai/whisper-large-v3-turbo'
/** About two minutes of speech from a phone, as base64. */
const MAX_AUDIO = 3_000_000
const AUDIO_TYPE = /^audio\/(webm|ogg|mp4|mpeg|aac|wav|x-wav|3gpp)(;.*)?$/

/**
 * Turns a voice recording into words. The recording is only passed to the speech AI and then dropped:
 * it is never saved, and Claude never hears it.
 */
export async function voice(request: Request, env: Env): Promise<Response> {
  const { audio, type, language } = await readJson<{ audio?: unknown; type?: unknown; language?: unknown }>(request, MAX_AUDIO + 2000)
  if (typeof audio !== 'string' || !audio || typeof type !== 'string' || !AUDIO_TYPE.test(type)) {
    throw new HttpError(400, 'audio must be { audio: base64, type: audio/... }')
  }
  if (audio.length > MAX_AUDIO) throw new HttpError(413, 'Recording too long', 'voice_long')
  if (isMock(env)) return Response.json({ text: mockWords(audio), mock: true })
  if (!env.AI) throw new HttpError(503, 'Voice is not set up', 'voice_off')

  const lang = typeof language === 'string' && /^[a-z]{2}$/.test(language) ? language : undefined
  let text = ''
  try {
    const out = (await env.AI.run(MODEL, { audio, task: 'transcribe', vad_filter: true, ...(lang && { language: lang }) })) as { text?: string }
    text = (out?.text ?? '').trim()
  } catch (e) {
    console.error('voice', e)
    throw new HttpError(502, 'The speech AI did not answer', 'voice_off')
  }
  return Response.json({ text })
}

/** In tests the "recording" is plain words: "say:two eggs" is heard as "two eggs", anything else as silence. */
function mockWords(audio: string): string {
  try {
    const said = atob(audio)
    return said.startsWith('say:') ? said.slice(4).trim() : ''
  } catch {
    return ''
  }
}

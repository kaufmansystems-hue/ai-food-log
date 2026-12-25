import { HttpError, type Env } from './http.ts'

export interface ImageInput {
  mediaType: string
  /** base64, no data: prefix */
  data: string
}

interface AskOptions {
  system: string
  text: string
  images?: ImageInput[]
  maxTokens?: number
  model?: string
  effort?: string
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

export function checkImage(img: unknown): ImageInput {
  const i = img as Partial<ImageInput> | undefined
  if (!i || typeof i.data !== 'string' || typeof i.mediaType !== 'string' || !ALLOWED_IMAGE_TYPES.includes(i.mediaType)) {
    throw new HttpError(400, 'image must be { mediaType: jpeg|png|webp|gif, data: base64 }')
  }
  return { mediaType: i.mediaType, data: i.data }
}

/** Which plain-words message fits a refused request. */
async function problemCode(res: Response): Promise<string | undefined> {
  if (res.status === 401 || res.status === 403) return 'ai_key'
  if (res.status === 429 || res.status >= 500) return 'ai_busy'
  return /credit/i.test(await res.text().catch(() => '')) ? 'ai_credit' : undefined
}

async function send(env: Env, { system, text, images = [], maxTokens = 1500, model, effort }: AskOptions, stream: boolean): Promise<Response> {
  if (!env.ANTHROPIC_API_KEY) throw new HttpError(503, 'ANTHROPIC_API_KEY is not configured (or set MOCK_AI=true)', 'ai_key')
  const content = [
    ...images.map((img) => ({
      type: 'image',
      source: { type: 'base64', media_type: img.mediaType, data: img.data },
    })),
    { type: 'text', text },
  ]
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: model || env.MODEL || 'claude-sonnet-5-5',
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content }],
      ...(stream && { stream: true }),
      ...(effort && { output_config: { effort } }),
    }),
  })
  if (!res.ok) throw new HttpError(502, `Anthropic API error ${res.status}`, await problemCode(res))
  return res
}

/** Calls the Anthropic Messages API and returns the concatenated text reply. */
export async function askClaude(env: Env, options: AskOptions): Promise<string> {
  const res = await send(env, options, false)
  const body = (await res.json()) as { content?: { type: string; text?: string }[] }
  return (body.content ?? []).map((c) => (c.type === 'text' ? (c.text ?? '') : '')).join('')
}

async function* textPieces(res: Response): AsyncGenerator<string> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
  let waiting = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    waiting += value
    const lines = waiting.split('\n')
    waiting = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const event = JSON.parse(line.slice(5)) as { type?: string; delta?: { type?: string; text?: string }; error?: { type?: string } }
      if (event.type === 'error') throw new HttpError(502, 'Anthropic API error during reply', 'ai_busy')
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) yield event.delta.text
    }
  }
}

/** The same call, giving back the reply piece by piece. A refused request throws before anything is given back. */
export async function streamClaude(env: Env, options: AskOptions): Promise<AsyncGenerator<string>> {
  return textPieces(await send(env, options, true))
}

/** The first whole JSON object or array in some text, found by matching brackets outside of quoted strings. */
function firstJson(text: string): string | undefined {
  const start = text.search(/[{[]/)
  if (start < 0) return undefined
  let depth = 0
  let quoted = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '\\') i++
      else if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === '{' || c === '[') depth++
    else if (c === '}' || c === ']') {
      if (--depth === 0) return text.slice(start, i + 1)
    }
  }
  return undefined
}

/** Small slips the AI sometimes makes in JSON: a fraction for a number ("amount": 1/2) and a comma before a closing bracket. */
const mended = (json: string): string =>
  json.replace(/:\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)(?=\s*[,}\]])/g, (_, a: string, b: string) => `: ${Number(b) ? Number(a) / Number(b) : 0}`).replace(/,(\s*[}\]])/g, '$1')

/**
 * Pulls the first JSON object/array out of a model reply. Tolerates code fences, words before or after it, and the
 * small slips in `mended`. An answer that was cut off part way can't be read, and says so.
 */
export function extractJson(text: string): unknown {
  const json = firstJson(text)
  if (!json) throw new HttpError(502, text.search(/[{[]/) < 0 ? 'Model returned no JSON' : 'Model returned malformed JSON', 'bad_reply')
  for (const attempt of [json, mended(json)]) {
    try {
      return JSON.parse(attempt)
    } catch {
      // try the mended version next
    }
  }
  throw new HttpError(502, 'Model returned malformed JSON', 'bad_reply')
}

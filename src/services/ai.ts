import { shared } from './db.ts'
import type { UploadImage } from './image.ts'

export class WorkerError extends Error {
  constructor(
    message: string,
    public status = 0,
    /** Which problem this is; see problems.ts for what it means in plain words. */
    public code?: string,
  ) {
    super(message)
  }
}

/** A photo can take the AI a while, but never leave anyone waiting forever. */
const TIMEOUT_MS = 60_000

/** The Worker's first address, if this device saved it. The Worker is reached through the website now, so it's no longer used. */
const FIRST_ADDRESS = /^https:\/\/ai-food-log-worker\.[a-z0-9-]+\.workers\.dev\/*$/i

async function config(): Promise<{ url: string; secret: string; token?: string }> {
  const s = await shared.device.get('main')
  const typed = s?.workerUrl && !FIRST_ADDRESS.test(s.workerUrl) ? s.workerUrl : ''
  return {
    url: (typed || import.meta.env.VITE_WORKER_URL || 'http://localhost:8787').replace(/\/+$/, ''),
    secret: s?.appSecret || import.meta.env.VITE_APP_SECRET || '',
    token: s?.token,
  }
}

/** Calls the Cloudflare Worker (POST when a body is given, otherwise GET). Throws a WorkerError unless it says OK. */
async function workerRequest(path: string, body?: unknown): Promise<Response> {
  const { url, secret, token } = await config()
  let res: Response
  try {
    res = await fetch(url + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Secret': secret, ...(token && { 'X-Device-Token': token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (e) {
    const code = navigator.onLine === false ? 'offline' : e instanceof DOMException && e.name === 'TimeoutError' ? 'timeout' : 'unreachable'
    throw new WorkerError('Cannot reach the worker (offline or wrong URL)', 0, code)
  }
  if (res.ok) return res
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
  if (res.status === 401) throw new WorkerError(data.error ?? 'Bad app password', 401, data.code ?? (secret ? 'bad_password' : 'no_password'))
  throw new WorkerError(data.error ?? `Worker error ${res.status}`, res.status, data.code)
}

export async function workerFetch<T>(path: string, body?: unknown): Promise<T> {
  return (await (await workerRequest(path, body)).json().catch(() => ({}))) as T
}

export interface ParsedItem {
  name: string
  grams: number
  calories: number
  protein: number
  carbs: number
  fat: number
  /** the amount and unit exactly as typed, when one was */
  amount?: number
  unit?: string
}

type StreamLine = { item: ParsedItem } | { done: true } | { error: string; code?: string }

/** Hands over each food the moment the AI has it, so the first one shows long before the last. */
export async function parseFoodStream(text: string, onItem: (item: ParsedItem) => void): Promise<void> {
  let res: Response
  try {
    res = await workerRequest('/ai/parse-food-stream', { text })
  } catch (e) {
    // A Worker from before this feature only knows the all-at-once way.
    if (!(e instanceof WorkerError) || e.status !== 404) throw e
    const { items } = await workerFetch<{ items: ParsedItem[] }>('/ai/parse-food', { text })
    items.forEach(onItem)
    return
  }
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
  let waiting = ''
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new WorkerError('The connection dropped', 0, 'unreachable')
    })
    if (done) throw new WorkerError('The reply stopped early', 502, 'bad_reply')
    waiting += value
    const lines = waiting.split('\n')
    waiting = lines.pop() ?? ''
    for (const raw of lines) {
      const line = JSON.parse(raw) as StreamLine
      if ('error' in line) throw new WorkerError(line.error, 502, line.code)
      if ('done' in line) return
      onItem(line.item)
    }
  }
}

export interface LabelData {
  name: string
  servingGrams: number
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  sugar?: number
  sodium?: number
  /** micrograms */
  vitaminD?: number
  calcium?: number
  iron?: number
  potassium?: number
}

export async function readLabel(image: UploadImage): Promise<LabelData> {
  return (await workerFetch<{ label: LabelData }>('/ai/read-label', { image })).label
}

export interface FrontData {
  name: string
  brand: string
}

export async function readFront(image: UploadImage): Promise<FrontData> {
  return (await workerFetch<{ front: FrontData }>('/ai/read-front', { image })).front
}

export async function estimateMeal(image: UploadImage): Promise<ParsedItem[]> {
  return (await workerFetch<{ items: ParsedItem[] }>('/ai/estimate-meal', { image })).items
}

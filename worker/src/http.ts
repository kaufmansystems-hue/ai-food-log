export interface Env {
  /** Comma-separated list of allowed browser origins. */
  APP_ORIGIN: string
  /** Shared secret the app sends in the X-App-Secret header. */
  APP_SECRET?: string
  ANTHROPIC_API_KEY?: string
  USDA_API_KEY?: string
  MODEL?: string
  /** A different model just for typed meals. Leave unset to use MODEL. */
  TYPED_MODEL?: string
  MOCK_AI?: string
  /** The family database. */
  DB?: D1Database
  /** Where nightly backups are kept, once the R2 bucket exists. Until then they go in the database. */
  BACKUPS?: R2Bucket
  /** Cloudflare's own AI, used to turn voice recordings into words. */
  AI?: Ai
  /** Only in tests: lets a test run the nightly backup with a pretend clock, and use a made-up Google key. */
  BACKUP_TEST?: string
  /** The app's Google sign-in client IDs, comma-separated: the website's first. Not a secret. */
  GOOGLE_CLIENT_ID?: string
  /** "open" lets new families be started. Anything else, or nothing, means they can't. */
  NEW_FAMILIES?: string
  /** When new families are open, who may start one: emails, comma-separated. Empty means anyone signed in. */
  FAMILY_CREATORS?: string
  /** Only in tests: a made-up Google key list, used instead of Google's real one. */
  GOOGLE_TEST_JWKS?: string
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Tells the app which plain-words message to show. */
    public code?: string,
  ) {
    super(message)
  }
}

export const isMock = (env: Env): boolean => env.MOCK_AI === 'true'

const allowedOrigins = (env: Env): string[] =>
  (env.APP_ORIGIN ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin')
  if (!origin || !allowedOrigins(env).includes(origin)) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Content-Type, X-App-Secret, X-Device-Token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

/** Reject disallowed browser origins. */
export function checkOrigin(request: Request, env: Env): void {
  const origin = request.headers.get('Origin')
  if (origin && !allowedOrigins(env).includes(origin)) throw new HttpError(403, 'Origin not allowed', 'origin')
}

const HOUR = 3_600_000
/** Wrong app passwords allowed per connection each hour, so nobody can keep guessing. */
export const PASSWORD_TRIES_PER_HOUR = 10

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
export const sha256 = async (text: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

/** Which connection is asking, without keeping its address. */
export const connectionKey = async (what: string, request: Request): Promise<string> => `${what}:${await sha256(request.headers.get('CF-Connecting-IP') ?? 'unknown')}`

/**
 * Counts wrong tries per connection for an hour. With `wrong` false it only checks, and throws `tooMany`
 * once the limit is reached. With `wrong` true it adds one.
 */
export async function countTry(db: D1Database, key: string, wrong: boolean, limit: number, tooMany: HttpError): Promise<void> {
  const now = Date.now()
  const row = await db.prepare('SELECT count, since FROM tries WHERE key = ?').bind(key).first<{ count: number; since: number }>()
  const fresh = !row || now - row.since > HOUR
  if (!wrong) {
    if (!fresh && row.count >= limit) throw tooMany
    return
  }
  await db.prepare('INSERT INTO tries (key, count, since) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET count = excluded.count, since = excluded.since').bind(key, fresh ? 1 : row.count + 1, fresh ? now : row.since).run()
}

/** Reject requests without the shared secret. Wrong passwords are counted, once the family database exists. */
export async function checkSecret(request: Request, env: Env): Promise<void> {
  if (!env.APP_SECRET) throw new HttpError(500, 'APP_SECRET is not configured on the worker', 'no_secret')
  const db = env.DB
  const key = db ? await connectionKey('password', request) : ''
  const tooMany = new HttpError(429, 'Too many wrong app passwords. Try again in an hour.', 'password_wait')
  if (db) await countTry(db, key, false, PASSWORD_TRIES_PER_HOUR, tooMany)
  const given = request.headers.get('X-App-Secret') ?? ''
  if (!safeEqual(given, env.APP_SECRET)) {
    if (db) await countTry(db, key, true, PASSWORD_TRIES_PER_HOUR, tooMany)
    throw new HttpError(401, 'Bad or missing X-App-Secret')
  }
}

export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const x = enc.encode(a)
  const y = enc.encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

export async function readJson<T>(request: Request, maxBytes = 6_000_000): Promise<T> {
  const text = await request.text()
  if (text.length > maxBytes) throw new HttpError(413, 'Request too large')
  try {
    return JSON.parse(text) as T
  } catch {
    throw new HttpError(400, 'Invalid JSON body')
  }
}

/*
 * "Send my idea" on the landing page. Anyone can send one; if they're signed in on that device, it notes who.
 * Only the main account (the owner of the family from before Google sign-in) can read them, in Settings.
 */
import { appOwnerOnly, callerFor, hasDatabase, sha256, type Caller } from './family.ts'
import { HttpError, readJson, type Env } from './http.ts'

const MAX_CHARS = 2000
const PER_HOUR = 10
const HOUR = 3_600_000

/** POST /ideas {text}: save an idea. Limited per connection, so nobody can flood it. */
export async function sendIdea(request: Request, env: Env): Promise<Response> {
  const db = hasDatabase(env)
  const { text } = await readJson<{ text?: unknown }>(request, 10_000)
  const clean = typeof text === 'string' ? text.trim().slice(0, MAX_CHARS) : ''
  if (!clean) throw new HttpError(400, 'Write your idea first', 'no_idea')
  const now = Date.now()
  const ip = await sha256(request.headers.get('CF-Connecting-IP') ?? 'unknown')
  const recent = (await db.prepare('SELECT COUNT(*) AS n FROM ideas WHERE ip_hash = ? AND created_at > ?').bind(ip, now - HOUR).first<{ n: number }>())?.n ?? 0
  if (recent >= PER_HOUR) throw new HttpError(429, 'Thanks! That is a lot of ideas for one hour. Try again later.', 'too_many_ideas')
  // Who sent it: the person signed in on this device, if any. A visitor's idea has no name.
  let caller: Caller | null = null
  try {
    caller = await callerFor(request, env)
  } catch {
    caller = null
  }
  const profileId = caller?.userId
  const name = caller?.name
  await db.prepare('INSERT INTO ideas (id, text, profile_id, profile_name, created_at, ip_hash) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), clean, profileId ?? null, name ?? null, now, ip).run()
  return Response.json({ ok: true })
}

/** GET /ideas: every idea, newest first. Only the main account. */
export async function listIdeas(_: Request, env: Env, caller: Caller | null): Promise<Response> {
  const db = hasDatabase(env)
  appOwnerOnly(caller)
  const { results } = await db.prepare('SELECT id, text, profile_name, created_at FROM ideas ORDER BY created_at DESC LIMIT 500').all<{ id: string; text: string; profile_name: string | null; created_at: number }>()
  return Response.json({ ideas: results.map((r) => ({ id: r.id, text: r.text, from: r.profile_name, at: r.created_at })) })
}

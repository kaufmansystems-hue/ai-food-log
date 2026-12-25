/*
 * Who is calling, and their family.
 * People sign in with Google once per device; the Worker checks Google's sign-in and gives the device its own login,
 * which stays signed in. Each person is in one family at a time. The family shares foods and recipes; everything else
 * is private to the person.
 * The old PIN profiles are only used once each: to claim them, so a person's old diary moves to their Google login.
 */
import { HttpError, readJson, safeEqual, type Env } from './http.ts'

const HOUR = 3_600_000
const CODE_TRIES_PER_HOUR = 5
/** Free tries at an old PIN before each next try has to wait. */
const FREE_PIN_TRIES = 5
const FIRST_WAIT_MS = 30_000
const LONGEST_WAIT_MS = HOUR
const PBKDF2_ROUNDS = 10_000
/** The family that existed before Google sign-in. Its shared foods keep their old place. */
export const LEGACY_FAMILY = 'legacy'
const LEGACY_SHARED = 'shared'

const WORDS = 'TULIP RIVER MAPLE CLOUD HONEY OLIVE PEACH STONE LEMON CEDAR AMBER BROOK CLOVER DAISY EMBER FERN GROVE HAZEL IRIS JUNIPER KIWI LAUREL MEADOW NUTMEG OTTER PEARL QUINCE ROBIN SAGE THYME UMBER VIOLET WILLOW YARROW ZINNIA ALDER BIRCH CANYON DUNE ELM FINCH GINGER HERON ISLAND JASMINE KELP LARK MANGO NECTAR ORCHID PLUM QUAIL REED SPRUCE TIDE VALLEY WREN APRICOT BASIL CORAL DOVE FIG'.split(' ')

/** The signed-in person making a request. */
export interface Caller {
  userId: string
  sessionId: string
  name: string
  email: string
  /** where this person's private data lives: their old profile's id once claimed, otherwise their own */
  scope: string
  familyId?: string
  /** where their family's shared foods and recipes live */
  sharedScope?: string
  isOwner: boolean
}

export const hasDatabase = (env: Env): D1Database => {
  if (!env.DB) throw new HttpError(503, 'Family sync is not set up on the worker', 'no_database')
  return env.DB
}

const hex = (bytes: ArrayBuffer | Uint8Array): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
const randomHex = (n: number): string => hex(crypto.getRandomValues(new Uint8Array(n)))
export const sha256 = async (text: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
export const cleanCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** A join code that's short and easy to type, such as MAPLE-4821. */
export function newJoinCode(): string {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2))
  return `${WORDS[a % WORDS.length]}-${String(b % 10000).padStart(4, '0')}`
}

/** A join code no other family has. */
async function uniqueCode(db: D1Database): Promise<string> {
  for (;;) {
    const code = newJoinCode()
    if (!(await db.prepare('SELECT 1 FROM families WHERE code = ?').bind(code).first())) return code
  }
}

function checkName(name: unknown, what: string): string {
  const clean = typeof name === 'string' ? name.trim().slice(0, 40) : ''
  if (!clean) throw new HttpError(400, `${what} is needed`, 'bad_name')
  return clean
}

// ---------- Google ----------

interface Jwk {
  kid: string
  kty: string
  n: string
  e: string
  alg?: string
}
let keys: { list: Jwk[]; until: number } | null = null

async function googleKeys(env: Env): Promise<Jwk[]> {
  // Only in tests: a made-up key, so tests can sign their own pretend Google sign-ins.
  if (env.BACKUP_TEST === 'true' && env.GOOGLE_TEST_JWKS) return (JSON.parse(env.GOOGLE_TEST_JWKS) as { keys: Jwk[] }).keys
  if (keys && keys.until > Date.now()) return keys.list
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs')
  if (!res.ok) throw new HttpError(502, "Couldn't reach Google to check the sign-in", 'google_unreachable')
  const age = Number(res.headers.get('Cache-Control')?.match(/max-age=(\d+)/)?.[1] ?? 3600)
  keys = { list: ((await res.json()) as { keys: Jwk[] }).keys, until: Date.now() + Math.min(age, 6 * 3600) * 1000 }
  return keys.list
}

const b64urlBytes = (s: string): Uint8Array => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0))
const b64urlJson = <T>(s: string): T => JSON.parse(new TextDecoder().decode(b64urlBytes(s))) as T

export interface GooglePerson {
  sub: string
  email: string
  name: string
}

/** The app's Google client IDs: the website's, and any others the Android app uses. */
const clientIds = (env: Env): string[] =>
  (env.GOOGLE_CLIENT_ID ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

/** Check a Google sign-in (an ID token): Google's own signature, made for this app, not expired, with a checked email. */
export async function verifyGoogle(idToken: unknown, env: Env, now = Date.now()): Promise<GooglePerson> {
  const bad = () => new HttpError(401, "Google sign-in couldn't be checked. Try again.", 'bad_google')
  if (!clientIds(env).length) throw new HttpError(503, 'Google sign-in is not set up on the worker yet', 'no_google')
  if (typeof idToken !== 'string' || idToken.length > 8000) throw bad()
  const parts = idToken.split('.')
  if (parts.length !== 3) throw bad()
  let header: { alg?: string; kid?: string }
  let claims: { iss?: string; aud?: string; exp?: number; iat?: number; sub?: string; email?: string; email_verified?: boolean | string; name?: string }
  try {
    header = b64urlJson(parts[0])
    claims = b64urlJson(parts[1])
  } catch {
    throw bad()
  }
  if (header.alg !== 'RS256') throw bad()
  const jwk = (await googleKeys(env)).find((k) => k.kid === header.kid)
  if (!jwk) {
    keys = null
    throw bad()
  }
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
  if (!ok) throw bad()
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com') throw bad()
  if (!claims.aud || !clientIds(env).includes(claims.aud)) throw bad()
  if (!claims.exp || claims.exp * 1000 < now - 60_000) throw new HttpError(401, 'That Google sign-in has expired. Try again.', 'bad_google')
  if (!claims.sub || !claims.email || !(claims.email_verified === true || claims.email_verified === 'true')) throw bad()
  return { sub: claims.sub, email: claims.email.toLowerCase(), name: (claims.name ?? claims.email.split('@')[0]).slice(0, 40) }
}

// ---------- Who is calling ----------

/**
 * Who is calling, from the device's own login. A device that still has an old PIN-era login is told to update,
 * so it keeps everything it has; it's never told it was removed.
 */
export async function callerFor(request: Request, env: Env): Promise<Caller | null> {
  const token = request.headers.get('X-Device-Token')
  if (!token) return null
  const db = hasDatabase(env)
  const hash = await sha256(token)
  const row = await db
    .prepare(
      `SELECT s.id AS sid, s.last_seen, u.id, u.name, u.email, u.scope, u.family_id, f.shared_scope, f.owner_id
       FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN families f ON f.id = u.family_id WHERE s.token_hash = ?`,
    )
    .bind(hash)
    .first<{ sid: string; last_seen: number; id: string; name: string; email: string; scope: string; family_id: string | null; shared_scope: string | null; owner_id: string | null }>()
  if (!row) {
    const old = await db.prepare('SELECT removed FROM devices WHERE token_hash = ?').bind(hash).first<{ removed: number }>()
    if (old && !old.removed) throw new HttpError(426, 'Update the app to keep syncing', 'update_needed')
    if (old) throw new HttpError(401, 'This device was removed from the family', 'removed')
    throw new HttpError(401, 'Sign in again', 'not_signed_in')
  }
  const now = Date.now()
  // Only a note of when this device was last here: if the database can't write it just now, the request still goes on.
  if (now - row.last_seen > 5 * 60_000)
    await db
      .prepare('UPDATE sessions SET last_seen = ? WHERE id = ?')
      .bind(now, row.sid)
      .run()
      .catch((e) => console.error('last_seen', e))
  return {
    userId: row.id,
    sessionId: row.sid,
    name: row.name,
    email: row.email,
    scope: row.scope,
    ...(row.family_id && { familyId: row.family_id, sharedScope: row.shared_scope ?? undefined }),
    isOwner: !!row.family_id && row.owner_id === row.id,
  }
}

/** Needs someone signed in. */
export function signedIn(caller: Caller | null): Caller {
  if (!caller) throw new HttpError(401, 'Sign in first', 'not_signed_in')
  return caller
}

/** Needs someone signed in, in a family. */
export function inFamily(caller: Caller | null): Caller & { familyId: string; sharedScope: string } {
  const c = signedIn(caller)
  if (!c.familyId || !c.sharedScope) throw new HttpError(403, 'Join or create a family first', 'no_family')
  return c as Caller & { familyId: string; sharedScope: string }
}

/** Needs the owner of the family from before Google sign-in: that's whoever runs the app. */
export function appOwnerOnly(caller: Caller | null): Caller {
  const c = signedIn(caller)
  if (c.familyId !== LEGACY_FAMILY || !c.isOwner) throw new HttpError(403, 'Only the main account can do that', 'not_main')
  return c
}

function ownerOnly(caller: Caller | null): Caller & { familyId: string } {
  const c = inFamily(caller)
  if (!c.isOwner) throw new HttpError(403, 'Only the family owner can do that', 'not_owner')
  return c
}

// ---------- What the app sees about me ----------

interface Member {
  /** where their data lives, as written on records ("updatedBy") */
  id: string
  name: string
  isOwner: boolean
  isMe: boolean
}

export async function plansFor(db: D1Database, linkId: string, from: string, to: string): Promise<Record<string, unknown>> {
  const { results } = await db.prepare('SELECT date, data FROM coach_plans WHERE link_id = ? AND date BETWEEN ? AND ? ORDER BY date').bind(linkId, from, to).all<{ date: string; data: string }>()
  return Object.fromEntries(results.map((r) => [r.date, JSON.parse(r.data) as unknown]))
}

export async function me(env: Env, userId: string): Promise<Response> {
  const db = hasDatabase(env)
  const u = await db.prepare('SELECT id, name, email, scope, family_id FROM users WHERE id = ?').bind(userId).first<{ id: string; name: string; email: string; scope: string; family_id: string | null }>()
  if (!u) throw new HttpError(401, 'Sign in again', 'not_signed_in')
  let family = null
  if (u.family_id) {
    const f = await db.prepare('SELECT id, name, owner_id, code FROM families WHERE id = ?').bind(u.family_id).first<{ id: string; name: string; owner_id: string | null; code: string | null }>()
    const { results } = await db.prepare('SELECT id, name, scope FROM users WHERE family_id = ? ORDER BY created_at').bind(u.family_id).all<{ id: string; name: string; scope: string }>()
    const isOwner = f?.owner_id === u.id
    const members: Member[] = results.map((m) => ({ id: m.scope, name: m.name, isOwner: m.id === f?.owner_id, isMe: m.id === u.id, ...(isOwner && { userId: m.id }) }))
    family = f && { id: f.id, name: f.name, isOwner, members, ...(isOwner && { code: f.code }) }
  }
  // My health coach and the macros they set, and how many people I coach (see coaching.ts).
  const link = await db.prepare(`SELECT u.name, l.id, l.since, l.targets, l.targets_at, COALESCE(s.weight, 'all') AS weight FROM coaching l JOIN users u ON u.id = l.coach_id LEFT JOIN coach_sharing s ON s.link_id = l.id WHERE l.client_id = ?`).bind(u.id).first<{ name: string; id: string; since: number; targets: string | null; targets_at: number | null; weight: string }>()
  // Days are counted in the person's own time zone, so a day either side covers everyone.
  const near = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
  const coach = link && { name: link.name, since: link.since, weight: link.weight, plans: await plansFor(db, link.id, near(-1), near(8)), ...(link.targets && { targets: JSON.parse(link.targets) as unknown, targetsAt: link.targets_at }) }
  const clients = (await db.prepare('SELECT COUNT(*) AS n FROM coaching WHERE coach_id = ?').bind(u.id).first<{ n: number }>())?.n ?? 0
  return Response.json({ user: { name: u.name, email: u.email }, scope: u.scope, family, oldProfiles: await unclaimedCount(db), coach, clients })
}

const unclaimedCount = async (db: D1Database): Promise<number> =>
  (await db.prepare('SELECT COUNT(*) AS n FROM profiles p WHERE NOT EXISTS (SELECT 1 FROM claims c WHERE c.profile_id = p.id)').first<{ n: number }>())?.n ?? 0

// ---------- Signing in and out ----------

/** POST /auth/google {idToken, deviceName}: check Google's sign-in, then give this device its own login. */
export async function signInWithGoogle(request: Request, env: Env): Promise<Response> {
  const db = hasDatabase(env)
  const body = await readJson<{ idToken?: unknown; deviceName?: unknown }>(request, 10_000)
  const person = await verifyGoogle(body.idToken, env)
  const deviceName = checkName(body.deviceName, 'A device name')
  const now = Date.now()
  let user = await db.prepare('SELECT id FROM users WHERE google_sub = ?').bind(person.sub).first<{ id: string }>()
  if (user) await db.prepare('UPDATE users SET email = ?, name = ? WHERE id = ?').bind(person.email, person.name, user.id).run()
  else {
    const id = crypto.randomUUID()
    await db.prepare('INSERT INTO users (id, google_sub, email, name, scope, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, person.sub, person.email, person.name, crypto.randomUUID(), now).run()
    user = { id }
  }
  const token = randomHex(32)
  await db.prepare('INSERT INTO sessions (id, token_hash, user_id, name, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), await sha256(token), user.id, deviceName, now, now).run()
  const info = (await (await me(env, user.id)).json()) as Record<string, unknown>
  return Response.json({ token, ...info })
}

/** GET /auth/config: what the app needs to show the Google button. Not a secret. */
export async function authConfig(_: Request, env: Env): Promise<Response> {
  return Response.json({ clientId: clientIds(env)[0] ?? null, newFamilies: env.NEW_FAMILIES === 'open' })
}

export async function getMe(_: Request, env: Env, caller: Caller | null): Promise<Response> {
  return me(env, signedIn(caller).userId)
}

/** POST /auth/signout: this device's login stops working. */
export async function signOut(_: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  await hasDatabase(env).prepare('DELETE FROM sessions WHERE id = ?').bind(c.sessionId).run()
  return Response.json({ ok: true })
}

// ---------- Families ----------

/** Records are numbered by one counter for the whole database. */
const ensureCounter = (db: D1Database): D1PreparedStatement => db.prepare("INSERT OR IGNORE INTO family (id, code_hash, created_at, seq) VALUES (1, '', ?, 0)").bind(Date.now())

/**
 * Who may start a new family. Nobody, unless NEW_FAMILIES in wrangler.toml says "open": then anyone signed in, or only the
 * emails in the FAMILY_CREATORS setting when there are any. People can always join with a join code or a coach's code.
 */
function mayCreate(env: Env, email: string): boolean {
  if (env.NEW_FAMILIES !== 'open') return false
  const list = (env.FAMILY_CREATORS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  return !list.length || list.includes('*') || list.includes(email.toLowerCase())
}

/** POST /family/create {name}: start a family, as its owner. */
export async function createFamily(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  if (c.familyId) throw new HttpError(409, "You're already in a family. Leave it first.", 'in_family')
  if (!mayCreate(env, c.email)) throw new HttpError(403, "This app isn't open for new families. Ask for a join code instead.", 'no_new_families')
  const { name } = await readJson<{ name?: unknown }>(request, 1000)
  const id = crypto.randomUUID()
  await db.batch([
    ensureCounter(db),
    db.prepare('INSERT INTO families (id, name, owner_id, code, shared_scope, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, checkName(name, 'A family name'), c.userId, await uniqueCode(db), `shared:${id}`, Date.now()),
    db.prepare('UPDATE users SET family_id = ? WHERE id = ?').bind(id, c.userId),
  ])
  return me(env, c.userId)
}

/** A "family" of one, for a coach's client who isn't in a family. It keeps their own foods, and has no join code. */
const OWN_SPACE = 'own-'
export async function startOwnSpace(db: D1Database, userId: string): Promise<void> {
  const id = `${OWN_SPACE}${crypto.randomUUID()}`
  await db.batch([
    ensureCounter(db),
    db.prepare('INSERT INTO families (id, name, owner_id, code, shared_scope, created_at) VALUES (?, ?, ?, NULL, ?, ?)').bind(id, 'Just me', userId, `shared:${id}`, Date.now()),
    db.prepare('UPDATE users SET family_id = ? WHERE id = ? AND family_id IS NULL').bind(id, userId),
  ])
}

/** Wrong codes count against the person and the connection, so nobody can keep guessing. */
export async function countTry(db: D1Database, keys: string[], wrong: boolean): Promise<void> {
  const now = Date.now()
  for (const key of keys) {
    const row = await db.prepare('SELECT count, since FROM tries WHERE key = ?').bind(key).first<{ count: number; since: number }>()
    const fresh = !row || now - row.since > HOUR
    if (!wrong) {
      if (!fresh && row.count >= CODE_TRIES_PER_HOUR) throw new HttpError(429, 'Too many wrong codes. Try again in an hour.', 'too_many_tries')
      continue
    }
    await db.prepare('INSERT INTO tries (key, count, since) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET count = excluded.count, since = excluded.since').bind(key, fresh ? 1 : row.count + 1, fresh ? now : row.since).run()
  }
}

export const tryKeys = async (request: Request, c: Caller, what: string): Promise<string[]> => [`${what}:user:${c.userId}`, `${what}:ip:${await sha256(request.headers.get('CF-Connecting-IP') ?? 'unknown')}`]

/** POST /family/join {code}: join a family with its owner's join code. */
export async function joinFamily(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  if (c.familyId) throw new HttpError(409, "You're already in a family. Leave it first.", 'in_family')
  const { code } = await readJson<{ code?: unknown }>(request, 1000)
  const keys = await tryKeys(request, c, 'join')
  await countTry(db, keys, false)
  const given = cleanCode(typeof code === 'string' ? code : '')
  const fam = given.length >= 6 ? await db.prepare("SELECT id FROM families WHERE code IS NOT NULL AND REPLACE(UPPER(code), '-', '') = ?").bind(given).first<{ id: string }>() : null
  if (!fam) {
    await countTry(db, keys, true)
    throw new HttpError(403, "That join code isn't right", 'bad_code')
  }
  await db.prepare('UPDATE users SET family_id = ? WHERE id = ?').bind(fam.id, c.userId).run()
  return me(env, c.userId)
}

/** POST /family/code: the owner makes a new join code. The old one stops working. Nobody is removed. */
export async function newCode(_: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = ownerOnly(caller)
  const db = hasDatabase(env)
  // A coach's client on their own doesn't get to open the app to others where new families are limited.
  if (c.familyId.startsWith(OWN_SPACE) && !mayCreate(env, c.email)) throw new HttpError(403, "This app isn't open for new families.", 'no_new_families')
  const code = await uniqueCode(db)
  await db.prepare('UPDATE families SET code = ? WHERE id = ?').bind(code, c.familyId).run()
  return Response.json({ code })
}

/** POST /family/remove {userId}: the owner takes someone out of the family. Their own data stays theirs. */
export async function removeMember(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = ownerOnly(caller)
  const { userId } = await readJson<{ userId?: unknown }>(request, 500)
  if (userId === c.userId) throw new HttpError(400, "You can't remove yourself. Leave the family instead.", 'self')
  const { meta } = await hasDatabase(env).prepare('UPDATE users SET family_id = NULL WHERE id = ? AND family_id = ?').bind(String(userId), c.familyId).run()
  if (!meta.changes) throw new HttpError(404, "That person isn't in your family", 'not_member')
  return me(env, c.userId)
}

/** POST /family/leave: leave the family. The owner can only leave once everyone else has gone. */
export async function leaveFamily(_: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = inFamily(caller)
  const db = hasDatabase(env)
  if (c.isOwner) {
    const others = (await db.prepare('SELECT COUNT(*) AS n FROM users WHERE family_id = ? AND id != ?').bind(c.familyId, c.userId).first<{ n: number }>())?.n ?? 0
    if (others) throw new HttpError(409, 'Remove the others first, or ask one of them to leave.', 'owner_with_members')
    // Kept, so its shared foods and backups stay safe, but nobody can join it any more.
    await db.prepare('UPDATE families SET owner_id = NULL, code = NULL WHERE id = ?').bind(c.familyId).run()
  }
  await db.prepare('UPDATE users SET family_id = NULL WHERE id = ?').bind(c.userId).run()
  return me(env, c.userId)
}

// ---------- Claiming an old PIN profile ----------

async function pinHash(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: PBKDF2_ROUNDS }, key, 256))
}

/**
 * Proof this person belonged to the old family: this device's old PIN-era login, or the old family code.
 * Without one, nobody can even see the old profile names.
 */
async function oldFamilyProof(request: Request, db: D1Database, c: Caller, body: { oldToken?: unknown; code?: unknown }): Promise<void> {
  if (typeof body.oldToken === 'string' && body.oldToken) {
    const d = await db.prepare('SELECT removed FROM devices WHERE token_hash = ?').bind(await sha256(body.oldToken)).first<{ removed: number }>()
    if (d && !d.removed) return
  }
  const keys = await tryKeys(request, c, 'oldcode')
  await countTry(db, keys, false)
  const fam = await db.prepare('SELECT code_hash FROM family WHERE id = 1').first<{ code_hash: string }>()
  const given = await sha256(cleanCode(typeof body.code === 'string' ? body.code : ''))
  if (!fam?.code_hash || !safeEqual(given, fam.code_hash)) {
    if (typeof body.code === 'string' && body.code) await countTry(db, keys, true)
    throw new HttpError(403, "That family code isn't right", 'bad_code')
  }
}

/** POST /old/profiles {oldToken | code}: the old profiles nobody has claimed yet. */
export async function oldProfiles(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  await oldFamilyProof(request, db, c, await readJson(request, 2000))
  const { results } = await db
    .prepare('SELECT id, name, is_main FROM profiles p WHERE NOT EXISTS (SELECT 1 FROM claims c WHERE c.profile_id = p.id) ORDER BY created_at')
    .all<{ id: string; name: string; is_main: number }>()
  return Response.json({ profiles: results.map((p) => ({ id: p.id, name: p.name, isMain: !!p.is_main })) })
}

/**
 * POST /old/claim {profileId, pin, oldToken | code}: with the old PIN, once, the old profile becomes this Google login's.
 * Nothing is copied or moved on the Worker: the person's data stays where it is, and from now on it is theirs.
 * They join the old family; whoever claims the old main profile becomes its owner.
 */
export async function claimProfile(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const body = await readJson<{ profileId?: unknown; pin?: unknown; oldToken?: unknown; code?: unknown }>(request, 2000)
  await oldFamilyProof(request, db, c, body)
  if (c.familyId && c.familyId !== LEGACY_FAMILY) throw new HttpError(409, "You're already in another family. Leave it first.", 'in_family')
  if (await db.prepare('SELECT 1 FROM claims WHERE user_id = ?').bind(c.userId).first()) throw new HttpError(409, "You've already claimed an old profile", 'already_claimed')
  // A person who has already started a new diary can't take over an old one: nothing must be mixed or lost.
  if (await db.prepare('SELECT 1 FROM records WHERE scope = ? LIMIT 1').bind(c.scope).first()) throw new HttpError(409, 'You already have your own data here, so an old profile can’t be added to it.', 'has_data')
  const row = await db.prepare('SELECT id, name, is_main, pin_hash, pin_salt, wrong_tries, wait_until FROM profiles WHERE id = ?').bind(String(body.profileId)).first<{ id: string; name: string; is_main: number; pin_hash: string; pin_salt: string; wrong_tries: number; wait_until: number }>()
  if (!row || (await db.prepare('SELECT 1 FROM claims WHERE profile_id = ?').bind(row.id).first())) throw new HttpError(404, 'That profile has already been claimed', 'no_profile')
  const now = Date.now()
  if (row.wait_until > now) throw new HttpError(429, `Too many wrong PINs. Try again in ${Math.ceil((row.wait_until - now) / 1000)} seconds.`, 'pin_wait')
  const right = typeof body.pin === 'string' && !!row.pin_hash && safeEqual(await pinHash(body.pin, row.pin_salt), row.pin_hash)
  if (!right) {
    const tries = row.wrong_tries + 1
    const wait = tries < FREE_PIN_TRIES ? 0 : Math.min(FIRST_WAIT_MS * 2 ** (tries - FREE_PIN_TRIES), LONGEST_WAIT_MS)
    await db.prepare('UPDATE profiles SET wrong_tries = ?, wait_until = ? WHERE id = ?').bind(tries, wait ? now + wait : 0, row.id).run()
    throw new HttpError(403, "That PIN isn't right", 'bad_pin')
  }
  const fam = await db.prepare('SELECT owner_id FROM families WHERE id = ?').bind(LEGACY_FAMILY).first<{ owner_id: string | null }>()
  await db.batch([
    ensureCounter(db),
    fam
      ? db.prepare('UPDATE families SET owner_id = COALESCE(owner_id, ?) WHERE id = ?').bind(row.is_main ? c.userId : null, LEGACY_FAMILY)
      : db.prepare('INSERT INTO families (id, name, owner_id, code, shared_scope, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(LEGACY_FAMILY, 'Family', row.is_main ? c.userId : null, await uniqueCode(db), LEGACY_SHARED, now),
    db.prepare('INSERT INTO claims (profile_id, user_id, claimed_at) VALUES (?, ?, ?)').bind(row.id, c.userId, now),
    // The person's data stays where it is; their login now points at it. The old PIN is never used again.
    db.prepare('UPDATE users SET scope = ?, family_id = ? WHERE id = ?').bind(row.id, LEGACY_FAMILY, c.userId),
    db.prepare("UPDATE profiles SET pin_hash = '', wrong_tries = 0, wait_until = 0 WHERE id = ?").bind(row.id),
  ])
  return me(env, c.userId)
}

/** Every place private data lives that the nightly backup covers: each person, and old profiles not claimed yet. */
export async function personalScopes(db: D1Database): Promise<string[]> {
  const { results: users } = await db.prepare('SELECT scope FROM users').all<{ scope: string }>()
  const { results: old } = await db.prepare('SELECT id FROM profiles p WHERE NOT EXISTS (SELECT 1 FROM claims c WHERE c.profile_id = p.id)').all<{ id: string }>()
  return [...new Set([...users.map((u) => u.scope), ...old.map((p) => p.id)])]
}

/** Every family's shared foods, for the nightly backup. The old family's are always there. */
export async function sharedScopes(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare('SELECT shared_scope FROM families WHERE owner_id IS NOT NULL OR id = ?').bind(LEGACY_FAMILY).all<{ shared_scope: string }>()
  return [...new Set([LEGACY_SHARED, ...results.map((r) => r.shared_scope)])]
}

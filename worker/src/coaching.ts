/*
 * Health coaches. A client types their coach's one-time code and agrees, and only then can that coach see the client's
 * diary, daily totals and typed weights, set their macros, and plan meals for them to log themselves. The coach never gets anything else (settings, chat,
 * fasting, saved meals), can't change the diary, and loses all of it the moment either of them ends it.
 * Every request looks the agreement up again: nothing about a client is ever given out on the app's word.
 */
import { bodyProfile, bodyStats, type BodySettings, type BodyStats } from '../../src/services/bodyStats.ts'
import { cleanCode, countTry, hasDatabase, inFamily, me, newJoinCode, plansFor, signedIn, startOwnSpace, tryKeys, type Caller } from './family.ts'
import { HttpError, readJson, type Env } from './http.ts'

const DAY_MS = 86_400_000
const INVITE_MS = 7 * DAY_MS
const MAX_OPEN_INVITES = 50
const LOWEST_CALORIES = 800

interface Targets {
  calories: number
  protein: number
  carbs: number
  fat: number
}

interface Link {
  id: string
  client_id: string
  coach_id: string
  since: number
  targets: string | null
  targets_at: number | null
}

type LinkedClient = Link & { name: string; scope: string }

const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))
const shift = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
const checkDate = (d: unknown): string => {
  if (!isDate(d)) throw new HttpError(400, 'Bad date', 'bad_date')
  return d
}

// ---------- Connecting ----------

/** POST /coaching/invite: a one-time code for one client. */
export async function inviteClient(_: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = inFamily(caller)
  const db = hasDatabase(env)
  const now = Date.now()
  const open = await db.prepare('SELECT COUNT(*) AS n FROM coach_invites WHERE coach_id = ? AND used_at IS NULL AND expires_at > ?').bind(c.userId, now).first<{ n: number }>()
  if ((open?.n ?? 0) >= MAX_OPEN_INVITES) throw new HttpError(429, 'You have a lot of unused codes. Use one of those, or wait a week.', 'too_many_invites')
  for (;;) {
    const code = `COACH-${newJoinCode()}`
    const { meta } = await db.prepare('INSERT OR IGNORE INTO coach_invites (code, coach_id, expires_at) VALUES (?, ?, ?)').bind(cleanCode(code), c.userId, now + INVITE_MS).run()
    if (meta.changes) return Response.json({ code, expiresAt: now + INVITE_MS })
  }
}

/** The invite for a typed code. Wrong ones count, so nobody can keep guessing. */
async function findInvite(request: Request, db: D1Database, c: Caller, given: unknown): Promise<{ code: string; coach_id: string; name: string }> {
  const keys = await tryKeys(request, c, 'coach')
  await countTry(db, keys, false)
  const typed = cleanCode(typeof given === 'string' ? given.slice(0, 60) : '')
  const code = typed.startsWith('COACH') ? typed : `COACH${typed}`
  const invite = await db
    .prepare('SELECT i.code, i.coach_id, u.name FROM coach_invites i JOIN users u ON u.id = i.coach_id WHERE i.code = ? AND i.used_at IS NULL AND i.expires_at > ?')
    .bind(code, Date.now())
    .first<{ code: string; coach_id: string; name: string }>()
  if (!invite) {
    await countTry(db, keys, true)
    throw new HttpError(403, "That coach's code isn't right, or it was already used", 'bad_coach_code')
  }
  if (invite.coach_id === c.userId) throw new HttpError(400, "That's your own code", 'own_code')
  if (await db.prepare('SELECT 1 FROM coaching WHERE client_id = ?').bind(c.userId).first()) throw new HttpError(409, 'You already have a coach', 'has_coach')
  return invite
}

/** POST /coaching/look {code}: whose code it is, to show before agreeing. Changes nothing. */
export async function lookAtInvite(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const { code } = await readJson<{ code?: unknown }>(request, 1000)
  const { name } = await findInvite(request, hasDatabase(env), c, code)
  return Response.json({ name })
}

/** What a client lets their coach see of their weight. */
type WeightShare = 'body' | 'all' | 'change' | 'none'
const checkShare = (v: unknown): WeightShare => {
  if (v !== 'body' && v !== 'all' && v !== 'change' && v !== 'none') throw new HttpError(400, 'Choose what your coach sees of your weight', 'bad_share')
  return v
}

/** POST /coaching/accept {code, weight}: the client agrees, and says what the coach sees of their weight. Someone in no family gets a space of their own for their foods. */
export async function acceptCoach(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const { code, weight } = await readJson<{ code?: unknown; weight?: unknown }>(request, 1000)
  // Screens from before the choice said the coach would see the weights.
  const share = weight === undefined ? 'all' : checkShare(weight)
  const invite = await findInvite(request, db, c, code)
  const now = Date.now()
  // Only one person can use it, even if two try at the same moment.
  const id = crypto.randomUUID()
  // All of it happens or none does, so a fault never uses up a code without connecting anyone.
  const [added] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO coaching (id, client_id, coach_id, since) SELECT ?, ?, coach_id, ? FROM coach_invites WHERE code = ? AND used_at IS NULL').bind(id, c.userId, now, invite.code),
    db.prepare('INSERT INTO coach_sharing (link_id, weight) SELECT id, ? FROM coaching WHERE id = ?').bind(share, id),
    db.prepare('UPDATE coach_invites SET used_at = ? WHERE code = ? AND used_at IS NULL AND EXISTS (SELECT 1 FROM coaching WHERE client_id = ? AND coach_id = ? AND since = ?)').bind(now, invite.code, c.userId, invite.coach_id, now),
  ])
  if (!added.meta.changes) {
    if (await db.prepare('SELECT 1 FROM coaching WHERE client_id = ?').bind(c.userId).first()) throw new HttpError(409, 'You already have a coach', 'has_coach')
    throw new HttpError(403, 'That code was already used', 'bad_coach_code')
  }
  if (!c.familyId) await startOwnSpace(db, c.userId)
  return me(env, c.userId)
}

/** POST /coaching/share {weight}: the client changes what their coach sees of their weight. */
export async function setSharing(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const share = checkShare((await readJson<{ weight?: unknown }>(request, 500)).weight)
  await db
    .prepare('INSERT INTO coach_sharing (link_id, weight) SELECT id, ? FROM coaching WHERE client_id = ? ON CONFLICT (link_id) DO UPDATE SET weight = excluded.weight')
    .bind(share, c.userId)
    .run()
  return me(env, c.userId)
}

// ---------- Ending it ----------

/**
 * End it. The client keeps the macros their coach set, as their own, unless the app's weekly coach is on (it has its own).
 * Only the link goes; the diary and everything else is untouched.
 */
async function end(db: D1Database, link: Link, scope: string): Promise<void> {
  const now = Date.now()
  const steps: D1PreparedStatement[] = []
  if (link.targets) {
    const t = JSON.parse(link.targets) as Targets
    const ownOff = "COALESCE(json_extract(r.data, '$.coach.on'), 0) = 0"
    steps.push(
      db
        .prepare(`INSERT INTO history (scope, kind, id, data, updated_at, updated_by, saved_at)
          SELECT r.scope, r.kind, r.id, r.data, r.updated_at, r.updated_by, ?2 FROM records r WHERE r.scope = ?1 AND r.kind = 'settings' AND r.id = 'main' AND r.deleted = 0 AND ${ownOff}`)
        .bind(scope, now),
      db
        .prepare(`INSERT INTO records AS r (scope, kind, id, data, updated_at, updated_by, deleted, seq)
          VALUES (?1, 'settings', 'main', ?2, ?3, ?1, 0, (SELECT seq FROM family WHERE id = 1) + 1)
          ON CONFLICT (scope, kind, id) DO UPDATE SET
            data = json_set(r.data, '$.calories', ?4, '$.protein', ?5, '$.carbs', ?6, '$.fat', ?7, '$.updatedAt', ?3, '$.updatedBy', ?1),
            updated_at = excluded.updated_at, updated_by = excluded.updated_by, seq = excluded.seq
          WHERE r.deleted = 0 AND ${ownOff}`)
        .bind(scope, JSON.stringify({ id: 'main', ...t, updatedAt: now, updatedBy: scope }), now, t.calories, t.protein, t.carbs, t.fat),
      db.prepare('UPDATE family SET seq = seq + 1 WHERE id = 1'),
    )
  }
  steps.push(db.prepare('DELETE FROM coach_plans WHERE link_id = ?').bind(link.id), db.prepare('DELETE FROM coach_sharing WHERE link_id = ?').bind(link.id), db.prepare('DELETE FROM coaching WHERE id = ?').bind(link.id))
  await db.batch(steps)
}

/** POST /coaching/stop: the client stops sharing. */
export async function stopCoach(_: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const link = await db.prepare('SELECT * FROM coaching WHERE client_id = ?').bind(c.userId).first<Link>()
  if (link) await end(db, link, c.scope)
  return me(env, c.userId)
}

/** POST /coaching/remove {id}: the coach stops coaching someone. */
export async function removeClient(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const client = await clientOf(db, c, (await readJson<{ id?: unknown }>(request, 500)).id)
  await end(db, client, client.scope)
  return me(env, c.userId)
}

// ---------- What a coach sees ----------

/** The check that keeps clients private: this client agreed, to this coach, and still does. */
async function clientOf(db: D1Database, c: Caller, id: unknown): Promise<LinkedClient> {
  const row = await db
    .prepare('SELECT l.*, u.name, u.scope FROM coaching l JOIN users u ON u.id = l.client_id WHERE l.id = ? AND l.coach_id = ?')
    .bind(typeof id === 'string' ? id : '', c.userId)
    .first<LinkedClient>()
  if (!row) throw new HttpError(403, "That person isn't sharing with you", 'not_client')
  return row
}

const num = (f: string): string => `COALESCE(json_extract(data, '$.${f}'), 0)`
const SUMS = ['calories', 'protein', 'carbs', 'fat'].map((k) => `ROUND(SUM(${num(k)}), 1) AS ${k}`).join(', ')
const LIVE = "scope = ? AND kind = 'entries' AND deleted = 0"

/** The client's macros now: what their coach set, or else their own. Null when they never set any. */
async function targetsFor(db: D1Database, client: LinkedClient): Promise<Targets | null> {
  if (client.targets) return JSON.parse(client.targets) as Targets
  const row = await db
    .prepare("SELECT json_extract(data, '$.calories') AS calories, json_extract(data, '$.protein') AS protein, json_extract(data, '$.carbs') AS carbs, json_extract(data, '$.fat') AS fat FROM records WHERE scope = ? AND kind = 'settings' AND id = 'main' AND deleted = 0")
    .bind(client.scope)
    .first<Targets>()
  return row && typeof row.calories === 'number' ? row : null
}

/** POST /coaching/clients {today}: everyone who shares with me, and how today is going. */
export async function listClients(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const today = checkDate((await readJson<{ today?: unknown }>(request, 500)).today)
  const { results } = await db
    .prepare('SELECT l.*, u.name, u.scope FROM coaching l JOIN users u ON u.id = l.client_id WHERE l.coach_id = ? ORDER BY u.name COLLATE NOCASE, l.since')
    .bind(c.userId)
    .all<LinkedClient>()
  const clients = await Promise.all(
    results.map(async (client) => {
      const [targets, day, last] = await Promise.all([
        targetsFor(db, client),
        db.prepare(`SELECT ${SUMS}, COUNT(*) AS count, MAX(json_extract(data, '$.createdAt')) AS lastAt FROM records WHERE ${LIVE} AND json_extract(data, '$.date') = ?`).bind(client.scope, today).first<Targets & { count: number; lastAt: number | null }>(),
        db.prepare(`SELECT MAX(json_extract(data, '$.date')) AS date FROM records WHERE ${LIVE} AND json_extract(data, '$.date') <= ?`).bind(client.scope, today).first<{ date: string | null }>(),
      ])
      return {
        id: client.id,
        name: client.name,
        since: client.since,
        targets,
        eaten: { calories: day?.calories ?? 0, protein: day?.protein ?? 0, carbs: day?.carbs ?? 0, fat: day?.fat ?? 0 },
        lastAt: day?.lastAt ?? null,
        lastDate: last?.date ?? null,
      }
    }),
  )
  return Response.json({ clients })
}

interface Weighed {
  at: number
  date: string
  kg: number
  stats?: BodyStats
}

/**
 * The weights a client lets their coach see. Body stats only for 'body', and only the results: never the client's height, age or sex.
 * For 'change', only how far each is from where they started, never a weight.
 */
async function weightsFor(db: D1Database, client: LinkedClient, from: string): Promise<{ weightShare: WeightShare; weights: Weighed[] }> {
  const row = await db.prepare('SELECT weight FROM coach_sharing WHERE link_id = ?').bind(client.id).first<{ weight: WeightShare }>()
  const weightShare = row ? row.weight : 'all'
  if (weightShare === 'none') return { weightShare, weights: [] }
  const { results: rows } = await db
    .prepare("SELECT json_extract(data, '$.at') AS at, json_extract(data, '$.date') AS date, json_extract(data, '$.kg') AS kg, json_extract(data, '$.ohms') AS ohms FROM records WHERE scope = ? AND kind = 'weights' AND deleted = 0 ORDER BY 1")
    .bind(client.scope)
    .all<Weighed & { ohms: number | null }>()
  const results = rows.map(({ at, date, kg }): Weighed => ({ at, date, kg }))
  if (weightShare === 'all') return { weightShare, weights: results.filter((w) => w.date >= from) }
  if (weightShare === 'body') {
    const saved = await db.prepare("SELECT data FROM records WHERE scope = ? AND kind = 'settings' AND id = 'main' AND deleted = 0").bind(client.scope).first<{ data: string }>()
    const profile = bodyProfile(JSON.parse(saved?.data ?? '{}') as BodySettings)
    const all = rows.map(({ at, date, kg, ohms }): Weighed => {
      const stats = profile && bodyStats(kg, ohms ?? undefined, profile)
      return { at, date, kg, ...(stats && { stats }) }
    })
    return { weightShare, weights: all.filter((w) => w.date >= from) }
  }
  // Where they started: the last weight before coaching began, or else the first one after.
  const before = results.filter((w) => w.at <= client.since).at(-1)
  const start = before ?? results[0]
  return { weightShare, weights: results.filter((w) => w.at >= (start?.at ?? 0)).map((w) => ({ ...w, kg: Math.round((w.kg - start.kg) * 100) / 100 })) }
}

/** POST /coaching/client {id, date, today}: one client's day, their last 30 days, and what they share of the weights they typed in. */
export async function seeClient(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const body = await readJson<{ id?: unknown; date?: unknown; today?: unknown }>(request, 500)
  const today = checkDate(body.today)
  const date = checkDate(body.date)
  const client = await clientOf(db, c, body.id)
  const [targets, entries, days, weights] = await Promise.all([
    targetsFor(db, client),
    db.prepare(`SELECT id, data FROM records WHERE ${LIVE} AND json_extract(data, '$.date') = ? LIMIT 500`).bind(client.scope, date).all<{ id: string; data: string }>(),
    db
      .prepare(`SELECT json_extract(data, '$.date') AS date, ${SUMS} FROM records WHERE ${LIVE} AND json_extract(data, '$.date') BETWEEN ? AND ? GROUP BY 1 ORDER BY 1`)
      .bind(client.scope, shift(today, -29), today)
      .all<Targets & { date: string }>(),
    weightsFor(db, client, shift(today, -90)),
  ])
  return Response.json({
    id: client.id,
    name: client.name,
    since: client.since,
    targets,
    setByCoach: !!client.targets,
    // Only what a diary line shows.
    entries: entries.results.map(({ id, data }) => {
      const e = JSON.parse(data) as Record<string, unknown>
      return { id, name: e.name, grams: e.grams, meal: e.meal, time: e.time, createdAt: e.createdAt, calories: e.calories, protein: e.protein, carbs: e.carbs, fat: e.fat, planned: String(e.fromPlan ?? '').startsWith(`${date} `) }
    }),
    days: days.results,
    ...weights,
  })
}

/** POST /coaching/targets {id, calories, protein, carbs, fat}: the coach sets a client's macros. */
export async function setTargets(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const body = await readJson<Record<string, unknown>>(request, 1000)
  const client = await clientOf(db, c, body.id)
  const whole = (key: keyof Targets, low: number, high: number): number => {
    const v = body[key]
    if (typeof v !== 'number' || !Number.isFinite(v) || v < low || v > high) throw new HttpError(400, `${key[0].toUpperCase()}${key.slice(1)} must be between ${low.toLocaleString('en-US')} and ${high.toLocaleString('en-US')}.`, 'bad_targets')
    return Math.round(v)
  }
  const t: Targets = { calories: whole('calories', LOWEST_CALORIES, 10_000), protein: whole('protein', 0, 1000), carbs: whole('carbs', 0, 2000), fat: whole('fat', 0, 1000) }
  await db.prepare('UPDATE coaching SET targets = ?, targets_at = ? WHERE id = ? AND coach_id = ?').bind(JSON.stringify(t), Date.now(), client.id, c.userId).run()
  return Response.json({ targets: t })
}

// ---------- Meal plans ----------

const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const
const MAX_ITEMS = 30
const MAX_DAYS = 14

interface PlanItem extends Targets {
  name: string
  grams: number
}
type DayPlan = Partial<Record<(typeof MEALS)[number], PlanItem[]>>

/** Only the fields a planned food has, each one checked. The coach's own food ids mean nothing to the client. */
function checkPlan(given: unknown): DayPlan {
  const bad = new HttpError(400, "That plan didn't make sense", 'bad_plan')
  if (!given || typeof given !== 'object') throw bad
  const amount = (v: unknown, high: number): number => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > high) throw bad
    return v
  }
  const plan: DayPlan = {}
  for (const meal of MEALS) {
    const items = (given as Record<string, unknown>)[meal]
    if (items === undefined) continue
    if (!Array.isArray(items) || items.length > MAX_ITEMS) throw bad
    if (!items.length) continue
    plan[meal] = items.map((i: Record<string, unknown> | null) => {
      const name = typeof i?.name === 'string' ? i.name.trim().slice(0, 200) : ''
      if (!i || !name) throw bad
      return { name, grams: amount(i.grams, 20_000), calories: amount(i.calories, 20_000), protein: amount(i.protein, 5000), carbs: amount(i.carbs, 5000), fat: amount(i.fat, 5000) }
    })
  }
  return plan
}

/** POST /coaching/plan {id, from, to}: what the coach planned for a client, by day. */
export async function seePlan(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const body = await readJson<{ id?: unknown; from?: unknown; to?: unknown }>(request, 500)
  const client = await clientOf(db, c, body.id)
  return Response.json({ plans: await plansFor(db, client.id, checkDate(body.from), checkDate(body.to)) })
}

/** POST /coaching/plan/save {id, dates, meals}: plan these days. An empty plan clears them. */
export async function savePlan(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = signedIn(caller)
  const db = hasDatabase(env)
  const body = await readJson<{ id?: unknown; dates?: unknown; meals?: unknown }>(request, 100_000)
  const client = await clientOf(db, c, body.id)
  if (!Array.isArray(body.dates) || !body.dates.length || body.dates.length > MAX_DAYS) throw new HttpError(400, 'Bad date', 'bad_date')
  const dates = [...new Set(body.dates.map(checkDate))]
  const plan = checkPlan(body.meals)
  const now = Date.now()
  await db.batch(
    dates.map((date) =>
      Object.keys(plan).length
        ? db.prepare('INSERT INTO coach_plans (link_id, date, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (link_id, date) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').bind(client.id, date, JSON.stringify(plan), now)
        : db.prepare('DELETE FROM coach_plans WHERE link_id = ? AND date = ?').bind(client.id, date),
    ),
  )
  return Response.json({ ok: true })
}

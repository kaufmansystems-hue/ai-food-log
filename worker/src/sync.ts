import { hasDatabase, inFamily, type Caller } from './family.ts'
import { HttpError, readJson, type Env } from './http.ts'

/** Older screens could wipe fields they don't know about, so they are asked to update first. Screens 3 sign in with Google. */
const OLDEST_SCREENS = 3
const MAX_CHANGES = 100
const MAX_RECORD = 100_000
const PULL_LIMIT = 500
const HISTORY_MS = 90 * 86_400_000
/** A device deleting this much of the food library at once has gone wrong. */
const MASS_DELETE = 50

const SHARED_KINDS = ['foods', 'recipes']
const PRIVATE_KINDS = ['entries', 'meals', 'habits', 'settings', 'fasting', 'weights', 'coach', 'pills']

interface Change {
  scope: string
  table: string
  id: string
  value: unknown
  updatedAt: number
  updatedBy?: string
}

function checkScreens(version: unknown): void {
  if (typeof version !== 'number' || version < OLDEST_SCREENS) throw new HttpError(426, 'Update the app to keep syncing', 'update_needed')
}

/**
 * The check that keeps private data private: only the signed-in person's own, and their own family's shared foods.
 * The app always calls its family's foods "shared"; here that means this person's family.
 */
function realScope(c: Caller & { sharedScope: string }, scope: string): string {
  if (scope === 'shared') return c.sharedScope
  if (scope !== c.scope) throw new HttpError(403, "That isn't yours", 'locked')
  return scope
}

function checkChange(c: Caller & { sharedScope: string }, ch: Change, now: number): void {
  if (typeof ch?.id !== 'string' || !ch.id || typeof ch.scope !== 'string' || typeof ch.updatedAt !== 'number') throw new HttpError(400, 'Bad change', 'bad_change')
  if (!(ch.scope === 'shared' ? SHARED_KINDS : PRIVATE_KINDS).includes(ch.table)) throw new HttpError(400, 'Bad change', 'bad_change')
  ch.scope = realScope(c, ch.scope)
  // A clock running fast must not win every argument.
  ch.updatedAt = Math.min(ch.updatedAt, now)
}

/** Send changes. Newest wins per record, and repeating a send changes nothing. */
export async function push(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const device = inFamily(caller)
  const db = hasDatabase(env)
  const body = await readJson<{ screens?: unknown; changes?: Change[] }>(request)
  checkScreens(body.screens)
  const changes = body.changes
  if (!Array.isArray(changes) || changes.length > MAX_CHANGES) throw new HttpError(400, 'Bad change list', 'bad_change')
  const now = Date.now()
  for (const c of changes) checkChange(device, c, now)
  if (!changes.length) return Response.json({ ok: true })

  const deletes = changes.filter((c) => c.scope === device.sharedScope && c.value === null).length
  if (deletes >= MASS_DELETE) {
    const live = await db.prepare('SELECT COUNT(*) AS n FROM records WHERE scope = ? AND deleted = 0').bind(device.sharedScope).first<{ n: number }>()
    if (deletes * 2 >= (live?.n ?? 0)) throw new HttpError(409, 'That would delete most of the family food library', 'too_many_deletes')
  }

  const rows = JSON.stringify(
    changes.map((c) => {
      const data = c.value === null ? null : JSON.stringify(c.value)
      if (data && data.length > MAX_RECORD) throw new HttpError(413, 'A record is too large', 'too_large')
      return { s: c.scope, k: c.table, i: c.id, d: data, t: c.updatedAt, b: c.updatedBy ?? '', x: c.value === null ? 1 : 0 }
    }),
  )
  const incoming = `json_each(?1) j`
  const field = (f: string): string => `json_extract(j.value, '$.${f}')`
  const newer = `(${field('t')} > r.updated_at OR (${field('t')} = r.updated_at AND ${field('b')} > r.updated_by))`

  // One step: keep what is being replaced, write what is newer, and move the counter on.
  await db.batch([
    db
      .prepare(`INSERT INTO history (scope, kind, id, data, updated_at, updated_by, saved_at)
        SELECT r.scope, r.kind, r.id, r.data, r.updated_at, r.updated_by, ?2 FROM ${incoming}
        JOIN records r ON r.scope = ${field('s')} AND r.kind = ${field('k')} AND r.id = ${field('i')}
        WHERE r.deleted = 0 AND ${newer}`)
      .bind(rows, now),
    db
      .prepare(`INSERT INTO records (scope, kind, id, data, updated_at, updated_by, deleted, seq)
        SELECT ${field('s')}, ${field('k')}, ${field('i')}, ${field('d')}, ${field('t')}, ${field('b')}, ${field('x')}, (SELECT seq FROM family WHERE id = 1) + j.key + 1 FROM ${incoming} WHERE true
        ON CONFLICT (scope, kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by, deleted = excluded.deleted, seq = excluded.seq
        WHERE excluded.updated_at > records.updated_at OR (excluded.updated_at = records.updated_at AND excluded.updated_by > records.updated_by)`)
      .bind(rows),
    db.prepare('UPDATE family SET seq = seq + ? WHERE id = 1').bind(changes.length),
    db.prepare('DELETE FROM history WHERE saved_at < ?').bind(now - HISTORY_MS),
  ])
  return Response.json({ ok: true })
}

/** Get what changed since last time, for each scope this device may read. */
export async function pull(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const device = inFamily(caller)
  const db = hasDatabase(env)
  const body = await readJson<{ screens?: unknown; since?: Record<string, number> }>(request, 10_000)
  checkScreens(body.screens)
  const since = body.since ?? {}
  const out: Record<string, { records: unknown[]; last: number; more: boolean }> = {}
  for (const scope of Object.keys(since)) {
    const real = realScope(device, scope)
    const after = Number(since[scope]) || 0
    const { results } = await db
      .prepare('SELECT kind, id, data, updated_at, updated_by, deleted, seq FROM records WHERE scope = ? AND seq > ? ORDER BY seq LIMIT ?')
      .bind(real, after, PULL_LIMIT + 1)
      .all<{ kind: string; id: string; data: string | null; updated_at: number; updated_by: string; deleted: number; seq: number }>()
    const page = results.slice(0, PULL_LIMIT)
    out[scope] = {
      records: page.map((r) => ({ table: r.kind, id: r.id, value: r.deleted ? null : JSON.parse(r.data ?? 'null'), updatedAt: r.updated_at, updatedBy: r.updated_by })),
      last: page.at(-1)?.seq ?? after,
      more: results.length > PULL_LIMIT,
    }
  }
  return Response.json({ scopes: out })
}

/** Shared foods and recipes deleted in the last 90 days, with their last saved version. */
export async function recentlyDeleted(_: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = inFamily(caller)
  const db = hasDatabase(env)
  const { results } = await db
    .prepare(`SELECT r.kind, r.id, r.updated_at, r.updated_by,
        (SELECT h.data FROM history h WHERE h.scope = r.scope AND h.kind = r.kind AND h.id = r.id ORDER BY h.saved_at DESC, h.rowid DESC LIMIT 1) AS data
      FROM records r WHERE r.scope = ? AND r.deleted = 1 AND r.updated_at > ? ORDER BY r.updated_at DESC LIMIT 100`)
    .bind(c.sharedScope, Date.now() - HISTORY_MS)
    .all<{ kind: string; id: string; updated_at: number; updated_by: string; data: string | null }>()
  return Response.json({
    deleted: results.filter((r) => r.data).map((r) => ({ table: r.kind, id: r.id, value: JSON.parse(r.data!), deletedAt: r.updated_at, deletedBy: r.updated_by })),
  })
}

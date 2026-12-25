/**
 * Nightly backups of the family's shared foods and recipes, and of each person's own data if they keep it on.
 * Kept in the R2 bucket once it exists, and in the database until then. Every backup is kept: none are removed (the owner, 2026-12-11).
 * Weight and calories burned never reach the Worker, and are stripped here too, just in case.
 */
import { hasDatabase, inFamily, personalScopes, sharedScopes, type Caller } from './family.ts'
import { HttpError, readJson, type Env } from './http.ts'

const ZONE = 'America/New_York'
/** The nightly backup runs at this hour, New York time. The timer fires at two UTC times so one always lands on it. */
const HOUR = 2
/** A stored backup is split into parts below the database's size limit for one value. */
const PART_BYTES = 900_000
const PERSONAL_KINDS = ['entries', 'meals', 'habits', 'settings', 'fasting', 'weights', 'coach', 'pills']

export interface Counts {
  [kind: string]: number
}

export interface BackupInfo {
  key: string
  scope: string
  at: number
  seq: number
  counts: Counts
}

interface BackupRecord {
  kind: string
  id: string
  data: unknown
  updatedAt: number
  updatedBy: string
}

interface BackupFile {
  app: 'ai-food-log'
  type: 'family' | 'personal'
  scope: string
  at: number
  seq: number
  counts: Counts
  records: BackupRecord[]
  /** Older versions of shared records, with who changed them. Family backups only. */
  history?: BackupRecord[]
}

// ---- Storage

interface Store {
  put(info: BackupInfo, bytes: Uint8Array): Promise<void>
  get(key: string): Promise<Uint8Array | null>
  list(prefix: string): Promise<BackupInfo[]>
  remove(key: string): Promise<void>
}

const infoFromMeta = (key: string, m: Record<string, string> | undefined): BackupInfo => ({ key, scope: m?.scope ?? '', at: Number(m?.at), seq: Number(m?.seq), counts: JSON.parse(m?.counts ?? '{}') })

function r2Store(bucket: R2Bucket): Store {
  return {
    async put(info, bytes) {
      await bucket.put(info.key, bytes, { customMetadata: { scope: info.scope, at: String(info.at), seq: String(info.seq), counts: JSON.stringify(info.counts) } })
    },
    async get(key) {
      const o = await bucket.get(key)
      return o ? new Uint8Array(await o.arrayBuffer()) : null
    },
    async list(prefix) {
      const out: BackupInfo[] = []
      let cursor: string | undefined
      do {
        const page = await bucket.list({ prefix, cursor, include: ['customMetadata'] })
        for (const o of page.objects) {
          // A list may leave the details out; then read them from the backup itself.
          const meta = o.customMetadata?.at ? o.customMetadata : (await bucket.head(o.key))?.customMetadata
          out.push(infoFromMeta(o.key, meta))
        }
        cursor = page.truncated ? page.cursor : undefined
      } while (cursor)
      return out.sort((a, b) => b.at - a.at)
    },
    async remove(key) {
      await bucket.delete(key)
    },
  }
}

function dbStore(db: D1Database): Store {
  return {
    async put(info, bytes) {
      const parts: Uint8Array[] = []
      for (let i = 0; i < bytes.length; i += PART_BYTES) parts.push(bytes.slice(i, i + PART_BYTES))
      await db.batch([
        db.prepare('INSERT OR REPLACE INTO backups (key, scope, created_at, seq, counts, parts, size) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(info.key, info.scope, info.at, info.seq, JSON.stringify(info.counts), parts.length, bytes.length),
        db.prepare('DELETE FROM backup_parts WHERE key = ?').bind(info.key),
        ...parts.map((p, i) => db.prepare('INSERT INTO backup_parts (key, part, data) VALUES (?, ?, ?)').bind(info.key, i, p)),
      ])
    },
    async get(key) {
      const { results } = await db.prepare('SELECT data FROM backup_parts WHERE key = ? ORDER BY part').bind(key).all<{ data: ArrayBuffer | number[] }>()
      if (!results.length) return null
      const chunks = results.map((r) => new Uint8Array(r.data as ArrayBuffer))
      const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
      let at = 0
      for (const c of chunks) {
        out.set(c, at)
        at += c.length
      }
      return out
    },
    async list(prefix) {
      const { results } = await db.prepare('SELECT key, scope, created_at, seq, counts FROM backups WHERE key LIKE ? ORDER BY created_at DESC').bind(`${prefix}%`).all<{ key: string; scope: string; created_at: number; seq: number; counts: string }>()
      return results.map((r) => ({ key: r.key, scope: r.scope, at: r.created_at, seq: r.seq, counts: JSON.parse(r.counts) }))
    },
    async remove(key) {
      await db.batch([db.prepare('DELETE FROM backup_parts WHERE key = ?').bind(key), db.prepare('DELETE FROM backups WHERE key = ?').bind(key)])
    },
  }
}

/** The bucket when there is one, otherwise the database. */
const storeFor = (env: Env): Store => (env.BACKUPS ? r2Store(env.BACKUPS) : dbStore(hasDatabase(env)))

/** Once the bucket exists, backups kept in the database move into it, then leave the database. */
async function moveIntoBucket(env: Env): Promise<number> {
  if (!env.BACKUPS) return 0
  const from = dbStore(hasDatabase(env))
  const to = r2Store(env.BACKUPS)
  const all = await from.list('')
  for (const info of all) {
    const bytes = await from.get(info.key)
    if (!bytes) continue
    await to.put(info, bytes)
    // Only removed from the database once it's safely in the bucket.
    if (await to.get(info.key)) await from.remove(info.key)
  }
  return all.length
}

// ---- Making backups

const gzip = async (text: string): Promise<Uint8Array> => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
const gunzip = async (bytes: Uint8Array): Promise<string> => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()

/** Weight and calories burned must never be backed up. They never reach the Worker, but strip them anyway. */
const NEVER = /^(weight|weightKg|weighedAt|weights|burned|caloriesBurned|activeCalories)$/i
export function withoutHealth(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutHealth)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => !NEVER.test(k)).map(([k, v]) => [k, withoutHealth(v)]))
  return value
}

/** "2026-11-09T02-10" in New York time, for names people can read. */
function stamp(at: number): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at)).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}-${p.minute}`
}
const hourIn = (at: number): number => Number(stamp(at).slice(11, 13))

/** A family's shared foods: "shared" is the family from before Google sign-in, "shared:<id>" the others. */
const isShared = (scope: string): boolean => scope === 'shared' || scope.startsWith('shared:')
/** Backups of the first family keep their old names, so none go missing. */
const prefixFor = (scope: string): string => (scope === 'shared' ? 'family/' : scope.startsWith('shared:') ? `family-${scope.slice(7)}/` : `personal/${scope}/`)

async function currentSeq(db: D1Database, scope: string): Promise<number> {
  return (await db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM records WHERE scope = ?').bind(scope).first<{ s: number }>())?.s ?? 0
}

/** Make one backup of a scope. Skipped when nothing changed since the last one, unless forced. */
export async function backUp(env: Env, scope: string, now: number, force = false): Promise<BackupInfo | null> {
  const db = hasDatabase(env)
  const store = storeFor(env)
  const seq = await currentSeq(db, scope)
  const last = (await store.list(prefixFor(scope)))[0]
  if (!force && last && last.seq === seq) return null
  const kinds = isShared(scope) ? ['foods', 'recipes'] : PERSONAL_KINDS
  const { results } = await db
    .prepare(`SELECT kind, id, data, updated_at, updated_by FROM records WHERE scope = ? AND deleted = 0 AND kind IN (${kinds.map(() => '?').join(',')})`)
    .bind(scope, ...kinds)
    .all<{ kind: string; id: string; data: string | null; updated_at: number; updated_by: string }>()
  const records = results.map((r) => ({ kind: r.kind, id: r.id, data: withoutHealth(JSON.parse(r.data ?? 'null')), updatedAt: r.updated_at, updatedBy: r.updated_by }))
  const counts: Counts = Object.fromEntries(kinds.map((k) => [k, records.filter((r) => r.kind === k).length]))
  const file: BackupFile = { app: 'ai-food-log', type: isShared(scope) ? 'family' : 'personal', scope, at: now, seq, counts, records }
  if (isShared(scope)) {
    const { results: old } = await db.prepare('SELECT kind, id, data, updated_at, updated_by FROM history WHERE scope = ?').bind(scope).all<{ kind: string; id: string; data: string | null; updated_at: number; updated_by: string }>()
    file.history = old.map((r) => ({ kind: r.kind, id: r.id, data: JSON.parse(r.data ?? 'null'), updatedAt: r.updated_at, updatedBy: r.updated_by }))
  }
  const info: BackupInfo = { key: `${prefixFor(scope)}${stamp(now)}-${now}`, scope, at: now, seq, counts }
  await store.put(info, await gzip(JSON.stringify(file)))
  return info
}

/** A person's own backup is on unless they turned it off in Settings. */
async function personalOn(db: D1Database, profileId: string): Promise<boolean> {
  const row = await db.prepare("SELECT data FROM records WHERE scope = ? AND kind = 'settings' AND id = 'main' AND deleted = 0").bind(profileId).first<{ data: string | null }>()
  return (JSON.parse(row?.data ?? '{}') as { personalBackup?: boolean }).personalBackup !== false
}

/** The nightly run: move old database backups into the bucket, back up what changed, and note how it went. Nothing is removed. */
export async function nightly(env: Env, now: number, onlyAtTwo = true): Promise<{ ran: boolean; made: string[] }> {
  if (onlyAtTwo && hourIn(now) !== HOUR) return { ran: false, made: [] }
  const db = hasDatabase(env)
  const made: string[] = []
  try {
    await moveIntoBucket(env)
    for (const scope of [...(await sharedScopes(db)), ...(await personalScopes(db))]) {
      if (!isShared(scope) && !(await personalOn(db, scope))) continue
      const info = await backUp(env, scope, now)
      if (info) made.push(info.key)
    }
    await db.prepare('INSERT INTO backup_runs (at, ok, note) VALUES (?, 1, ?)').bind(now, `${made.length} made`).run()
  } catch (e) {
    await db.prepare('INSERT INTO backup_runs (at, ok, note) VALUES (?, 0, ?)').bind(now, String(e instanceof Error ? e.message : e).slice(0, 300)).run()
  }
  await db.prepare('DELETE FROM backup_runs WHERE at < ?').bind(now - 60 * 86_400_000).run()
  return { ran: true, made }
}

// ---- Restoring

const readFile = async (env: Env, key: string): Promise<BackupFile> => {
  const bytes = await storeFor(env).get(key)
  if (!bytes) throw new HttpError(404, 'That backup is no longer there', 'no_backup')
  return JSON.parse(await gunzip(bytes)) as BackupFile
}

/**
 * Put a backup back. Merge adds back what's missing and changes nothing else. Replace makes everything as it was on
 * that date, after a fresh backup of how things are now, so it can be undone. Changes go out through normal syncing.
 */
export async function restore(env: Env, key: string, mode: 'merge' | 'replace', by: string, now: number): Promise<{ added: number; changed: number; removed: number; safety?: string }> {
  const db = hasDatabase(env)
  const file = await readFile(env, key)
  const scope = file.scope
  const safety = mode === 'replace' ? (await backUp(env, scope, now, true))?.key : undefined
  const { results: live } = await db.prepare('SELECT kind, id, data, deleted FROM records WHERE scope = ?').bind(scope).all<{ kind: string; id: string; data: string | null; deleted: number }>()
  const here = new Map(live.map((r) => [`${r.kind}|${r.id}`, r]))
  const inFile = new Set(file.records.map((r) => `${r.kind}|${r.id}`))
  const writes: { k: string; i: string; d: string | null; x: number }[] = []
  let added = 0
  let changed = 0
  let removed = 0
  for (const r of file.records) {
    const now_ = here.get(`${r.kind}|${r.id}`)
    const data = JSON.stringify(r.data)
    if (!now_ || now_.deleted) {
      writes.push({ k: r.kind, i: r.id, d: data, x: 0 })
      added++
    } else if (mode === 'replace' && now_.data !== data) {
      writes.push({ k: r.kind, i: r.id, d: data, x: 0 })
      changed++
    }
  }
  if (mode === 'replace')
    for (const r of live)
      if (!r.deleted && !inFile.has(`${r.kind}|${r.id}`) && (isShared(scope) ? ['foods', 'recipes'] : PERSONAL_KINDS).includes(r.kind)) {
        writes.push({ k: r.kind, i: r.id, d: null, x: 1 })
        removed++
      }
  for (let i = 0; i < writes.length; i += 200) {
    const rows = JSON.stringify(writes.slice(i, i + 200).map((w) => ({ ...w, s: scope })))
    const f = (x: string) => `json_extract(j.value, '$.${x}')`
    await db.batch([
      db
        .prepare(`INSERT INTO history (scope, kind, id, data, updated_at, updated_by, saved_at)
          SELECT r.scope, r.kind, r.id, r.data, r.updated_at, r.updated_by, ?2 FROM json_each(?1) j
          JOIN records r ON r.scope = ${f('s')} AND r.kind = ${f('k')} AND r.id = ${f('i')} WHERE r.deleted = 0`)
        .bind(rows, now),
      // Stamped now and by the person restoring, so every device takes the restored version.
      db
        .prepare(`INSERT INTO records (scope, kind, id, data, updated_at, updated_by, deleted, seq)
          SELECT ${f('s')}, ${f('k')}, ${f('i')}, ${f('d')}, ?2, ?3, ${f('x')}, (SELECT seq FROM family WHERE id = 1) + j.key + 1 FROM json_each(?1) j WHERE true
          ON CONFLICT (scope, kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by, deleted = excluded.deleted, seq = excluded.seq`)
        .bind(rows, now, by),
      db.prepare('UPDATE family SET seq = seq + ? WHERE id = 1').bind(Math.min(200, writes.length - i)),
    ])
  }
  return { added, changed, removed, safety }
}

// ---- What the app asks for

/** Two nights in a row failed. */
async function failing(db: D1Database): Promise<boolean> {
  const { results } = await db.prepare('SELECT ok FROM backup_runs ORDER BY at DESC LIMIT 2').all<{ ok: number }>()
  return results.length === 2 && results.every((r) => !r.ok)
}

const TROUBLE_AFTER = 3 * 86_400_000

/**
 * GET /backups/health: whether nightly backups have failed or stopped for 3 days or more, for the small red dot on
 * the settings gear. Anyone in a family may ask. It says nothing about anyone's data, only when the last good night was.
 */
export async function backupHealth(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  inFamily(caller)
  // Tests may pass a pretend clock; the real Worker always uses the real time.
  const pretend = env.BACKUP_TEST === 'true' ? Number(new URL(request.url).searchParams.get('now')) : 0
  const now = pretend > 0 ? pretend : Date.now()
  const db = hasDatabase(env)
  const row = await db.prepare('SELECT MAX(at) AS last, MAX(CASE WHEN ok = 1 THEN at END) AS lastOk FROM backup_runs').first<{ last: number | null; lastOk: number | null }>()
  const last = row?.last ?? null
  const lastOk = row?.lastOk ?? null
  const trouble = last !== null && now - (lastOk ?? 0) >= TROUBLE_AFTER
  return Response.json({ trouble, lastOk })
}

/** A person's own backups go only to them; their family's to everyone in that family. */
function mayRead(c: Caller & { sharedScope: string }, scope: string): void {
  if (scope !== c.scope && scope !== c.sharedScope) throw new HttpError(403, "That backup isn't yours", 'locked')
}

const scopeOfKey = (key: string): string => (key.startsWith('family/') ? 'shared' : key.startsWith('family-') ? `shared:${key.slice(7, key.indexOf('/'))}` : (key.split('/')[1] ?? ''))

/** GET /backups?profile=: the lists and when the last ones were made. */
export async function backupStatus(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = inFamily(caller)
  const db = hasDatabase(env)
  const profile = new URL(request.url).searchParams.get('profile') ?? ''
  const store = storeFor(env)
  const family = await store.list(prefixFor(c.sharedScope))
  const mine = profile && profile === c.scope ? await store.list(prefixFor(profile)) : null
  return Response.json({
    where: env.BACKUPS ? 'bucket' : 'database',
    family,
    personal: mine,
    personalOn: mine ? await personalOn(db, profile) : undefined,
    mayRestoreFamily: c.isOwner,
    warning: c.isOwner && (await failing(db)),
  })
}

/** POST /backups/preview {key}: what's in a backup. */
export async function backupPreview(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = inFamily(caller)
  const { key } = await readJson<{ key?: unknown }>(request, 2000)
  if (typeof key !== 'string') throw new HttpError(400, 'Which backup?', 'bad_backup')
  mayRead(c, scopeOfKey(key))
  const file = await readFile(env, key)
  return Response.json({ at: file.at, counts: file.counts, type: file.type })
}

/** POST /backups/restore {key, mode}: only the family's owner restores the family's; each person only their own. */
export async function backupRestore(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = inFamily(caller)
  const { key, mode } = await readJson<{ key?: unknown; mode?: unknown }>(request, 2000)
  if (typeof key !== 'string' || (mode !== 'merge' && mode !== 'replace')) throw new HttpError(400, 'Which backup, and merge or replace?', 'bad_backup')
  const scope = scopeOfKey(key)
  mayRead(c, scope)
  if (scope === c.sharedScope && !c.isOwner) throw new HttpError(403, "Only the family's owner can restore the family backup", 'not_owner')
  return Response.json(await restore(env, key, mode, c.scope, Date.now()))
}

/** POST /backups/now {profileId}: back up now, the family's always and mine if it's on. */
export async function backupNow(request: Request, env: Env, caller: Caller | null): Promise<Response> {
  const c = inFamily(caller)
  const db = hasDatabase(env)
  const { profileId } = await readJson<{ profileId?: unknown }>(request, 1000)
  const now = Date.now()
  const made = [await backUp(env, c.sharedScope, now)]
  if (profileId === c.scope && (await personalOn(db, c.scope))) made.push(await backUp(env, c.scope, now))
  // A backup made by hand counts as backups working again, so the red dot goes away.
  await db.prepare('INSERT INTO backup_runs (at, ok, note) VALUES (?, 1, ?)').bind(now, 'by hand').run()
  return Response.json({ made: made.filter(Boolean).length })
}

/** POST /backups/test-night {now}: only in tests, to run the nightly backup with a pretend clock. */
export async function backupTestNight(request: Request, env: Env): Promise<Response> {
  if (env.BACKUP_TEST !== 'true') throw new HttpError(404, 'Not found')
  const { now, fail, atTwo } = await readJson<{ now?: number; fail?: boolean; atTwo?: boolean }>(request, 1000)
  if (fail) {
    await hasDatabase(env).prepare('INSERT INTO backup_runs (at, ok, note) VALUES (?, 0, ?)').bind(now ?? Date.now(), 'pretend failure').run()
    return Response.json({ ran: true, made: [] })
  }
  return Response.json(await nightly(env, now ?? Date.now(), !!atTwo))
}

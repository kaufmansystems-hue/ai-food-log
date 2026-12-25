import type Dexie from 'dexie'
import type { EntityTable } from 'dexie'
import { useSyncExternalStore } from 'react'
import { workerFetch, WorkerError } from './ai.ts'
import { fromSync, onLocalChange, type Change } from './changes.ts'
import { openProfileId, privateDb, saveDevice, shared, type HealthCoach, type Person } from './db.ts'

/** The Worker turns away anything older than this, so old screens can't wipe newer fields. 3: signing in with Google. */
const SCREENS = 3
const BATCH = 100
const QUIET_MS = 3000
const EVERY_MS = 60_000

const SHARED_TABLES = ['foods', 'recipes']

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'problem'
  message?: string
  lastSyncedAt?: number
  /** Changes on this device not sent yet. */
  waiting: number
  /** When syncing started failing, if it is failing now. */
  failingSince?: number
  /** Why it is failing, for plain words on screen. */
  reason?: SyncReason
}

export type SyncReason = 'offline' | 'unreachable' | 'signed_out' | 'update' | 'limit' | 'other'

/** Why syncing isn't working, and what to do, in plain words. */
export const REASON_WORDS: Record<SyncReason, { short: string; what: string }> = {
  offline: { short: 'no internet', what: 'This device has no internet connection. Your changes are safe here and will be sent once it is back.' },
  unreachable: { short: "can't reach the Worker", what: "The internet works, but the app can't reach its Worker. It may be busy or down for a moment. Your changes are safe here; try Sync now in a few minutes." },
  signed_out: { short: 'signed out', what: 'This device is no longer signed in to the family. Open Settings and sign in again; your changes are kept until then.' },
  update: { short: 'update needed', what: 'This copy of the app is too old to sync. Update it (Settings, Check for updates). Your changes are safe here.' },
  limit: { short: 'daily limit reached', what: "The app's server has reached its limit for today and starts again in the evening (7 or 8 PM New York time). Your changes are safe here and will be sent then." },
  other: { short: 'something went wrong', what: "Syncing failed for a reason the app didn't recognize. Your changes are safe here; try Sync now, and tell Claude if it keeps happening." },
}

/** Failing this long counts as "for a while", so it's worth saying on Today. */
export const FAILING_FOR_A_WHILE_MS = 60_000

let status: SyncStatus = { state: 'idle', waiting: 0 }
const listeners = new Set<() => void>()
const setStatus = (patch: Partial<SyncStatus>): void => {
  status = { ...status, ...patch }
  listeners.forEach((run) => run())
}
export const useSyncStatus = (): SyncStatus =>
  useSyncExternalStore(
    (changed) => {
      listeners.add(changed)
      return () => listeners.delete(changed)
    },
    () => status,
  )

let synced: () => void = () => undefined

/** Run this after each sync, once anything new has arrived. */
export const afterSync = (run: () => void): void => void (synced = run)

/** What to do when the Worker says this device has lost access. */
let onLostAccess: (code: string) => Promise<void> = async () => undefined
export const whenAccessLost = (run: (code: string) => Promise<void>): void => void (onLostAccess = run)

interface Pulled {
  table: string
  id: string
  value: Record<string, unknown> | null
  updatedAt: number
}

type Store = Dexie & { outbox: EntityTable<Change, 'key'> }

/** Send one store's waiting changes. A record edited again while sending stays on the list. */
async function sendFrom(store: Store, scope: string): Promise<void> {
  for (;;) {
    const changes = await store.outbox.limit(BATCH).toArray()
    if (!changes.length) return
    await workerFetch('/sync/push', { screens: SCREENS, changes: changes.map((c) => ({ scope, table: c.table, id: c.id, value: c.value, updatedAt: c.updatedAt, updatedBy: c.updatedBy })) })
    await store.transaction('rw', store.outbox, async () => {
      for (const c of changes) if ((await store.outbox.get(c.key))?.updatedAt === c.updatedAt) await store.outbox.delete(c.key)
    })
  }
}

/** Save what came from the Worker, unless this device has a newer change still to send. */
async function apply(store: Store, all: Pulled[]): Promise<void> {
  // Kinds of record newer screens know about are left for them.
  const known = new Set(store.tables.map((t) => t.name))
  const records = all.filter((r) => known.has(r.table))
  const tables = [...new Set(records.map((r) => r.table))]
  if (!tables.length) return
  await store.transaction('rw', [...tables, 'outbox'], async () => {
    fromSync()
    for (const r of records) {
      const waiting = (await store.outbox.get(`${r.table}:${r.id}`)) as Change | undefined
      if (waiting && waiting.updatedAt >= r.updatedAt) continue
      const table = store.table(r.table)
      if (r.value === null) await table.delete(r.id)
      else await table.put(r.value)
    }
  })
}

async function fetchChanges(profile: string): Promise<void> {
  for (;;) {
    const device = await shared.device.get('main')
    const cursors = device?.cursors ?? {}
    const since = { shared: cursors.shared ?? 0, [profile]: cursors[profile] ?? 0 }
    const { scopes } = await workerFetch<{ scopes: Record<string, { records: Pulled[]; last: number; more: boolean }> }>('/sync/pull', { screens: SCREENS, since })
    await apply(shared, scopes.shared.records.filter((r) => SHARED_TABLES.includes(r.table)))
    await apply(privateDb(), scopes[profile].records.filter((r) => !SHARED_TABLES.includes(r.table)))
    await saveDevice({ cursors: { ...cursors, shared: scopes.shared.last, [profile]: scopes[profile].last } })
    if (!scopes.shared.more && !scopes[profile].more) return
  }
}

async function countWaiting(): Promise<number> {
  const profile = openProfileId()
  return (await shared.outbox.count()) + (profile ? await privateDb().outbox.count() : 0)
}

async function syncOnce(): Promise<void> {
  const profile = openProfileId()
  const device = await shared.device.get('main')
  if (!profile || !device?.token) return
  setStatus({ state: 'syncing' })
  try {
    await sendFrom(privateDb(), profile)
    await sendFrom(shared, 'shared')
    await fetchChanges(profile)
    // "Changed by" needs everyone's name, including people who joined since. Removed from the family? Say so.
    const me = await workerFetch<{ scope: string; family: null | { members: Person[] }; coach?: HealthCoach | null; clients?: number }>('/me')
    if (!me.family) throw new WorkerError('Not in a family', 403, 'no_family')
    await saveDevice({ people: me.family.members, healthCoach: me.coach ?? undefined, clients: me.clients ?? 0 })
    setStatus({ state: 'idle', message: undefined, lastSyncedAt: Date.now(), waiting: await countWaiting(), failingSince: undefined, reason: undefined })
    synced()
  } catch (e) {
    const code = e instanceof WorkerError ? e.code : undefined
    if (openProfileId() !== profile) return
    const waiting = await countWaiting()
    const failing = (reason: SyncReason) => ({ failingSince: status.failingSince ?? Date.now(), reason })
    if (code === 'bad_password' || code === 'no_password' || code === 'signed_out') setStatus({ state: 'problem', message: REASON_WORDS.signed_out.what, waiting, ...failing('signed_out') })
    else if (code === 'removed' || code === 'not_joined' || code === 'locked' || code === 'not_signed_in' || code === 'no_family') {
      setStatus({ state: 'idle', waiting })
      await onLostAccess(code)
    } else if (code === 'offline') setStatus({ state: 'offline', message: undefined, waiting, ...failing('offline') })
    else if (code === 'unreachable' || code === 'timeout') setStatus({ state: 'offline', message: undefined, waiting, ...failing(navigator.onLine === false ? 'offline' : 'unreachable') })
    else if (code === 'update_needed') setStatus({ state: 'problem', message: 'Update the app to keep syncing. Your changes are safe here.', waiting, ...failing('update') })
    else if (code === 'daily_limit') setStatus({ state: 'problem', message: REASON_WORDS.limit.what, waiting, ...failing('limit') })
    else if (code === 'too_many_deletes') setStatus({ state: 'problem', message: 'Syncing stopped because this device tried to delete most of the food library. Nothing was deleted for anyone else.', waiting, ...failing('other') })
    else setStatus({ state: 'problem', message: "Couldn't sync just now. Your changes are safe here and will be sent later.", waiting, ...failing('other') })
  }
}

let running: Promise<void> | undefined
let wanted = false

/** Sync now. If that is already happening, one more round follows it. */
export function syncNow(): Promise<void> {
  if (running) {
    wanted = true
    return running
  }
  const round = async (): Promise<void> => {
    do {
      wanted = false
      // Two tabs of the website take turns.
      if (navigator.locks) await navigator.locks.request('food-log-sync', syncOnce)
      else await syncOnce()
    } while (wanted)
  }
  running = round().finally(() => (running = undefined))
  return running
}

let timer: number | undefined
const syncSoon = (): void => {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void syncNow(), QUIET_MS)
}

let started = false

/** Nobody is signed in now: no sync waiting to start. */
export function stopSync(): void {
  window.clearTimeout(timer)
}

/** Sync in the background whenever the app is open. */
export function startSync(): void {
  void syncNow()
  if (started) return
  started = true
  // The waiting count follows every change at once, before the change is sent.
  onLocalChange(() => {
    syncSoon()
    // A moment later, once the change itself is written.
    window.setTimeout(() => void countWaiting().then((waiting) => setStatus({ waiting })), 150)
  })
  window.addEventListener('online', () => void syncNow())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow()
  })
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow()
  }, EVERY_MS)
}

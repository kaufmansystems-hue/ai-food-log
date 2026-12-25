import Dexie, { type DBCoreMutateRequest, type DBCoreMutateResponse, type DBCoreTable, type DBCoreTransaction } from 'dexie'

/*
 * The "still to send" list. Every change to a synced table is noted in the same save as the change
 * itself, so a change can never be saved and then forgotten. Several edits to one record leave one note.
 */
export interface Change {
  /** "table:id" */
  key: string
  table: string
  id: string
  /** The whole record, or null when it was deleted. */
  value: unknown
  updatedAt: number
  updatedBy?: string
}

type Marked = DBCoreTransaction & { fromSync?: boolean }

const listeners = new Set<() => void>()

/** Run this after any change on this device. */
export const onLocalChange = (run: () => void): void => void listeners.add(run)

/** Changes that came from the server are saved without going back on the list. */
export function fromSync(): void {
  const trans = Dexie.currentTransaction?.idbtrans as Marked | undefined
  if (trans) trans.fromSync = true
}

/** Short, the same on every device for the same text. */
export function hashOf(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0')
}

interface Options {
  /** Which tables sync. */
  tables: string[]
  /** Which profile is making changes now. */
  who: () => string | undefined
  /** An id for a new record. */
  newId: (table: string, value: Record<string, unknown>) => string
  /** False for records that stay on this device. */
  syncs: (table: string, value: Record<string, unknown>) => boolean
}

export function trackChanges(dexie: Dexie, { tables, who, newId, syncs }: Options): void {
  dexie.use({
    stack: 'dbcore',
    name: 'changes',
    create: (core) => ({
      ...core,
      transaction: (stores, mode, options) => core.transaction(mode === 'readwrite' && stores.some((s) => tables.includes(s)) ? [...new Set([...stores, 'outbox'])] : stores, mode, options),
      table: (name) => {
        const down = core.table(name)
        if (!tables.includes(name)) return down
        const keyPath = down.schema.primaryKey.keyPath as string
        const note = async (trans: DBCoreTransaction, changes: Change[]) => {
          if (!changes.length) return
          await core.table('outbox').mutate({ trans, type: 'put', values: changes })
          listeners.forEach((run) => run())
        }
        const gone = (id: string, updatedAt: number): Change => ({ key: `${name}:${id}`, table: name, id, value: null, updatedAt, updatedBy: who() })

        const saved = async (req: DBCoreMutateRequest & { type: 'add' | 'put' }): Promise<DBCoreMutateResponse> => {
          const updatedAt = Date.now()
          const updatedBy = who()
          const values = (req.values as Record<string, unknown>[]).map((v) => ({ ...v, [keyPath]: v[keyPath] ?? newId(name, v), updatedAt, updatedBy }))
          const res = await down.mutate({ ...req, values })
          const changes = values
            .filter((v, i) => !res.failures?.[i] && syncs(name, v))
            .map((value) => {
              const id = String(value[keyPath])
              return { key: `${name}:${id}`, table: name, id, value, updatedAt, updatedBy }
            })
          await note(req.trans, changes)
          return res
        }

        /** Records that never synced leave nothing behind when they go. */
        const removed = async (req: DBCoreMutateRequest, keys: unknown[]): Promise<DBCoreMutateResponse> => {
          const before = (await down.getMany({ trans: req.trans, keys })) as (Record<string, unknown> | undefined)[]
          const res = await down.mutate(req)
          const updatedAt = Date.now()
          await note(req.trans, keys.flatMap((key, i) => (before[i] && syncs(name, before[i]) ? [gone(String(key), updatedAt)] : [])))
          return res
        }

        const tracked: DBCoreTable = {
          ...down,
          mutate: async (req) => {
            if ((req.trans as Marked).fromSync) return down.mutate(req)
            if (req.type === 'add' || req.type === 'put') return saved(req)
            if (req.type === 'delete') return removed(req, req.keys)
            const { result } = await down.query({ trans: req.trans, query: { index: down.schema.primaryKey, range: req.range }, values: false })
            return removed(req, result)
          },
        }
        return tracked
      },
    }),
  })
}

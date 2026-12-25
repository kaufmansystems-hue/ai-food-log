import { db } from './db.ts'

/** Drop pending entries left over from an interrupted request. */
export async function clearStalePending(): Promise<void> {
  const cutoff = Date.now() - 2 * 60_000
  await db.entries.filter((e) => !!e.pending && e.createdAt < cutoff).delete()
}

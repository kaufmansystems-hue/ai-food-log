/**
 * Whether nightly backups are in trouble: none worked for 3 days or more. Shown only as a small red dot on the
 * settings gear and next to Backups in Settings, never as a card. Asked of the Worker at most every half hour, and
 * only on a signed-in device.
 */
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { workerFetch } from './ai.ts'
import { shared } from './db.ts'

const EVERY = 30 * 60_000
let known: { trouble: boolean; at: number } | undefined
let asking: Promise<void> | undefined
const listeners = new Set<(trouble: boolean) => void>()

/** Asks again now, as after "Back up now". */
export function checkBackupHealth(force = false): Promise<void> {
  if (!force && known && Date.now() - known.at < EVERY) return Promise.resolve()
  asking ??= workerFetch<{ trouble: boolean }>('/backups/health')
    .then((r) => {
      known = { trouble: !!r.trouble, at: Date.now() }
      listeners.forEach((l) => l(known!.trouble))
    })
    .catch(() => undefined)
    .finally(() => {
      asking = undefined
    })
  return asking
}

/** True while backups are in trouble. */
export function useBackupTrouble(): boolean {
  const signedIn = useLiveQuery(async () => !!(await shared.device.get('main'))?.token)
  const [trouble, setTrouble] = useState(known?.trouble ?? false)
  useEffect(() => {
    listeners.add(setTrouble)
    if (signedIn) void checkBackupHealth()
    return () => {
      listeners.delete(setTrouble)
    }
  }, [signedIn])
  return !!signedIn && trouble
}

/** The red dot itself. */
export function TroubleDot({ className = '' }: { className?: string }) {
  return <span data-testid="backup-dot" aria-label="Backups need a look" role="img" className={`inline-block size-2 rounded-full bg-danger ${className}`} />
}

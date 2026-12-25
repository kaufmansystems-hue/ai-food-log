import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import { Button } from './ui.tsx'
import { shared } from '../services/db.ts'
import { FAILING_FOR_A_WHILE_MS, REASON_WORDS, syncNow, useSyncStatus } from '../services/sync.ts'

const clock = (at: number): string => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const when = (at: number): string => {
  const d = new Date(at)
  return d.toDateString() === new Date().toDateString() ? `today at ${clock(at)}` : d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** A small, quiet note on how syncing is going. `quiet` (on Today) shows it only while something is waiting or wrong; Settings always shows it. Tap it for the last sync time and Sync now. Only when signed in to the family. */
export default function SyncBadge({ quiet = false }: { quiet?: boolean }) {
  const s = useSyncStatus()
  const signedIn = useLiveQuery(async () => !!(await shared.device.get('main'))?.token)
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(t)
  }, [])
  const longFail = !!s.failingSince && now - s.failingSince >= FAILING_FOR_A_WHILE_MS && !!s.reason
  if (!signedIn || (quiet && !open && !longFail && s.state !== 'offline' && s.state !== 'problem')) return null
  const text = longFail
    ? `Not syncing: ${REASON_WORDS[s.reason!].short}`
    : s.state === 'syncing'
      ? 'Syncing…'
      : s.waiting > 0
        ? `${s.waiting} waiting to sync`
        : s.lastSyncedAt
          ? `All synced, ${clock(s.lastSyncedAt)}`
          : 'Not synced yet'
  const tone = longFail ? 'bg-warn-soft text-warn' : s.waiting > 0 ? 'bg-soft text-brand' : 'text-muted'

  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={`Sync status: ${text}`} className={`relative mt-1 inline-flex before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>
        <span className={`size-1.5 rounded-full ${longFail ? 'bg-warn' : s.waiting > 0 || s.state === 'syncing' ? 'bg-accent' : 'bg-line'}`} />
        {text}
      </button>
      {open && (
        <Sheet title="Sync" onClose={() => setOpen(false)}>
          <div className="space-y-2 text-sm">
            <p>{s.lastSyncedAt ? `Last synced ${when(s.lastSyncedAt)}.` : 'Not synced yet on this device.'}</p>
            <p className="text-muted">{s.waiting === 0 ? 'Nothing is waiting: everything on this device has been sent.' : `${s.waiting} change${s.waiting === 1 ? ' is' : 's are'} waiting to be sent.`}</p>
            {s.reason && <p className="rounded-control bg-warn-soft px-3 py-2 text-warn">{REASON_WORDS[s.reason].what}</p>}
          </div>
          <Button disabled={s.state === 'syncing'} onClick={() => void syncNow()} className="mt-4">
            {s.state === 'syncing' ? 'Syncing…' : 'Sync now'}
          </Button>
        </Sheet>
      )}
    </>
  )
}

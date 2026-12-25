import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button, Card } from './ui.tsx'
import { backUpNow, countsHere, countsOf, describeCounts, describeMine, mergeBackup, replaceWithBackup, type Backup } from '../services/backup.ts'
import { forgetLastImport, idsNow, rememberAdded } from '../services/cronometer.ts'
import { getSettings } from '../services/db.ts'
import { unusedSearchResults } from '../services/myFoods.ts'

export const longDate = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export type Note = { kind: 'ok' | 'bad'; text: string } | null

/** Save everything to a file. Bringing files back in is on the Import screen. */
export default function BackupCard({ onImport }: { onImport: () => void }) {
  const lastBackupAt = useLiveQuery(async () => (await getSettings()).lastBackupAt)
  const leftovers = useLiveQuery(async () => (await unusedSearchResults()).length)
  const [note, setNote] = useState<Note>(null)

  const backUp = async () => {
    setNote(null)
    try {
      if (await backUpNow()) setNote({ kind: 'ok', text: 'Backup saved. Keep the file somewhere safe, like your email or cloud storage.' })
    } catch {
      setNote({ kind: 'bad', text: "Couldn't save the backup. Please try again." })
    }
  }

  return (
    <Card className="space-y-3 p-card">
      <h2 className="text-title font-extrabold tracking-tight">Your data</h2>
      <p className="text-sm text-muted">
        {lastBackupAt ? `Last backup: ${longDate(lastBackupAt)}.` : 'Not backed up yet.'} A backup holds your own diary, saved meals and targets, plus the family's foods and recipes. Your app password is not included in it.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button size="md" onClick={() => void backUp()}>
          Download a copy
        </Button>
        <Button variant="soft" size="md" onClick={onImport}>
          Import
        </Button>
      </div>
      {note && <p className={`rounded-control px-3 py-2 text-sm ${note.kind === 'ok' ? 'bg-soft text-brand' : 'bg-danger-soft text-danger'}`}>{note.text}</p>}
      {leftovers !== undefined && (
        <p className="text-xs text-muted" aria-label="Unused search results">
          Unused search results saved on this device: <b className="text-ink tabular-nums">{leftovers}</b>. Old ones that earlier versions saved although nobody picked or logged them were removed once from this device; anything someone used was kept.
        </p>
      )}
    </Card>
  )
}

/** A Fuel Log backup: add it to what's here, or replace my data with it. Nothing is replaced without asking twice. */
export function RestoreChoices({ backup, onDone, onCancel }: { backup: Backup; onDone: (note: Note) => void; onCancel: () => void }) {
  const here = useLiveQuery(countsHere)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note>(null)

  const run = async (work: () => Promise<string>) => {
    setBusy(true)
    try {
      onDone({ kind: 'ok', text: await work() })
    } catch {
      onDone({ kind: 'bad', text: "Couldn't finish that. Nothing was changed, so your data is as it was." })
    }
    setBusy(false)
  }

  const merge = () =>
    run(async () => {
      const before = await idsNow()
      const added = await mergeBackup(backup)
      await rememberAdded(before)
      const total = added.entries + added.foods + added.recipes + added.meals
      return total ? `Added ${describeCounts(added)}. Everything already here was kept.` : 'Nothing new in that file. Everything here was kept.'
    })

  const replace = () =>
    run(async () => {
      await replaceWithBackup(backup)
      // What the last import added has just been replaced, so there is nothing left to undo.
      await forgetLastImport()
      return `Restored ${describeCounts(countsOf(backup))}.`
    })

  const backUpFirst = async () => {
    try {
      if (await backUpNow()) setNote({ kind: 'ok', text: 'Backup saved.' })
    } catch {
      setNote({ kind: 'bad', text: "Couldn't save the backup. Please try again." })
    }
  }

  if (!confirming)
    return (
      <div className="space-y-2 rounded-control border border-line bg-card p-3">
        <p className="text-sm">
          This backup is from <b>{longDate(backup.exportedAt)}</b> and has {describeCounts(countsOf(backup))}.
        </p>
        <Button size="md" disabled={busy} onClick={() => void merge()} className="w-full">
          Add to what's here
        </Button>
        <p className="text-xs text-muted">Keeps everything on this device and adds only what's new. You can undo it afterwards.</p>
        <Button variant="dangerOutline" size="md" disabled={busy} onClick={() => setConfirming(true)} className="w-full">
          Replace everything
        </Button>
        <Button variant="soft" size="md" disabled={busy} onClick={onCancel} className="w-full">
          Cancel
        </Button>
      </div>
    )

  return (
    <div className="space-y-2 rounded-control border border-danger bg-card p-3">
      <p className="text-sm text-danger">
        This removes your {here ? describeMine(here) : 'diary and saved meals'} and puts the backup's {describeCounts(countsOf(backup))} in their place. Foods and recipes already here are kept. It can't be undone.
      </p>
      <Button variant="soft" size="md" disabled={busy} onClick={() => void backUpFirst()} className="w-full">
        Back up what's here first
      </Button>
      {note && <p className={`rounded-control px-3 py-2 text-sm ${note.kind === 'ok' ? 'bg-soft text-brand' : 'bg-danger-soft text-danger'}`}>{note.text}</p>}
      <Button variant="danger" size="md" disabled={busy} onClick={() => void replace()} className="w-full">
        Yes, replace everything
      </Button>
      <Button variant="soft" size="md" disabled={busy} onClick={onCancel} className="w-full">
        Cancel
      </Button>
    </div>
  )
}

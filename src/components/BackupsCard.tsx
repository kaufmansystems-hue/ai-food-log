import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import LoadingWords from './LoadingWords.tsx'
import { Button, Card } from './ui.tsx'
import { workerFetch } from '../services/ai.ts'
import { getSettings, openProfileId, saveSettings, shared } from '../services/db.ts'
import { problemText } from '../services/problems.ts'
import { syncNow } from '../services/sync.ts'
import { TroubleDot, checkBackupHealth, useBackupTrouble } from '../services/backupHealth.tsx'

interface Info {
  key: string
  at: number
  counts: Record<string, number>
}
interface Status {
  where: 'bucket' | 'database'
  family: Info[]
  personal: Info[] | null
  personalOn?: boolean
  mayRestoreFamily: boolean
  warning: boolean
}

const WORDS: Record<string, [string, string]> = {
  foods: ['food', 'foods'],
  recipes: ['recipe', 'recipes'],
  entries: ['diary entry', 'diary entries'],
  meals: ['saved meal', 'saved meals'],
  habits: ['usual', 'usuals'],
  settings: ['set of targets and times', 'sets of targets and times'],
  fasting: ['fasting record', 'fasting records'],
}
const describe = (counts: Record<string, number>): string =>
  Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${(WORDS[k] ?? [k, k])[n === 1 ? 0 : 1]}`)
    .join(', ') || 'nothing yet'

/** "tonight at 2:10 am", "yesterday at 2:10 am" or "Mon, Nov 2 at 2:10 am". */
export function when(at: number, now = Date.now()): string {
  const d = new Date(at)
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).toLowerCase()
  const day = (x: Date) => x.toDateString()
  const yesterday = new Date(now - 86_400_000)
  if (day(d) === day(new Date(now))) return `${d.getHours() < 6 ? 'tonight' : 'today'} at ${time}`
  if (day(d) === day(yesterday)) return `${d.getHours() < 6 ? 'last night' : 'yesterday'} at ${time}`
  return `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} at ${time}`
}

/** "December 2026": the month a backup was made, for grouping older ones. */
export const monthName = (at: number): string => new Date(at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

/** One backup in the Restore list. */
function BackupRow({ info, onPick }: { info: Info; onPick: (info: Info) => void }) {
  return (
    <li>
      <button onClick={() => onPick(info)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left">
        <span className="min-w-0">
          <span className="block">{when(info.at)}</span>
          <span className="block truncate text-xs text-muted">{describe(info.counts)}</span>
        </span>
        <span className="shrink-0 text-xs font-bold text-accent">Look</span>
      </button>
    </li>
  )
}

/** "Mine" or "Family": the 3 newest backups, then Show older, which lists the rest by month, each month closed until tapped. Every backup is kept. */
function BackupGroup({ title, list, onPick }: { title: string; list: Info[]; onPick: (info: Info) => void }) {
  const [older, setOlder] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const sorted = [...list].sort((a, b) => b.at - a.at)
  const rest = sorted.slice(3)
  const months: [string, Info[]][] = []
  for (const info of rest) {
    const m = monthName(info.at)
    if (months.at(-1)?.[0] === m) months.at(-1)![1].push(info)
    else months.push([m, [info]])
  }
  const toggle = (m: string) => setOpen((now) => { const next = new Set(now); if (next.has(m)) next.delete(m); else next.add(m); return next })
  return (
    <section aria-label={`${title} backups`} className="rounded-control border border-line px-3 py-1">
      <h4 className="pt-2 text-eyebrow font-bold tracking-wider text-muted uppercase">{title}</h4>
      <ul className="divide-y divide-line text-sm">
        {sorted.slice(0, 3).map((info) => <BackupRow key={info.key} info={info} onPick={onPick} />)}
      </ul>
      {rest.length > 0 && !older && (
        <button onClick={() => setOlder(true)} className="w-full border-t border-line py-2.5 text-left text-sm font-bold text-accent">
          Show older ({rest.length})
        </button>
      )}
      {older &&
        months.map(([m, items]) => (
          <div key={m} className="border-t border-line">
            <button onClick={() => toggle(m)} aria-expanded={open.has(m)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm font-bold">
              <span>{m}</span>
              <span className="text-xs font-normal text-muted">
                {items.length} {items.length === 1 ? 'backup' : 'backups'} {open.has(m) ? '▴' : '▾'}
              </span>
            </button>
            {open.has(m) && <ul className="divide-y divide-line border-t border-line pl-2 text-sm">{items.map((info) => <BackupRow key={info.key} info={info} onPick={onPick} />)}</ul>}
          </div>
        ))}
      {older && (
        <button onClick={() => { setOlder(false); setOpen(new Set()) }} className="w-full border-t border-line py-2.5 text-left text-sm font-bold text-muted">
          Show fewer
        </button>
      )}
    </section>
  )
}

type Picked = { info: Info; kind: 'family' | 'personal'; preview?: Record<string, number>; confirming?: 0 | 1 | 2 }

/** Nightly backups: when they were made, my own on or off, Back up now, and Restore with a preview first. */
export default function BackupsCard() {
  const signedIn = useLiveQuery(async () => !!(await shared.device.get('main'))?.token)
  const settings = useLiveQuery(getSettings)
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<Picked | null>(null)
  const profile = openProfileId()
  const trouble = useBackupTrouble()

  const load = async () => {
    try {
      setStatus(await workerFetch<Status>(`/backups?profile=${encodeURIComponent(profile ?? '')}`))
      setError('')
    } catch (e) {
      setError(problemText(e))
    }
  }
  useEffect(() => {
    if (signedIn) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn])

  const on = settings?.personalBackup !== false

  const now = async () => {
    setBusy(true)
    setNote('')
    try {
      await syncNow()
      const { made } = await workerFetch<{ made: number }>('/backups/now', { profileId: profile })
      setNote(made ? 'Backup made.' : 'Nothing has changed since the last backup, so there was nothing new to save.')
      await Promise.all([load(), checkBackupHealth(true)])
    } catch (e) {
      setNote(problemText(e))
    }
    setBusy(false)
  }

  const pick = async (info: Info, kind: 'family' | 'personal') => {
    setNote('')
    setPicked({ info, kind })
    try {
      const { counts } = await workerFetch<{ counts: Record<string, number> }>('/backups/preview', { key: info.key })
      setPicked({ info, kind, preview: counts })
    } catch (e) {
      setPicked(null)
      setNote(problemText(e))
    }
  }

  const restore = async (mode: 'merge' | 'replace') => {
    if (!picked) return
    setBusy(true)
    try {
      await syncNow()
      const r = await workerFetch<{ added: number; changed: number; removed: number }>('/backups/restore', { key: picked.info.key, mode })
      await syncNow()
      setNote(
        mode === 'merge'
          ? r.added
            ? `Added back ${r.added} thing${r.added === 1 ? '' : 's'} that were missing. Nothing else changed.`
            : 'Nothing was missing, so nothing changed.'
          : `Put back as it was ${when(picked.info.at)}: ${r.added + r.changed} brought back and ${r.removed} taken out. A backup of how things were just before is in the list, if you want to undo this.`,
      )
      setPicked(null)
      await load()
    } catch (e) {
      setNote(problemText(e))
    }
    setBusy(false)
  }

  if (signedIn === undefined) return null
  return (
    <Card className="space-y-3 p-card">
      <h2 className="flex items-center gap-2 text-title font-extrabold tracking-tight">
        Backups
        {trouble && <TroubleDot />}
      </h2>
      {trouble && (
        <p data-testid="backup-trouble" className="text-sm text-danger">
          No nightly backup has worked for 3 days or more. Your data is safe on your devices. Tap Back up now to make one; the dot goes away once a backup works.
        </p>
      )}
      {!signedIn ? (
        <p className="text-sm text-muted">Nightly backups start once this device is part of the family (see Family above). Download a copy below still works.</p>
      ) : !status ? (
        error ? <p className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p> : <LoadingWords label="Checking backups" variant="inline" />
      ) : (
        <>
          {status.warning && (
            <p role="alert" className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
              The last two nightly backups didn't work. Your data is safe; the next one will try again tonight. If this keeps happening, tell Claude.
            </p>
          )}
          <div className="space-y-1 text-sm">
            <p>
              <b>Family backup</b> (foods and recipes): {status.family[0] ? `last made ${when(status.family[0].at)}.` : 'not made yet. The first one is tonight at 2:10 am.'}
            </p>
            <p>
              <b>My backup</b>: {!on ? 'off.' : status.personal?.[0] ? `last made ${when(status.personal[0].at)}.` : 'not made yet. The first one is tonight at 2:10 am.'}
            </p>
          </div>
          <div className="flex items-start justify-between gap-3 rounded-control bg-page p-3">
            <p className="text-sm text-muted">
              <b className="text-ink">My personal backup</b>: my diary, saved meals, targets, usuals, habits, remembered portions, units, meal times and fasting, every night something changed. Weight and calories burned are never included.
            </p>
            <button
              role="switch"
              aria-checked={on}
              aria-label="My personal backup"
              onClick={() => void saveSettings({ personalBackup: !on })}
              className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 ${on ? 'justify-end bg-accent' : 'justify-start bg-edge'}`}
            >
              <span className="size-6 rounded-full bg-card shadow-card" />
            </button>
          </div>
          <Button variant="soft" size="md" disabled={busy} onClick={() => void now()} className="w-full">
            Back up now
          </Button>
          {status.where === 'database' && <p className="text-xs text-muted">Backups are kept in the family database for now. They move to their own separate storage by themselves once it's set up.</p>}

          <h3 className="pt-1 font-bold">Restore</h3>
          {!picked && (
            <div className="space-y-3">
              {!!status.personal?.length && <BackupGroup title="Mine" list={status.personal} onPick={(info) => void pick(info, 'personal')} />}
              {status.mayRestoreFamily && !!status.family.length && <BackupGroup title="Family" list={status.family} onPick={(info) => void pick(info, 'family')} />}
            </div>
          )}
          {!picked && !status.personal?.length && !(status.mayRestoreFamily && status.family.length) && <p className="text-sm text-muted">No backups to restore yet.</p>}
          {!status.mayRestoreFamily && <p className="text-xs text-muted">Only the family's owner can restore the family backup. You can restore your own.</p>}
          {picked && (
            <div className="space-y-2 rounded-control border border-line p-3" aria-label="Restore a backup">
              <p className="text-sm">
                <b>{picked.kind === 'family' ? 'Family backup' : 'My backup'}</b> from {when(picked.info.at)}
              </p>
              {!picked.preview ? (
                <LoadingWords label="Opening the backup" variant="inline" />
              ) : (
                <>
                  <p className="text-sm text-muted">It holds {describe(picked.preview)}.</p>
                  {!picked.confirming && (
                    <>
                      <Button size="md" disabled={busy} onClick={() => void restore('merge')} className="w-full">
                        Merge
                      </Button>
                      <p className="text-xs text-muted">Adds back anything that's missing. Nothing else changes.</p>
                      <Button variant="dangerOutline" size="md" disabled={busy} onClick={() => setPicked({ ...picked, confirming: 1 })} className="w-full">
                        Replace
                      </Button>
                    </>
                  )}
                  {picked.confirming === 1 && (
                    <>
                      <p className="text-sm text-danger">
                        Replace puts {picked.kind === 'family' ? "the family's foods and recipes" : 'your own data'} back exactly as it was {when(picked.info.at)}. Anything added since is taken out. A backup of how things are now is made first, so you can undo it.
                      </p>
                      <Button variant="dangerOutline" size="md" disabled={busy} onClick={() => setPicked({ ...picked, confirming: 2 })} className="w-full">
                        Continue
                      </Button>
                    </>
                  )}
                  {picked.confirming === 2 && (
                    <Button variant="danger" size="md" disabled={busy} onClick={() => void restore('replace')} className="w-full">
                      Yes, replace everything
                    </Button>
                  )}
                </>
              )}
              <Button variant="soft" size="md" disabled={busy} onClick={() => setPicked(null)} className="w-full">
                Cancel
              </Button>
            </div>
          )}
          {busy && <LoadingWords label="Working on backups" variant="inline" />}
        </>
      )}
      {note && <p className="rounded-control bg-soft px-3 py-2 text-sm text-brand">{note}</p>}
    </Card>
  )
}

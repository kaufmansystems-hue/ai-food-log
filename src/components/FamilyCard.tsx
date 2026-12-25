import LoadingWords from './LoadingWords.tsx'
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import { Button, Card, LinkButton } from './ui.tsx'
import { workerFetch } from '../services/ai.ts'
import { db, shared, type Food, type Person, type Recipe } from '../services/db.ts'
import { problemText } from '../services/problems.ts'
import { leaveFamily, newJoinCode, refreshMe, removeMember, signOut } from '../services/session.ts'
import { syncNow, useSyncStatus } from '../services/sync.ts'

interface Deleted {
  table: 'foods' | 'recipes'
  id: string
  value: Food & Recipe
  deletedAt: number
  deletedBy: string
}

const when = (at: number): string => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function SyncLine() {
  const { state, message, lastSyncedAt, waiting } = useSyncStatus()
  if (state === 'syncing') return <LoadingWords label="Syncing" variant="inline" />
  const text = state === 'offline' ? `Offline. ${waiting ? `${waiting} change${waiting === 1 ? '' : 's'} will be sent later.` : 'Everything here still works.'}` : state === 'problem' ? message : lastSyncedAt ? `Synced at ${when(lastSyncedAt)}.` : 'Not synced yet.'
  return <p className={`text-sm ${state === 'problem' ? 'text-danger' : 'text-muted'}`}>{text}</p>
}

function RecentlyDeleted({ onClose, onMessage }: { onClose: () => void; onMessage: (m: string) => void }) {
  const [list, setList] = useState<Deleted[] | null>(null)
  const [error, setError] = useState('')
  const people = useLiveQuery(async () => (await shared.device.get('main'))?.people ?? []) ?? []
  const load = () =>
    workerFetch<{ deleted: Deleted[] }>('/sync/deleted')
      .then((r) => setList(r.deleted))
      .catch((e) => setError(problemText(e)))
  useEffect(() => void load(), [])
  const restore = async (d: Deleted) => {
    await db[d.table].put(d.value)
    await syncNow()
    onMessage(`Brought back ${d.value.name}.`)
    await load()
  }
  return (
    <Sheet title="Recently deleted" onClose={onClose}>
      {error && <p className="mb-2 text-sm text-danger">{error}</p>}
      {list?.length === 0 && <p className="py-3 text-sm text-muted">Nothing here. Deleted foods and recipes stay for 90 days.</p>}
      <ul className="divide-y divide-line">
        {list?.map((d) => (
          <li key={d.id} className="flex items-center gap-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">{d.value.name}</span>
              <span className="block text-xs text-muted">
                Deleted by {people.find((p) => p.id === d.deletedBy)?.name ?? 'someone'} on {when(d.deletedAt)}
              </span>
            </span>
            <Button variant="soft" size="sm" aria-label={`Bring back ${d.value.name}`} onClick={() => void restore(d)}>
              Bring back
            </Button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

type Panel = 'deleted' | null

/** You, your family, and how syncing is going. The owner sees the join code and can remove people. */
export default function FamilyCard() {
  const me = useLiveQuery(async () => {
    const d = await shared.device.get('main')
    return { token: d?.token, account: d?.account, family: d?.family, people: d?.people ?? [] }
  })
  const [panel, setPanel] = useState<Panel>(null)
  const [message, setMessage] = useState('')
  const [stuck, setStuck] = useState('')
  const [removing, setRemoving] = useState<Person | null>(null)
  useEffect(() => void refreshMe().catch(() => undefined), [])
  if (!me?.token || !me.family) return null
  const { family, account } = me

  const fresh = () =>
    newJoinCode()
      .then(() => setMessage('New join code made. The old one no longer works; nobody already in the family is affected.'))
      .catch((e) => setMessage(problemText(e)))

  return (
    <Card className="space-y-3 p-card">
      <h2 className="text-title font-extrabold tracking-tight">Family</h2>
      <div>
        <p className="font-bold">{account?.name}</p>
        {account?.email && <p className="text-sm text-muted">Signed in with Google as {account.email}</p>}
        <SyncLine />
      </div>
      <div>
        <p className="text-eyebrow font-bold uppercase tracking-wider text-muted">{family.name}</p>
        <ul aria-label="Family members" className="divide-y divide-line">
          {me.people.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2">
              <span className="text-sm">
                <b>{p.name}</b>
                {p.isMe && <span className="text-muted"> · you</span>}
                {p.isOwner && <span className="text-muted"> · owner</span>}
              </span>
              {family.isOwner && !p.isMe && p.userId && (
                <Button variant="dangerOutline" size="sm" aria-label={`Remove ${p.name}`} onClick={() => setRemoving(p)}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {family.isOwner && family.code && (
        <div className="rounded-control bg-soft p-3">
          <p className="text-xs text-muted">Join code. Share it with your family: they sign in with Google and type it in.</p>
          <p aria-label="Join code" className="mt-1 text-title font-extrabold tracking-wide">
            {family.code}
          </p>
          <LinkButton onClick={() => void fresh()}>Make a new code</LinkButton>
        </div>
      )}
      {message && <p className="text-sm text-muted">{message}</p>}
      {stuck && <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">{stuck}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="soft" size="md" onClick={() => setPanel('deleted')}>
          Recently deleted
        </Button>
        <Button
          variant="outline"
          size="md"
          onClick={() => void signOut().then((ok) => setStuck(ok ? '' : "Some changes couldn't be sent, so you're still signed in. Try again when you're online."))}
        >
          Sign out
        </Button>
      </div>
      {!family.isOwner && (
        <LinkButton
          className="text-danger!"
          onClick={() =>
            void leaveFamily()
              .then((ok) => setStuck(ok ? '' : "Some changes couldn't be sent, so you're still in the family. Try again when you're online."))
              .catch((e) => setMessage(problemText(e)))
          }
        >
          Leave this family
        </LinkButton>
      )}
      <p className="text-xs text-muted">Signing out removes your diary from this device. It stays safe on your account, and comes back when you sign in again.</p>
      {removing && (
        <Sheet title={`Remove ${removing.name}?`} onClose={() => setRemoving(null)}>
          <p className="text-sm">They'll stop seeing the family's foods and recipes. Their own diary and everything else stays theirs.</p>
          <Button
            variant="dangerOutline"
            className="mt-4 w-full"
            onClick={() =>
              void removeMember(removing.userId!)
                .then(() => setMessage(`${removing.name} was removed from the family.`))
                .catch((e) => setMessage(problemText(e)))
                .finally(() => setRemoving(null))
            }
          >
            Remove {removing.name}
          </Button>
        </Sheet>
      )}
      {panel === 'deleted' && <RecentlyDeleted onClose={() => setPanel(null)} onMessage={setMessage} />}
    </Card>
  )
}

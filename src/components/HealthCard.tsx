import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button, Card, inputClass, labelClass } from './ui.tsx'
import { openProfileId, shared, type HealthKind } from '../services/db.ts'
import { chooseShare, connectHealth, disconnectHealth, healthStatus, installHealthApp, sendLastMonth, setHealthOptions, syncHealth, type HealthState } from '../services/health.ts'
import { isApp } from '../services/native.ts'

const KINDS: { id: HealthKind; label: string; detail: string }[] = [
  { id: 'food', label: 'Send my logged food', detail: 'Calories, protein, carbs and fat, plus fiber, sugar and sodium when known.' },
  { id: 'weight', label: 'Show my weight', detail: 'Read from Health Connect and shown on Today. It stays on this phone.' },
  { id: 'burned', label: 'Show calories burned', detail: 'Active energy from your watch or fitness app. It stays on this phone.' },
]

const when = (at: number): string => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function Choices({ chosen, onChange }: { chosen: HealthKind[]; onChange: (kinds: HealthKind[]) => void }) {
  return (
    <div className="space-y-2">
      {KINDS.map(({ id, label, detail }) => (
        <label key={id} className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={chosen.includes(id)} onChange={(e) => onChange(e.target.checked ? [...chosen, id] : chosen.filter((k) => k !== id))} className="mt-0.5 size-4 shrink-0 accent-accent" />
          <span>
            <span className="block font-medium">{label}</span>
            <span className="block text-xs text-muted">{detail}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

function Refused({ share }: { share: HealthKind[] | null }) {
  if (share === null || share.length === KINDS.length) return null
  return (
    <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
      {share.length ? 'Android only allowed some of these.' : "Nothing was allowed, so Health Connect isn't connected."} Everything else keeps working. You can change this in Android's Health Connect settings.
    </p>
  )
}

/** Connect this phone to Health Connect. Only in the app. */
export default function HealthCard() {
  const [state, setState] = useState<HealthState | 'old_app' | null>(null)
  const device = useLiveQuery(() => shared.device.get('main'))
  const [owner, setOwner] = useState('')
  const [chosen, setChosen] = useState<HealthKind[]>(['food', 'weight', 'burned'])
  const [result, setResult] = useState<HealthKind[] | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!isApp()) return
    void healthStatus()
      .then((s) => setState(s.state))
      // New screens can reach a phone before the new app file does.
      .catch(() => setState('old_app'))
  }, [])

  if (!isApp() || !state) return null

  const link = device?.health
  const people = (device?.people ?? []).filter((p) => device?.opened?.includes(p.id))
  const me = openProfileId()
  const ownerName = (id: string) => device?.people?.find((p) => p.id === id)?.name ?? 'this profile'

  const run = (work: () => Promise<void>) => {
    setBusy(true)
    setNote('')
    work()
      .catch(() => setNote("Health Connect didn't answer. Try again in a moment."))
      .finally(() => setBusy(false))
  }

  const title = <h2 className="text-title font-extrabold tracking-tight">Health Connect</h2>

  if (state !== 'available') {
    return (
      <Card className="space-y-3 p-card">
        {title}
        {state === 'old_app' ? (
          <p className="text-sm text-muted">Update the app to use Health Connect. If no update is offered, tap Check for updates below.</p>
        ) : state === 'needs_app' ? (
          <>
            <p className="text-sm text-muted">This phone needs Google's Health Connect app first.</p>
            <Button variant="soft" size="md" onClick={() => void installHealthApp()}>
              Get Health Connect
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted">Health Connect isn't available on this phone. Everything else works as normal.</p>
        )}
      </Card>
    )
  }

  if (!link) {
    return (
      <Card className="space-y-3 p-card">
        {title}
        <p className="text-sm text-muted">Each phone has one owner. Only that person's diary goes to Health Connect.</p>
        {people.length > 1 && (
          <label className={labelClass}>
            Who owns this phone
            <select value={owner || me} onChange={(e) => setOwner(e.target.value)} className={`${inputClass} mt-1`}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Choices chosen={chosen} onChange={setChosen} />
        <p className="text-xs text-muted">Next, Android asks you to allow each one. You can refuse any of them. Food goes from today onward.</p>
        <Refused share={result} />
        {note && <p className="text-sm text-danger">{note}</p>}
        <Button size="md" disabled={busy || !chosen.length} onClick={() => run(async () => setResult(await connectHealth(owner || me!, chosen)))} className="w-full">
          Connect
        </Button>
      </Card>
    )
  }

  if (link.ownerId !== me) {
    return (
      <Card className="space-y-2 p-card">
        {title}
        <p className="text-sm text-muted">This phone is connected for {ownerName(link.ownerId)}. Only their diary goes to Health Connect.</p>
      </Card>
    )
  }

  return (
    <Card className="space-y-3 p-card">
      {title}
      <p className="text-sm text-muted">{link.lastSyncAt ? `Last sync: ${when(link.lastSyncAt)}.` : 'Not synced yet.'}</p>
      <Choices chosen={link.share} onChange={(kinds) => run(async () => setResult(await chooseShare(link, kinds)))} />
      <Refused share={result && result.length < link.share.length ? result : null} />
      <div className="grid grid-cols-2 gap-3">
        <label className={labelClass}>
          Weight in
          <select value={link.weightUnit} onChange={(e) => void setHealthOptions({ weightUnit: e.target.value as 'lb' | 'kg' })} className={`${inputClass} mt-1`}>
            <option value="lb">Pounds</option>
            <option value="kg">Kilograms</option>
          </select>
        </label>
      </div>
      <label className="flex items-center justify-between gap-3 text-sm font-medium">
        Count burned calories in calories left
        <input type="checkbox" checked={!!link.countBurned} onChange={(e) => void setHealthOptions({ countBurned: e.target.checked })} className="size-4 shrink-0 accent-accent" />
      </label>
      {note && <p className="text-sm text-muted">{note}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="soft"
          size="md"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await sendLastMonth()
              await syncHealth()
              setNote('Sent the last 30 days.')
            })
          }
        >
          Send the last 30 days
        </Button>
        <Button variant="outline" size="md" onClick={() => setLeaving(true)}>
          Disconnect
        </Button>
      </div>
      {leaving && (
        <div className="space-y-2 rounded-control border border-line p-3">
          <p className="text-sm">What should happen to the food this app already wrote to Health Connect?</p>
          <Button variant="soft" size="md" disabled={busy} onClick={() => run(() => disconnectHealth(false))} className="w-full">
            Keep it in Health Connect
          </Button>
          <Button variant="dangerOutline" size="md" disabled={busy} onClick={() => run(() => disconnectHealth(true))} className="w-full">
            Remove what this app wrote
          </Button>
          <Button variant="outline" size="md" onClick={() => setLeaving(false)} className="w-full">
            Cancel
          </Button>
        </div>
      )}
    </Card>
  )
}

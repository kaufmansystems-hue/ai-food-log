import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import { Button, LinkButton, inputClass, labelClass } from './ui.tsx'
import { MICROS, type Micro, type Micros, type PillRow } from '../services/db.ts'
import { todayStr } from '../services/dates.ts'
import { LABEL_PHOTO, downscaleImage } from '../services/image.ts'
import { MICRO, showMicro } from '../services/micros.ts'
import { addUp, myPills, readPill, removePill, savePill, takePill, takenOn, tooMuch, untakePill } from '../services/pills.ts'
import { problemText } from '../services/problems.ts'

/** A gentle word when pills alone go past the usual limit. */
function TooMuch({ micros }: { micros: Micros }) {
  const over = tooMuch(micros)
  if (!over.length) return null
  return (
    <p role="alert" className="rounded-control bg-warn-soft px-3 py-2 text-xs text-warn">
      {over.map((o) => `${MICRO[o.key].label}: ${showMicro(o.key, micros[o.key]!)} a day is more than the usual safe limit from pills (${showMicro(o.key, o.most)}).`).join(' ')} Check the label, and ask your doctor if they didn't tell you to take this much.
    </p>
  )
}

const brief = (m: Micros): string => {
  const keys = MICROS.filter((k) => m[k])
  if (!keys.length) return 'None of the 12 this app tracks'
  return keys.length <= 2 ? keys.map((k) => `${MICRO[k].label} ${showMicro(k, m[k]!)}`).join(' · ') : `${keys.length} vitamins and minerals`
}

/** My vitamin pills, with a tap for each one taken that day. */
export function PillsRow({ date }: { date: string }) {
  const pills = useLiveQuery(myPills)
  const taken = useLiveQuery(() => takenOn(date), [date])
  const [editing, setEditing] = useState<PillRow | 'new' | null>(null)
  if (!pills || !taken) return null
  const got = new Set(taken.map((t) => t.pillId))
  // One taken that day and since removed from my list still shows, so it can be taken back.
  const rows = [...pills, ...taken.filter((t) => !pills.some((p) => p.id === t.pillId)).map((t): PillRow => ({ ...t, id: t.pillId, kind: 'pill' }))]
  const left = pills.filter((p) => !got.has(p.id))
  return (
    <div role="group" aria-label="Vitamin pills">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-bold">Vitamin pills</h3>
        {left.length > 1 && <LinkButton onClick={() => void Promise.all(left.map((p) => takePill(p, date)))}>I took them all</LinkButton>}
      </div>
      {!rows.length && <p className="mt-1 text-xs text-muted">Add the ones you take, then tap once each day you take them.</p>}
      <ul>
        {rows.map((p) => {
          const on = got.has(p.id)
          return (
            <li key={p.id} className="mt-2 flex items-center justify-between gap-3">
              <button type="button" onClick={() => setEditing(p)} disabled={!pills.some((x) => x.id === p.id)} aria-label={`Change ${p.name}`} className="min-w-0 py-1 text-left">
                <span className="block text-sm break-words">{p.name}</span>
                <span className="block text-xs text-muted">{brief(p.micros)}</span>
              </button>
              <button
                type="button"
                aria-pressed={on}
                aria-label={`${on ? 'Taken' : 'Take'} ${p.name}`}
                onClick={() => void (on ? untakePill(p.id!, date) : takePill(p, date))}
                className={`h-10 shrink-0 rounded-control border px-4 text-sm font-bold ${on ? 'border-accent bg-accent text-card' : 'border-edge bg-card text-ink'}`}
              >
                {on ? '✓ Taken' : 'Take'}
              </button>
            </li>
          )
        })}
      </ul>
      <div className="mt-2 empty:hidden">
        <TooMuch micros={addUp(taken)} />
      </div>
      <LinkButton className="mt-2 py-1" onClick={() => setEditing('new')}>
        + Add a vitamin pill
      </LinkButton>
      {editing && <PillSheet pill={editing === 'new' ? undefined : editing} date={date} onClose={() => setEditing(null)} />}
    </div>
  )
}

const text = (m: Micros): Partial<Record<Micro, string>> => Object.fromEntries(MICROS.flatMap((k) => (m[k] === undefined ? [] : [[k, String(m[k])]])))
const IU_PER_MCG = 40

function PillSheet({ pill, date, onClose }: { pill?: PillRow; date: string; onClose: () => void }) {
  const [name, setName] = useState(pill?.name ?? '')
  const [serving, setServing] = useState(pill?.serving ?? '')
  const [amounts, setAmounts] = useState<Partial<Record<Micro, string>>>(text(pill?.micros ?? {}))
  const [iu, setIu] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [read, setRead] = useState(false)
  const [asking, setAsking] = useState(false)
  const photo = useRef<HTMLInputElement>(null)

  const micros: Micros = {}
  let bad = false
  for (const k of MICROS) {
    const typed = (amounts[k] ?? '').trim().replace(/,/g, '')
    if (!typed) continue
    const v = Number(typed)
    if (!Number.isFinite(v) || v < 0) bad = true
    else micros[k] = k === 'vitaminD' && iu ? v / IU_PER_MCG : v
  }
  const some = Object.values(micros).some((v) => v > 0)

  const onPhoto = async (file: File) => {
    setBusy(true)
    setError('')
    try {
      const got = await readPill(await downscaleImage(file, LABEL_PHOTO.maxDim, LABEL_PHOTO.quality))
      if (!Object.keys(got.micros).length) setError("Couldn't read any vitamins on that photo. Try again closer to the Supplement Facts, or type them in.")
      else {
        setName((n) => n.trim() || got.name)
        setServing(got.serving)
        setIu(false)
        setAmounts(text(got.micros))
        setRead(true)
      }
    } catch (e) {
      setError(problemText(e))
    }
    setBusy(false)
  }
  const switchUnit = () => {
    const v = Number(amounts.vitaminD)
    if (amounts.vitaminD?.trim() && Number.isFinite(v)) setAmounts({ ...amounts, vitaminD: String(Number((iu ? v / IU_PER_MCG : v * IU_PER_MCG).toPrecision(4))) })
    setIu(!iu)
  }
  const save = async (take: boolean) => {
    setBusy(true)
    try {
      const id = await savePill({ id: pill?.id, name, serving: serving.trim() || undefined, micros })
      if (take) await takePill({ id, kind: 'pill', name: name.trim(), micros, at: Date.now() }, date)
      onClose()
    } catch {
      setError("Couldn't save this. Please try again.")
      setBusy(false)
    }
  }

  return (
    <Sheet title={pill ? 'Change this pill' : 'Add a vitamin pill'} onClose={onClose}>
      <div className="space-y-3">
        <Button variant="soft" disabled={busy} onClick={() => photo.current?.click()}>
          {busy ? 'Reading…' : read ? 'Take another photo' : 'Take a photo of the label'}
        </Button>
        <input
          ref={photo}
          type="file"
          accept="image/*"
          hidden
          aria-label="Photo of the label"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void onPhoto(file)
          }}
        />
        <p className="text-sm text-muted">{read ? 'Read from your photo. Check each number against the label.' : 'Use the side that says Supplement Facts, or type the numbers in yourself.'}</p>
        {error && (
          <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        <label className={labelClass}>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Multivitamin" className={`${inputClass} mt-1`} />
        </label>
        <label className={labelClass}>
          How much you take at a time
          <input value={serving} onChange={(e) => setServing(e.target.value)} maxLength={80} placeholder="1 tablet" className={`${inputClass} mt-1`} />
        </label>
        <p className="text-sm font-bold">What's in that much</p>
        <div className="grid grid-cols-2 gap-3">
          {MICROS.map((k) => (
            <label key={k} className={labelClass}>
              {MICRO[k].label} ({k === 'vitaminD' && iu ? 'IU' : MICRO[k].unit})
              <input value={amounts[k] ?? ''} onChange={(e) => setAmounts({ ...amounts, [k]: e.target.value })} inputMode="decimal" className={`${inputClass} mt-1`} />
            </label>
          ))}
        </div>
        <LinkButton onClick={switchUnit}>{iu ? 'Vitamin D in mcg instead' : 'My label shows vitamin D in IU'}</LinkButton>
        <p className="text-xs text-muted">Leave out what the label doesn't list. If you take a different amount than the label's serving, change the numbers to match.</p>
        {!some && name.trim() !== '' && <p className="text-xs text-muted">With no numbers here, it can still be marked as taken, but it won't add to your totals.</p>}
        <TooMuch micros={micros} />
        {pill ? (
          <>
            <Button disabled={busy || bad || !name.trim()} onClick={() => void save(false)}>
              Save
            </Button>
            {asking ? (
              <div className="space-y-2">
                <p className="text-sm">Remove {pill.name} from your list? Days you already took it stay.</p>
                <Button variant="dangerOutline" onClick={() => void removePill(pill).then(onClose)}>
                  Remove it
                </Button>
              </div>
            ) : (
              <LinkButton className="text-danger!" onClick={() => setAsking(true)}>
                Remove this pill
              </LinkButton>
            )}
          </>
        ) : (
          <>
            <Button disabled={busy || bad || !name.trim()} onClick={() => void save(true)}>
              {date === todayStr() ? 'Save, I took it today' : 'Save, I took it this day'}
            </Button>
            <Button variant="soft" disabled={busy || bad || !name.trim()} onClick={() => void save(false)}>
              Just save it
            </Button>
          </>
        )}
      </div>
    </Sheet>
  )
}

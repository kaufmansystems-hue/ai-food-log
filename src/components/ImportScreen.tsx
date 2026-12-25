import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import FoodPicker from './FoodPicker.tsx'
import LoadingWords from './LoadingWords.tsx'
import { RestoreChoices, longDate, type Note } from './BackupCard.tsx'
import { ArrowLeftIcon } from './icons.tsx'
import { Button, Card, DeskScrim, LinkButton, deskWindow } from './ui.tsx'
import { backUpNow, type Backup } from '../services/backup.ts'
import {
  HOW_WORDS,
  countsOf,
  doubtfulLinks,
  guessedAmounts,
  lastImport,
  makePlan,
  pickFood,
  saveImport,
  undoImport,
  type Plan,
  type PlannedFile,
} from '../services/cronometer.ts'
import { foodLabel } from '../services/foods.ts'
import { KINDS, NotImportable, kindTitle, readImportFile, type ImportFile } from '../services/importFiles.ts'
import { useBackButton } from '../services/native.ts'

type Stage =
  | { kind: 'start' }
  | { kind: 'reading' }
  | { kind: 'matching'; done: number; total: number }
  | { kind: 'review'; plan: Plan }
  | { kind: 'saving' }

/** Bring in a Fuel Log backup or Cronometer files. Nothing is saved until the review is checked. */
export default function ImportScreen({ onClose }: { onClose: () => void }) {
  const [stage, setStage] = useState<Stage>({ kind: 'start' })
  const [refused, setRefused] = useState<string[]>([])
  const [backup, setBackup] = useState<Backup | null>(null)
  const [note, setNote] = useState<Note>(null)
  const [picking, setPicking] = useState<string | null>(null)
  const [backedUp, setBackedUp] = useState<'no' | 'yes' | 'skipped'>('no')
  const input = useRef<HTMLInputElement>(null)
  const undoable = useLiveQuery(lastImport, [stage.kind])
  const busy = stage.kind === 'reading' || stage.kind === 'matching' || stage.kind === 'saving'
  useBackButton(onClose)

  const choose = async (chosen: File[]) => {
    setNote(null)
    setRefused([])
    setBackup(null)
    setBackedUp('no')
    setStage({ kind: 'reading' })
    const good: { fileName: string; file: ImportFile }[] = []
    const bad: string[] = []
    for (const f of chosen) {
      try {
        const file = readImportFile(await f.text(), f.name)
        if (file.kind === 'backup') setBackup(file.backup)
        else good.push({ fileName: f.name, file })
      } catch (e) {
        bad.push(e instanceof NotImportable || e instanceof Error ? e.message : `${f.name} couldn't be read, so nothing was imported from it.`)
      }
    }
    setRefused(bad)
    if (!good.length) {
      setStage({ kind: 'start' })
      return
    }
    try {
      const plan = await makePlan(good, (done, total) => setStage({ kind: 'matching', done, total }))
      setStage({ kind: 'review', plan })
    } catch {
      setNote({ kind: 'bad', text: "Couldn't finish reading those files. Nothing was imported." })
      setStage({ kind: 'start' })
    }
  }

  const backUpFirst = async () => {
    try {
      setBackedUp((await backUpNow()) ? 'yes' : 'no')
    } catch {
      setNote({ kind: 'bad', text: "Couldn't save the backup. You can try again, or import without one." })
    }
  }

  const save = async (plan: Plan) => {
    setStage({ kind: 'saving' })
    try {
      const record = await saveImport(plan)
      setNote({ kind: 'ok', text: record.summary === 'nothing new' ? 'Nothing new in those files. Everything here was kept.' : `Imported ${record.summary}.` })
    } catch {
      setNote({ kind: 'bad', text: "Couldn't finish the import. Undo it below to take out anything that was added." })
    }
    setStage({ kind: 'start' })
  }

  const undo = async () => {
    setNote({ kind: 'ok', text: await undoImport() })
  }

  return (
    <>
      <DeskScrim className="z-45" />
      <div
        role="dialog"
        aria-label="Import"
        className={`fixed inset-0 z-45 mx-auto md:max-w-app overflow-y-auto bg-page px-page text-ink ${deskWindow}`}
        style={{ paddingTop: 'calc(1rem + env(safe-area-inset-top))', paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}
      >
        <header className="relative flex h-10 items-center justify-center">
          <button onClick={onClose} aria-label="Back" className="absolute left-0 flex size-10 items-center justify-center rounded-control border border-edge bg-card text-ink">
            <ArrowLeftIcon />
          </button>
          <p className="font-bold">Settings</p>
        </header>
        <h1 className="mt-4 text-hero font-extrabold tracking-tight">Import.</h1>

        {stage.kind === 'start' && (
        <Card className="mt-4 p-card">
          <h2 className="text-title font-extrabold tracking-tight">Files you can import</h2>
          <ul className="mt-2 divide-y divide-line">
            {KINDS.map((k) => (
              <li key={k.kind} className="py-2.5">
                <p className="font-bold">
                  {k.title} <span className="font-normal text-muted">({k.file})</span>
                </p>
                <p className="text-sm text-muted">{k.does}</p>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">The app works out what each file is by itself. You can choose several at once. Nothing is saved until you check it.</p>
        </Card>
        )}

        <input
          ref={input}
          type="file"
          multiple
          accept=".json,.csv,application/json,text/csv,text/plain"
          hidden
          aria-label="Import file"
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])]
            e.target.value = ''
            if (chosen.length) void choose(chosen)
          }}
        />
        {!busy && stage.kind !== 'review' && (
          <Button onClick={() => input.current?.click()} className="mt-3">
            Choose files
          </Button>
        )}

        {note && <p className={`mt-3 rounded-control px-3 py-2 text-sm ${note.kind === 'ok' ? 'bg-soft text-brand' : 'bg-danger-soft text-danger'}`}>{note.text}</p>}
        {refused.map((r) => (
          <p key={r} className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
            {r}
          </p>
        ))}

        {backup && (
          <div className="mt-3">
            <RestoreChoices
              backup={backup}
              onCancel={() => setBackup(null)}
              onDone={(n) => {
                setBackup(null)
                setNote(n)
              }}
            />
          </div>
        )}

        {stage.kind === 'reading' && <LoadingWords label="Reading the files" className="mt-4" />}
        {stage.kind === 'matching' && (
          <div className="mt-4">
            <LoadingWords label="Matching foods" />
            <p className="mt-2 text-center text-sm text-muted tabular-nums">
              Matching foods: {stage.done} of {stage.total}
            </p>
          </div>
        )}
        {stage.kind === 'saving' && <LoadingWords label="Importing" className="mt-4" />}

        {stage.kind === 'review' && (
          <Review
            plan={stage.plan}
            backedUp={backedUp}
            onPick={setPicking}
            onBackUp={() => void backUpFirst()}
            onSkipBackup={() => setBackedUp('skipped')}
            onSave={() => void save(stage.plan)}
            onCancel={() => setStage({ kind: 'start' })}
          />
        )}

        {undoable && stage.kind === 'start' && (
          <Card className="mt-4 space-y-2 p-card">
            <p className="text-sm">
              Your last import, on {longDate(undoable.at)}, added {undoable.summary}.
            </p>
            <Button variant="dangerOutline" size="md" onClick={() => void undo()} className="w-full">
              Undo this import
            </Button>
          </Card>
        )}
      </div>
      {picking && stage.kind === 'review' && (
        <FoodPicker
          title={`Food for ${stage.plan.links[picking].name}`}
          onClose={() => setPicking(null)}
          onPick={(food) => {
            setStage({ kind: 'review', plan: pickFood(stage.plan, picking, food) })
            setPicking(null)
          }}
        />
      )}
    </>
  )
}

function FileCounts({ plan, file }: { plan: Plan; file: PlannedFile }) {
  const c = countsOf(plan, file)
  const parts = [
    `${c.matched} matched`,
    ...(c.estimated ? [`${c.estimated} estimated`] : []),
    `${c.check} need${c.check === 1 ? 's' : ''} checking`,
    ...(c.already ? [`${c.already} already here`] : []),
  ]
  return (
    <li className="py-2.5">
      <p className="font-bold">{kindTitle(file.kind)}</p>
      <p className="truncate text-xs text-muted">{file.fileName}</p>
      <p className="mt-0.5 text-sm tabular-nums">{parts.join(' · ')}</p>
      {file.kind === 'diary' && <p className="text-xs text-muted">{file.hasNumbers ? 'The numbers come from the file exactly.' : 'This file has no nutrition numbers, so they are worked out from the matching food and marked as estimates.'}</p>}
    </li>
  )
}

function Review({
  plan,
  backedUp,
  onPick,
  onBackUp,
  onSkipBackup,
  onSave,
  onCancel,
}: {
  plan: Plan
  backedUp: 'no' | 'yes' | 'skipped'
  onPick: (linkId: string) => void
  onBackUp: () => void
  onSkipBackup: () => void
  onSave: () => void
  onCancel: () => void
}) {
  const doubtful = doubtfulLinks(plan)
  const guessed = guessedAmounts(plan)
  const spots = plan.files.flatMap((f) => (f.foods ?? []).flatMap((p) => (p.spot && !p.already ? [p.spot] : [])))
  const labels = plan.files.flatMap((f) => (f.foods ?? []).filter((p) => !p.already && p.food.checkLabel?.length))
  const drafts = plan.files.flatMap((f) => (f.recipes ?? []).filter((r) => !r.already && r.draft))
  const thinMeals = plan.files.flatMap((f) =>
    (f.meals ?? []).flatMap((m) => {
      const missing = m.items.filter((i) => !plan.links[i.link].food).length
      return !m.already && missing ? [{ name: m.name, missing, of: m.items.length }] : []
    }),
  )
  const notLinked = plan.files.some((f) => (f.entries ?? []).some((e) => !e.already && !f.hasNumbers && !plan.links[e.link].food))

  return (
    <div className="mt-4 space-y-3">
      <Card className="p-card">
        <h2 className="text-title font-extrabold tracking-tight">Check before saving</h2>
        <ul className="divide-y divide-line">
          {plan.files.map((f) => (
            <FileCounts key={f.fileName} plan={plan} file={f} />
          ))}
        </ul>
        {plan.offline && <p className="mt-2 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">The food databases couldn't be reached, so only foods already in the app were matched. Try again with a connection for more matches.</p>}
      </Card>

      {spots.length > 0 && (
        <Card className="p-card">
          <h2 className="text-title font-extrabold tracking-tight">Spot checks</h2>
          <p className="text-sm text-muted">Each food as it will be saved, for the serving in the file.</p>
          <ul className="mt-2 divide-y divide-line text-sm">
            {spots.map((s) => (
              <li key={s.name} className="flex items-start justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block font-bold">{s.name}</span>
                  <span className="text-muted tabular-nums">
                    {s.saved.calories} kcal and {s.saved.protein} g protein per {s.serving}
                  </span>
                </span>
                <span className={`shrink-0 font-bold ${s.ok ? 'text-brand' : 'text-danger'}`}>{s.ok ? '✓ Same as the file' : `File says ${s.file.calories} kcal`}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {doubtful.length > 0 && (
        <Card className="p-card">
          <h2 className="text-title font-extrabold tracking-tight">Matches to check</h2>
          <p className="text-sm text-muted">These are only a guess, or no food was found. Pick the right food, or leave the guess.</p>
          <ul className="mt-2 divide-y divide-line">
            {doubtful.map((l) => (
              <li key={l.id} className="py-2.5">
                <p className="font-bold">{l.name}</p>
                <p className="text-sm text-muted">{l.food ? `Best guess, from ${HOW_WORDS[l.how]}: ${foodLabel(l.food)}` : 'No matching food found.'}</p>
                <LinkButton onClick={() => onPick(l.id)} className="mt-1">
                  {l.food ? 'Pick a different food' : 'Pick a food'}
                </LinkButton>
              </li>
            ))}
          </ul>
          {notLinked && <p className="mt-2 text-xs text-muted">Diary rows with no food and no numbers are left out, as there is nothing to count.</p>}
        </Card>
      )}

      {guessed.length > 0 && (
        <Card className="p-card">
          <h2 className="text-title font-extrabold tracking-tight">Amounts to check</h2>
          <p className="text-sm text-muted">These weren't in grams, so the weight is worked out from the food. You can change any entry afterwards.</p>
          <ul className="mt-2 divide-y divide-line text-sm">
            {guessed.slice(0, 30).map((g) => (
              <li key={`${g.name}|${g.amount}`} className="py-2">
                <span className="font-bold">{g.name}</span>: {g.amount} → {g.grams} g
              </li>
            ))}
          </ul>
          {guessed.length > 30 && <p className="mt-1 text-xs text-muted">And {guessed.length - 30} more.</p>}
        </Card>
      )}

      {(labels.length > 0 || drafts.length > 0 || thinMeals.length > 0) && (
        <Card className="p-card">
          <h2 className="text-title font-extrabold tracking-tight">Flagged for later</h2>
          <ul className="mt-1 space-y-1.5 text-sm">
            {labels.map((p) => (
              <li key={p.key}>
                <b>{p.food.name}</b>: {p.food.checkLabel!.join(', ')} only approximate. Scan its label to make them exact.
              </li>
            ))}
            {drafts.map((r) => (
              <li key={r.key}>
                <b>{r.name}</b>: saved as a draft recipe, because something is missing.
              </li>
            ))}
            {thinMeals.map((m) => (
              <li key={m.name}>
                <b>{m.name}</b>: {m.missing} of {m.of} foods have no match. {m.missing === m.of ? 'The meal is left out unless you pick foods for it above.' : 'Those are left out of the meal unless you pick foods for them above.'}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="space-y-2 p-card">
        {backedUp === 'no' && (
          <>
            <p className="text-sm">Back up first, so you can always go back. You can also undo the import afterwards.</p>
            <Button size="md" onClick={onBackUp} className="w-full">
              Back up first
            </Button>
            <LinkButton onClick={onSkipBackup}>Import without a backup</LinkButton>
          </>
        )}
        {backedUp !== 'no' && (
          <>
            {backedUp === 'yes' && <p className="text-sm text-brand">Backup saved.</p>}
            <Button size="md" onClick={onSave} className="w-full">
              Import now
            </Button>
          </>
        )}
        <Button variant="soft" size="md" onClick={onCancel} className="w-full">
          Cancel
        </Button>
      </Card>
    </div>
  )
}

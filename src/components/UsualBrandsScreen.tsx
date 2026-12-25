import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import FoodPicker from './FoodPicker.tsx'
import LoadingWords from './LoadingWords.tsx'
import Sheet from './Sheet.tsx'
import { ArrowLeftIcon } from './icons.tsx'
import { Button, DeskScrim, deskWindow, inputClass, labelClass } from './ui.tsx'
import { getSettings, saveSettings, type Food, type UsualBrand } from '../services/db.ts'
import { foodById } from '../services/myFoods.ts'
import { problemText } from '../services/problems.ts'
import { useBackButton } from '../services/native.ts'
import { amountWords, learnUsualBrands, saveReview, saveUsualBrands, startsAccepted, words, type Proposal } from '../services/usualBrands.ts'

interface Props {
  /** Learn from my last month first, then show what changed to review. Otherwise the list, to edit. */
  learn?: boolean
  onClose: (message?: string) => void
}

const foodName = (f: Pick<Food, 'name' | 'brand'>): string => (f.brand ? `${f.name} (${f.brand})` : f.name)
const usualWords = (b: UsualBrand): string => `${b.food}, ${b.amount}`
const checkClass = 'flex size-9 shrink-0 items-center justify-center rounded-full'

/** "Your usual brands": the review after learning, and the list I can edit anytime. */
export default function UsualBrandsScreen({ learn = false, onClose }: Props) {
  const [reviewing, setReviewing] = useState(learn)
  useBackButton(() => onClose())
  return (
    <>
      <DeskScrim className="z-45" />
      <div
        role="dialog"
        aria-label="Your usual brands"
        className={`fixed inset-0 z-45 mx-auto md:max-w-app overflow-y-auto bg-page px-page text-ink ${deskWindow}`}
        style={{ paddingTop: 'calc(1rem + env(safe-area-inset-top))', paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}
      >
        <header className="flex h-10 items-center gap-3">
          <button onClick={() => onClose()} aria-label="Back" className="flex size-10 shrink-0 items-center justify-center rounded-control border border-edge bg-card text-ink">
            <ArrowLeftIcon />
          </button>
          <h1 className="text-title font-extrabold tracking-tight">Your usual brands</h1>
        </header>
        {reviewing ? <Review onDone={onClose} /> : <Manage onLearn={() => setReviewing(true)} />}
      </div>
    </>
  )
}

/** After learning: what changed (each can be undone) and what stayed the same, then Save changes. */
function Review({ onDone }: { onDone: (message?: string) => void }) {
  const [p, setP] = useState<Proposal | null>(null)
  const [accepted, setAccepted] = useState<boolean[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    learnUsualBrands()
      .then((r) => {
        setP(r)
        setAccepted(r.changed.map(startsAccepted))
      })
      .catch((e) => setError(problemText(e)))
  }, [])
  const save = async () => {
    if (!p) return
    setBusy(true)
    await saveReview(p, accepted)
    const n = accepted.filter(Boolean).length
    onDone(n ? `Saved ${n} change${n === 1 ? '' : 's'} to your usual brands.` : 'Your usual brands stay as they were.')
  }
  return (
    <div className="pt-3">
      <p className="text-sm text-muted">Based on what you ate in the last month. Fuel Log will assume these when you're not specific.</p>
      {error ? (
        <p className="mt-4 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>
      ) : !p ? (
        <div className="mt-6">
          <LoadingWords label="Looking at your last month" variant="inline" />
        </div>
      ) : (
        <>
          {!p.changed.length && !p.same.length && (
            <p className="mt-4 rounded-card border border-line bg-card p-card text-sm text-muted">
              Nothing to learn yet. A food needs to be eaten at least 3 times in the last month, and logged from a saved food, to become a usual brand.
            </p>
          )}
          {!!p.changed.length && (
            <section aria-label="Changed" className="mt-4">
              <h2 className="mb-2 text-eyebrow font-bold uppercase tracking-wider text-muted">Changed</h2>
              <ul className="divide-y divide-line rounded-card border border-line bg-card">
                {p.changed.map((c, i) => {
                  const on = accepted[i]
                  const set = (v: boolean) => setAccepted(accepted.map((a, k) => (k === i ? v : a)))
                  return (
                    <li key={c.next.key} className="flex items-center gap-3 px-card py-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold">{c.next.label}</p>
                        <p className={`text-sm ${on ? 'font-medium text-brand' : 'text-muted line-through'}`}>{usualWords(c.next)}</p>
                        {c.was ? (
                          <p className={`text-xs ${on ? 'text-muted line-through' : 'font-medium text-ink'}`}>was {c.was.food.toLowerCase()}</p>
                        ) : (
                          <p className="text-xs text-muted">{on ? 'New' : "Won't be added"}</p>
                        )}
                        {c.was?.byHand && !on && <p className="text-xs text-muted">You set this one yourself, so it stays unless you accept.</p>}
                      </div>
                      <button onClick={() => set(false)} aria-pressed={!on} aria-label={`Undo ${c.next.label}`} className={`h-9 shrink-0 rounded-control border px-3 text-sm font-bold ${on ? 'border-line bg-card text-ink' : 'border-edge bg-soft text-ink'}`}>
                        Undo
                      </button>
                      <button onClick={() => set(true)} aria-pressed={on} aria-label={`Accept ${c.next.label}`} className={`${checkClass} ${on ? 'bg-brand text-card' : 'border border-line bg-card text-brand'}`}>
                        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
          {!!p.same.length && (
            <section aria-label="No change" className="mt-5">
              <h2 className="mb-2 text-eyebrow font-bold uppercase tracking-wider text-muted">No change</h2>
              <ul className="divide-y divide-line rounded-card border border-line bg-card">
                {p.same.map((b) => (
                  <li key={b.key} className="flex items-baseline justify-between gap-3 px-card py-3">
                    <span className="font-bold">{b.label}</span>
                    <span className="min-w-0 text-right text-sm text-muted">{usualWords(b)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Button disabled={busy} onClick={() => void save()} className="mt-5 w-full">
            Save changes
          </Button>
        </>
      )}
    </div>
  )
}

interface Editing {
  index: number | null
  label: string
  food?: Food
  grams: string
}

/** The list to edit: on or off, learn again, and edit, remove or add a usual brand by hand. */
function Manage({ onLearn }: { onLearn: () => void }) {
  const s = useLiveQuery(getSettings)
  const list = s?.usualBrands ?? []
  const off = !!s?.usualBrandsOff
  const [edit, setEdit] = useState<Editing | null>(null)
  const [picking, setPicking] = useState(false)
  if (!s) return null

  const open = async (index: number | null) => {
    const b = index === null ? undefined : list[index]
    const food = b ? await foodById(b.foodId) : undefined
    setEdit({ index, label: b?.label ?? '', food, grams: b ? String(b.grams) : '' })
  }
  const grams = Number(edit?.grams)
  const ready = !!edit && !!edit.label.trim() && !!edit.food?.id && grams > 0
  const save = async () => {
    if (!edit || !ready || !edit.food?.id) return
    const was = edit.index === null ? undefined : list[edit.index]
    const label = edit.label.trim()
    const key = was?.key ?? words(label).join(' ')
    const next: UsualBrand = {
      ...was,
      key,
      label,
      foodId: edit.food.id,
      food: foodName(edit.food),
      grams,
      amount: amountWords(edit.food, grams),
      byHand: true,
      ...(was?.foodId !== edit.food.id && { second: undefined }),
    }
    await saveUsualBrands(edit.index === null ? [...list, next] : list.map((b, i) => (i === edit.index ? next : b)))
    setEdit(null)
  }
  const remove = async (index: number) => saveUsualBrands(list.filter((_, i) => i !== index))

  return (
    <div className="space-y-4 pt-3">
      <p className="text-sm text-muted">Fuel Log assumes these when you're not specific, and always shows it did.</p>
      <div className="flex items-center justify-between gap-3 rounded-card border border-line bg-card p-card">
        <div>
          <p className="font-bold">Use my usual brands</p>
          <p className="text-xs text-muted">{off ? "Off. General foods are looked up as you say them." : 'On. "Bread" means your usual bread.'}</p>
        </div>
        <button
          role="switch"
          aria-checked={!off}
          aria-label="Use my usual brands"
          onClick={() => void saveSettings({ usualBrandsOff: !off })}
          className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 ${!off ? 'justify-end bg-accent' : 'justify-start bg-edge'}`}
        >
          <span className="size-6 rounded-full bg-card shadow-card" />
        </button>
      </div>
      {list.length ? (
        <ul aria-label="Usual brands" className="divide-y divide-line rounded-card border border-line bg-card">
          {list.map((b, i) => (
            <li key={b.key} className="flex items-center gap-3 px-card py-3">
              <div className="min-w-0 flex-1">
                <p className="font-bold">{b.label}</p>
                <p className="text-sm text-muted">{usualWords(b)}</p>
                {b.second && <p className="text-xs text-muted">Also: {b.second.food}</p>}
              </div>
              <button onClick={() => void open(i)} aria-label={`Edit ${b.label}`} className="h-9 rounded-control border border-line px-3 text-sm font-bold">
                Edit
              </button>
              <button onClick={() => void remove(i)} aria-label={`Remove ${b.label}`} className="h-9 rounded-control px-2 text-sm font-bold text-danger">
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-card border border-line bg-card p-card text-sm text-muted">No usual brands yet. Learn them from your last month, or add one yourself.</p>
      )}
      <div className="flex gap-2">
        <Button variant="soft" size="md" onClick={() => void open(null)} className="flex-1">
          Add a usual brand
        </Button>
        <Button size="md" onClick={onLearn} className="flex-1">
          Learn my usual brands
        </Button>
      </div>
      {edit && !picking && (
        <Sheet title={edit.index === null ? 'Add a usual brand' : `Edit ${list[edit.index]?.label ?? ''}`} onClose={() => setEdit(null)} onEnter={() => void save()}>
          <div className="space-y-3">
            <label className={labelClass}>
              When I say
              <input value={edit.label} onChange={(e) => setEdit({ ...edit, label: e.target.value })} placeholder="Bread" className={`${inputClass} mt-1`} />
            </label>
            <div className={labelClass}>
              I mean
              <button onClick={() => setPicking(true)} className={`${inputClass} mt-1 flex items-center justify-between text-left`}>
                <span className={edit.food ? '' : 'text-muted'}>{edit.food ? foodName(edit.food) : 'Pick a food'}</span>
                <span className="text-sm font-bold text-brand">Change</span>
              </button>
            </div>
            <label className={labelClass}>
              Usual amount (grams)
              <input inputMode="decimal" value={edit.grams} onChange={(e) => setEdit({ ...edit, grams: e.target.value.replace(/[^\d.]/g, '') })} className={`${inputClass} mt-1`} />
              {edit.food && grams > 0 && <span className="mt-1 block text-xs font-normal text-muted">{amountWords(edit.food, grams)}</span>}
            </label>
            <Button disabled={!ready} onClick={() => void save()} className="w-full">
              Save
            </Button>
          </div>
        </Sheet>
      )}
      {edit && picking && (
        <FoodPicker
          title="Pick a food"
          onPick={(food) => {
            setPicking(false)
            setEdit({ ...edit, food, grams: edit.grams || String(food.defaultServingGrams ?? 100) })
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}

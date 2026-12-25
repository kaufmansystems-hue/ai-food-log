import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Meter, Problem } from './ClientsScreen.tsx'
import ItemsEditor, { LinesTotal, lineFromItem, type Line } from './ItemsEditor.tsx'
import LoadingWords from './LoadingWords.tsx'
import Sheet from './Sheet.tsx'
import { Button, Card, LinkButton } from './ui.tsx'
import { ChevronLeftIcon } from './icons.tsx'
import { firstName } from '../services/chat.ts'
import { savePlan, seePlans } from '../services/coaching.ts'
import { formatLongDate, shiftDate, todayStr } from '../services/dates.ts'
import { db, MEALS, type DayPlan, type Macros, type Meal } from '../services/db.ts'
import { useBackButton } from '../services/native.ts'
import { sumMacros } from '../services/nutrition.ts'
import { problemText } from '../services/problems.ts'

const NAMES: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }
const weekday = (d: string): string => new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short' })
const allItems = (p?: DayPlan) => MEALS.flatMap((m) => p?.[m] ?? [])

/** A coach plans a client's meals for today and the next 6 days, against the client's macros. Each save reaches the client. */
export default function PlanScreen({ client, targets, onClose }: { client: { id: string; name: string }; targets: Macros | null; onClose: () => void }) {
  const [today] = useState(todayStr)
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(today, i))
  const [date, setDate] = useState(today)
  const [plans, setPlans] = useState<Record<string, DayPlan> | null>(null)
  const [editing, setEditing] = useState<Meal | null>(null)
  const [copying, setCopying] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const first = firstName(client.name) ?? client.name
  useBackButton(onClose)

  useEffect(() => {
    seePlans(client.id, today, shiftDate(today, 6))
      .then(setPlans)
      .catch((e) => setError(problemText(e)))
  }, [client.id, today])

  const plan = plans?.[date] ?? {}
  const total = sumMacros(allItems(plan))
  const any = allItems(plan).length > 0

  /** Saved with the Worker first; only then does the screen say so. */
  const save = async (dates: string[], meals: DayPlan, done: string) => {
    await savePlan(client.id, dates, meals)
    setPlans((p) => ({ ...p, ...Object.fromEntries(dates.map((d) => [d, meals])) }))
    setNote(done)
  }

  return (
    <div data-plan className="fixed inset-0 z-50 overflow-y-auto bg-page text-ink" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}>
      <div className="mx-auto md:max-w-app">
        <header className="sticky top-0 z-10 border-b border-line bg-card px-page pt-2 pb-3">
          <button onClick={onClose} aria-label={`Back to ${client.name}`} className="flex h-10 items-center gap-1 text-sm font-bold text-accent">
            <ChevronLeftIcon className="size-4" />
            {client.name}
          </button>
          <h1 className="truncate text-stat font-extrabold tracking-tight">Meal plan for {first}</h1>
        </header>
        <div className="space-y-3 px-page pt-4">
          <Problem text={error} />
          {!plans && !error && <LoadingWords label="Loading the plan" />}
          {plans && (
            <>
              <div role="group" aria-label="Day" className="grid grid-cols-7 gap-1">
                {days.map((d) => (
                  <button
                    key={d}
                    aria-pressed={d === date}
                    aria-label={formatLongDate(d)}
                    onClick={() => {
                      setDate(d)
                      setNote('')
                    }}
                    className={`flex h-14 flex-col items-center justify-center rounded-control border text-xs font-bold ${d === date ? 'border-brand bg-brand text-card' : 'border-line bg-card text-ink'}`}
                  >
                    <span>{weekday(d)}</span>
                    <span>{Number(d.slice(8))}</span>
                    <span aria-hidden="true" className={`mt-0.5 size-1.5 rounded-full ${allItems(plans[d]).length ? (d === date ? 'bg-card' : 'bg-accent') : 'bg-transparent'}`} />
                  </button>
                ))}
              </div>
              <p className="text-sm text-muted">{date === today ? 'Today' : formatLongDate(date)}</p>
              {note && (
                <p role="status" className="text-sm font-medium text-brand">
                  {note}
                </p>
              )}
              <Card className="px-card py-1">
                <ul className="divide-y divide-line">
                  {MEALS.map((meal) => {
                    const items = plan[meal] ?? []
                    const t = sumMacros(items)
                    return (
                      <li key={meal} className="flex items-center justify-between gap-3 py-3">
                        <span className="min-w-0">
                          <span className="block font-bold">{NAMES[meal]}</span>
                          {items.length ? (
                            <>
                              {items.map((i, k) => (
                                <span key={k} className="block text-sm break-words">
                                  {i.name}, {Math.round(i.grams)} g
                                </span>
                              ))}
                              <span className="block text-xs text-muted tabular-nums">
                                {t.calories.toLocaleString()} kcal · {Math.round(t.protein)} g protein
                              </span>
                            </>
                          ) : (
                            <span className="block text-sm text-muted">Nothing planned</span>
                          )}
                        </span>
                        <Button variant="soft" size="md" className="shrink-0" aria-label={`${items.length ? 'Change' : 'Add'} ${NAMES[meal].toLowerCase()}`} onClick={() => setEditing(meal)}>
                          {items.length ? 'Change' : 'Add'}
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              </Card>
              <Card className="p-card">
                <h2 className="font-bold">Planned for the day</h2>
                <div className="mt-3 grid grid-cols-2 gap-4">
                  <Meter used={total.calories} target={targets?.calories} unit="kcal" />
                  <Meter used={total.protein} target={targets?.protein} unit="g protein" />
                  <Meter used={total.carbs} target={targets?.carbs} unit="g carbs" />
                  <Meter used={total.fat} target={targets?.fat} unit="g fat" />
                </div>
              </Card>
              {any && (
                <Button variant="soft" onClick={() => setCopying(true)}>
                  Copy to other days
                </Button>
              )}
              <p className="text-sm text-muted">{first} sees each meal on their Today once you save it, and chooses whether to log it.</p>
            </>
          )}
        </div>
      </div>
      {editing && (
        <MealSheet
          key={editing}
          meal={editing}
          first={first}
          plan={plan}
          onClose={() => setEditing(null)}
          onSave={async (meals) => {
            await save([date], meals, `Saved ${NAMES[editing].toLowerCase()} for ${first}.`)
            setEditing(null)
          }}
        />
      )}
      {copying && plans && (
        <CopySheet
          days={days.filter((d) => d !== date)}
          planned={(d) => allItems(plans[d]).length > 0}
          onClose={() => setCopying(false)}
          onCopy={async (dates) => {
            await save(dates, plan, `Copied to ${dates.length} day${dates.length === 1 ? '' : 's'}.`)
            setCopying(false)
          }}
        />
      )}
    </div>
  )
}

function MealSheet({ meal, first, plan, onSave, onClose }: { meal: Meal; first: string; plan: DayPlan; onSave: (meals: DayPlan) => Promise<void>; onClose: () => void }) {
  const had = plan[meal] ?? []
  const [lines, setLines] = useState<Line[]>(() => had.map(lineFromItem))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saved = useLiveQuery(() => db.meals.orderBy('name').toArray()) ?? []
  const valid = lines.every((l) => l.grams > 0) && (lines.length > 0 || had.length > 0)
  const save = () => {
    setBusy(true)
    setError('')
    // The coach's own food ids stay out of the client's plan.
    onSave({ ...plan, [meal]: lines.map(({ name, grams, calories, protein, carbs, fat }) => ({ name, grams, calories, protein, carbs, fat })) }).catch((e) => {
      setError(problemText(e))
      setBusy(false)
    })
  }
  return (
    <Sheet title={`${NAMES[meal]} for ${first}`} onClose={onClose}>
      {saved.length > 0 && (
        <div className="mb-3">
          <p className="mb-1.5 text-xs font-medium text-muted">Add one of your saved meals</p>
          <div className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
            {saved.map((m) => (
              <button key={m.id} type="button" onClick={() => setLines((l) => [...l, ...m.items.map(lineFromItem)])} className="max-w-48 shrink-0 truncate rounded-full bg-soft px-4 py-2 text-sm font-bold text-brand">
                {m.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <ItemsEditor lines={lines} onChange={setLines} addLabel="Add a food" />
      <LinesTotal lines={lines} />
      <div className="mt-4 space-y-3">
        <Problem text={error} />
        <Button disabled={!valid || busy} onClick={save}>
          {busy ? 'Saving…' : lines.length || !had.length ? `Save for ${first}` : `Clear ${NAMES[meal].toLowerCase()}`}
        </Button>
      </div>
    </Sheet>
  )
}

function CopySheet({ days, planned, onCopy, onClose }: { days: string[]; planned: (d: string) => boolean; onCopy: (dates: string[]) => Promise<void>; onClose: () => void }) {
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const replacing = picked.filter(planned).length
  return (
    <Sheet title="Copy to other days" onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {days.map((d) => (
            <Button key={d} size="md" variant={picked.includes(d) ? 'primary' : 'soft'} aria-pressed={picked.includes(d)} onClick={() => setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]))}>
              {new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
            </Button>
          ))}
        </div>
        <LinkButton onClick={() => setPicked(days)}>Pick all</LinkButton>
        {replacing > 0 && <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">{replacing === 1 ? 'One of these days already has' : `${replacing} of these days already have`} a plan. This replaces it.</p>}
        <Problem text={error} />
        <Button
          disabled={!picked.length || busy}
          onClick={() => {
            setBusy(true)
            setError('')
            onCopy(picked).catch((e) => {
              setError(problemText(e))
              setBusy(false)
            })
          }}
        >
          {busy ? 'Copying…' : `Copy${picked.length ? ` to ${picked.length} day${picked.length === 1 ? '' : 's'}` : ''}`}
        </Button>
      </div>
    </Sheet>
  )
}

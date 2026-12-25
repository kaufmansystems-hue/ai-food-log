import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { LogWeightSheet } from './Coach.tsx'
import MealLogSheet from './MealLogSheet.tsx'
import Sheet from './Sheet.tsx'
import { Toast, useToast } from './Toast.tsx'
import { Button, Card, LinkButton, inputClass, labelClass } from './ui.tsx'
import { acceptCoach, logPlanned, lookAtCode, openClients, planKey, shareWeight, stopCoach } from '../services/coaching.ts'
import { firstName } from '../services/chat.ts'
import { todayStr } from '../services/dates.ts'
import { db, MEALS, shared, type HealthCoach, type Meal, type SavedMealItem, type WeightShare } from '../services/db.ts'
import { sumMacros } from '../services/nutrition.ts'
import { problemText } from '../services/problems.ts'

const SEES = ['What you eat and when', 'Your calories, macros and progress']
const CAN = ['Set your daily calories and macros', 'Plan meals, which you choose whether to log']

function Ticks({ title, items }: { title: string; items: string[] }) {
  return (
    <Card className="p-card">
      <h2 className="text-title font-extrabold tracking-tight">{title}</h2>
      <ul className="mt-2 space-y-2">
        {items.map((t) => (
          <li key={t} className="flex gap-2.5 text-sm">
            <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5 shrink-0">
              <path d="m4 10.5 4 4 8-9" fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t}
          </li>
        ))}
      </ul>
    </Card>
  )
}

const WEIGHT_CHOICES: { id: WeightShare; title: string; detail: string }[] = [
  { id: 'body', title: 'Show my weight and body stats', detail: 'Also body fat, muscle, water and the rest, when your Bluetooth scale measures them' },
  { id: 'all', title: 'Show my weight', detail: 'The weights you log, and no body stats' },
  { id: 'change', title: 'Only show the change', detail: 'How much you lost or gained, never your weight' },
  { id: 'none', title: "Don't show my weight", detail: 'Nothing about your weight' },
]

function WeightChoice({ value, onPick, disabled }: { value: WeightShare | null; onPick: (v: WeightShare) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Your weight" className="space-y-2">
      {WEIGHT_CHOICES.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={value === c.id}
          disabled={disabled}
          onClick={() => onPick(c.id)}
          className={`flex w-full items-center gap-3 rounded-control border px-3 py-2.5 text-left ${value === c.id ? 'border-accent bg-accent-soft' : 'border-line bg-card'}`}
        >
          <span aria-hidden="true" className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${value === c.id ? 'border-accent' : 'border-edge'}`}>
            {value === c.id && <span className="size-2.5 rounded-full bg-accent" />}
          </span>
          <span>
            <span className="block text-sm font-bold">{c.title}</span>
            <span className="block text-xs text-muted">{c.detail}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

/** Type the coach's code, see exactly what they'll be able to see, then agree. Nothing is shared before that. */
export function ConnectCoach({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('')
  const [coach, setCoach] = useState('')
  const [weight, setWeight] = useState<WeightShare | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    work()
      .catch((e) => setError(problemText(e)))
      .finally(() => setBusy(false))
  }
  const problem = error && (
    <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
      {error}
    </p>
  )

  if (coach)
    return (
      <div className="space-y-3">
        <p className="text-title font-extrabold tracking-tight">{coach} wants to be your health coach</p>
        <Ticks title={`${firstName(coach)} will see`} items={SEES} />
        <Card className="p-card">
          <h2 className="mb-2 text-title font-extrabold tracking-tight">What about your weight?</h2>
          <WeightChoice value={weight} onPick={setWeight} />
        </Card>
        <Ticks title={`${firstName(coach)} will be able to`} items={CAN} />
        <p className="text-sm text-muted">{firstName(coach)} can't change what you logged, and sees nothing else. Weight from Health Connect stays on your phone. You can change this or stop sharing at any time in Settings.</p>
        {problem}
        <Button disabled={busy || !weight} onClick={() => run(() => acceptCoach(code, weight!).then(onDone))}>
          {busy ? 'Connecting…' : weight ? 'Agree and connect' : 'First choose about your weight'}
        </Button>
        <Button variant="soft" disabled={busy} onClick={onDone}>
          No thanks
        </Button>
      </div>
    )
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        run(async () => setCoach(await lookAtCode(code)))
      }}
    >
      <label className={labelClass}>
        Coach's code
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="COACH-MAPLE-4821" autoComplete="off" autoCapitalize="characters" className={`${inputClass} mt-1`} />
      </label>
      <p className="text-sm text-muted">Next you'll see what your coach can see. Nothing is shared until you agree.</p>
      {problem}
      <Button type="submit" disabled={busy || code.trim().length < 6}>
        {busy ? 'Checking…' : 'Next'}
      </Button>
    </form>
  )
}

/** Settings: my health coach, or connecting to one; and coaching other people. */
export default function HealthCoachCard({ onChanged }: { onChanged: () => void }) {
  const d = useLiveQuery(async () => (await shared.device.get('main')) ?? null)
  const [connecting, setConnecting] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!d?.token) return null
  const coach = d.healthCoach
  return (
    <Card className="space-y-3 p-card">
      <h2 className="text-title font-extrabold tracking-tight">Health coach</h2>
      {coach ? (
        <>
          <p className="text-sm">
            <b>{coach.name}</b> is your health coach. {firstName(coach.name)} sees your diary and progress, and can set your macros and plan meals.
          </p>
          <div>
            <p className="mb-2 text-sm font-bold">What {firstName(coach.name)} sees of your weight</p>
            <WeightChoice
              value={coach.weight ?? 'all'}
              disabled={busy}
              onPick={(w) => {
                setBusy(true)
                setError('')
                shareWeight(w)
                  .catch((e) => setError(problemText(e)))
                  .finally(() => setBusy(false))
              }}
            />
            {error && !stopping && (
              <p role="alert" className="mt-2 text-sm text-danger">
                {error}
              </p>
            )}
          </div>
          <LinkButton onClick={() => setStopping(true)}>Stop sharing</LinkButton>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">Working with a coach? Type their code, and they can set your macros and follow how you're doing.</p>
          <Button variant="soft" onClick={() => setConnecting(true)}>
            I have a coach's code
          </Button>
        </>
      )}
      <div className="border-t border-line pt-3">
        {!d.clients && <p className="mb-3 text-sm text-muted">Coach other people yourself. Your own diary and macros stay separate and private.</p>}
        <Button variant="soft" onClick={openClients}>
          {d.clients ? 'My clients' : 'Coach someone'}
        </Button>
      </div>
      {connecting && (
        <Sheet title="Connect to a coach" onClose={() => setConnecting(false)}>
          <ConnectCoach
            onDone={() => {
              setConnecting(false)
              onChanged()
            }}
          />
        </Sheet>
      )}
      {stopping && coach && (
        <Sheet title={`Stop sharing with ${firstName(coach.name)}?`} onClose={() => setStopping(false)}>
          <p className="text-sm">{firstName(coach.name)} stops seeing your diary, progress and weight right away. You keep everything, including your macros as they are now.</p>
          {error && <p className="mt-3 text-sm text-danger">{error}</p>}
          <Button
            variant="dangerOutline"
            className="mt-4"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              setError('')
              stopCoach()
                .then(() => {
                  setStopping(false)
                  onChanged()
                })
                .catch((e) => setError(problemText(e)))
                .finally(() => setBusy(false))
            }}
          >
            {busy ? 'Stopping…' : 'Stop sharing'}
          </Button>
        </Sheet>
      )}
    </Card>
  )
}

/** "Macros set by your coach, Alex", under today's numbers. */
export const CoachSetLine = ({ coach, className = '' }: { coach: HealthCoach; className?: string }) => <p className={`text-xs font-bold text-accent ${className}`}>Macros set by your coach, {firstName(coach.name)}</p>

const MEAL_NAME: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }

/** What my coach planned for a day, and which of it I've logged. */
function usePlan(date: string): { coach: HealthCoach; meals: { meal: Meal; items: SavedMealItem[]; done: boolean }[] } | null | undefined {
  return useLiveQuery(async () => {
    const coach = (await shared.device.get('main'))?.healthCoach
    const plan = coach?.plans?.[date]
    if (!coach || !plan) return null
    const logged = new Set((await db.entries.where('date').equals(date).toArray()).map((e) => e.fromPlan))
    return { coach, meals: MEALS.flatMap((meal) => (plan[meal]?.length ? [{ meal, items: plan[meal], done: logged.has(planKey(date, meal)) }] : [])) }
  }, [date])
}

/** The meals my coach planned for this day: log each as it is, or change it first. Hidden when nothing is planned. */
export function PlannedMeals({ date, say }: { date: string; say: (message: string, undo?: () => Promise<void>) => void }) {
  const plan = usePlan(date)
  const [changing, setChanging] = useState<{ meal: Meal; items: SavedMealItem[] } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!plan?.meals.length) return null
  const coach = firstName(plan.coach.name)
  const log = async (meal: Meal, items: SavedMealItem[]) => {
    if (busy) return
    setBusy(true)
    try {
      say(`Logged ${MEAL_NAME[meal].toLowerCase()}`, await logPlanned(meal, items, date))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label="Meal plan" className="rounded-card bg-fast-bg p-card pb-2 text-fast-ink">
      <h2 className="text-title font-extrabold tracking-tight">{date === todayStr() ? `${coach} planned for today` : `${coach} planned for this day`}</h2>
      <ul className="divide-y divide-fast-ring">
        {plan.meals.map(({ meal, items, done }) => {
          const t = sumMacros(items)
          return (
            <li key={meal} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block text-sm font-bold">{MEAL_NAME[meal]}</span>
                {items.map((i, k) => (
                  <span key={k} className="block text-sm break-words">
                    {i.name}, {Math.round(i.grams)} g
                  </span>
                ))}
                <span className="block text-xs text-fast-muted tabular-nums">
                  {t.calories.toLocaleString()} kcal · {Math.round(t.protein)} g protein
                </span>
              </span>
              {done ? (
                <span className="shrink-0 text-sm font-bold">Logged ✓</span>
              ) : (
                <span className="flex shrink-0 flex-col items-center gap-1">
                  <Button size="md" disabled={busy} aria-label={`Log ${MEAL_NAME[meal].toLowerCase()}`} onClick={() => void log(meal, items)}>
                    Log it
                  </Button>
                  <LinkButton className="h-8 px-2" aria-label={`Change and log ${MEAL_NAME[meal].toLowerCase()}`} onClick={() => setChanging({ meal, items })}>
                    Change
                  </LinkButton>
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {changing && (
        <MealLogSheet
          meal={{ name: MEAL_NAME[changing.meal].toLowerCase(), items: changing.items }}
          date={date}
          note={`Change anything to match what you ate. ${coach}'s plan stays the same.`}
          onLog={(items) => logPlanned(changing.meal, items, date)}
          onLogged={say}
          onClose={() => setChanging(null)}
        />
      )}
    </section>
  )
}

/** For someone with a health coach: Log weight, which their coach follows. `line` also says who set the macros. */
export function CoachedRow({ line = false }: { line?: boolean }) {
  const coach = useLiveQuery(async () => (await shared.device.get('main'))?.healthCoach ?? null, [])
  const [weighing, setWeighing] = useState(false)
  const [planOpen, setPlanOpen] = useState(false)
  const { toast, say, hide } = useToast()
  const today = todayStr()
  const plan = usePlan(today)
  if (!coach) return null
  return (
    <>
      {line ? (
        <div className="flex items-center justify-between gap-3">
          {coach.targets ? <CoachSetLine coach={coach} /> : <p className="text-xs text-muted">Your coach: {firstName(coach.name)}</p>}
          <span className="flex shrink-0 gap-4">
            {plan && <LinkButton onClick={() => setPlanOpen(true)}>Meal plan</LinkButton>}
            <LinkButton onClick={() => setWeighing(true)}>Log weight</LinkButton>
          </span>
        </div>
      ) : (
        <Button size="md" variant="soft" className="w-full" onClick={() => setWeighing(true)}>
          Log weight
        </Button>
      )}
      {planOpen && (
        <Sheet title="Today's meal plan" onClose={() => setPlanOpen(false)}>
          <PlannedMeals date={today} say={say} />
        </Sheet>
      )}
      {weighing && <LogWeightSheet onClose={() => setWeighing(false)} say={say} />}
      <Toast
        toast={toast}
        onUndo={(undo) => {
          hide()
          void undo()
        }}
      />
    </>
  )
}

/** For people who coach: their own day, or their clients. Hidden for everyone else. */
export function ClientsSwitch({ clients = false, onMine }: { clients?: boolean; onMine?: () => void }) {
  const count = useLiveQuery(async () => (await shared.device.get('main'))?.clients ?? 0) ?? 0
  if (!count && !clients) return null
  const item = (label: string, on: boolean, go?: () => void) => (
    <button type="button" aria-pressed={on} onClick={on ? undefined : go} className={`h-10 flex-1 rounded-[5px] border text-sm font-bold ${on ? 'border-line bg-card text-ink' : 'border-transparent text-muted'}`}>
      {label}
    </button>
  )
  return (
    <div role="group" aria-label="Me or my clients" className="flex rounded-control bg-soft p-0.5">
      {item('My day', !clients, onMine)}
      {item('My clients', clients, openClients)}
    </div>
  )
}

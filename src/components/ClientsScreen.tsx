import { StatGrid } from './Scale.tsx'
import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Line, type Point } from './Charts.tsx'
import { ClientsSwitch } from './HealthCoach.tsx'
import LoadingWords from './LoadingWords.tsx'
import PlanScreen from './PlanScreen.tsx'
import Sheet from './Sheet.tsx'
import TodaySummary from './TodaySummary.tsx'
import { Button, Card, LinkButton, inputClass, labelClass } from './ui.tsx'
import { ChevronLeftIcon, ChevronRightIcon } from './icons.tsx'
import { WorkerError } from '../services/ai.ts'
import { firstName } from '../services/chat.ts'
import { LB_PER_KG } from '../services/coach.ts'
import { myUnit } from '../services/coachData.ts'
import { inviteClient, inviteWords, listClients, loggedWords, removeClient, seeClient, setClientTargets, type ClientDay, type ClientSummary } from '../services/coaching.ts'
import { dayHeading, formatLongDate, shiftDate, todayStr } from '../services/dates.ts'
import { MEALS, type Macros, type Meal, type SummaryView } from '../services/db.ts'
import { formatTime, timeOfEntry } from '../services/mealTimes.ts'
import { useBackButton } from '../services/native.ts'
import { sumMacros } from '../services/nutrition.ts'
import { problemText } from '../services/problems.ts'
import { refreshMe } from '../services/session.ts'

const n = (v: number): string => Math.round(v).toLocaleString()
const MEAL_LABEL: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' }
const shortDate = (d: string): string => new Date(`${d}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

async function patiently<T>(load: () => Promise<T>): Promise<T> {
  // These only read, so a hiccup on the server is safe to try again before saying anything.
  for (const pause of [700, 2000]) {
    try {
      return await load()
    } catch (e) {
      if (!(e instanceof WorkerError) || e.status < 500 || e.code === 'daily_limit') throw e
      await new Promise((r) => setTimeout(r, pause))
    }
  }
  return load()
}

/** Loads now, and again whenever the app comes back on screen. */
function useLoad<T>(load: () => Promise<T>): { data: T | null; error: string; again: () => Promise<void> } {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const again = useCallback(
    () =>
      patiently(load)
        .then((d) => {
          setData(d)
          setError('')
        })
        .catch((e) => {
          // They stopped sharing: nothing of theirs stays on the screen.
          if (e instanceof WorkerError && e.code === 'not_client') setData(null)
          setError(problemText(e))
        }),
    [load],
  )
  useEffect(() => {
    void again()
    const seen = () => document.visibilityState === 'visible' && void again()
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [again])
  return { data, error, again }
}

export const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{text}</p> : null)

function TryAgain({ again }: { again: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <Button
      variant="soft"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void again().finally(() => setBusy(false))
      }}
    >
      {busy ? 'Trying…' : 'Try again'}
    </Button>
  )
}

export function Meter({ used, target, unit }: { used: number; target?: number; unit: string }) {
  return (
    <div>
      <p className="text-xs text-muted tabular-nums">
        <b className="text-ink">{n(used)}</b>
        {target ? ` of ${n(target)}` : ''} {unit}
      </p>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-soft">
        <div className={`h-full rounded-full ${target && used > target ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${target ? Math.min(100, (used / target) * 100) : 0}%` }} />
      </div>
    </div>
  )
}

/**
 * For health coaches: everyone who shares with me, and one client at a time. It covers the whole app, with the client's
 * name at the top, so a client's day is never mistaken for my own.
 */
export default function ClientsScreen({ onClose }: { onClose: () => void }) {
  const [client, setClient] = useState<Pick<ClientSummary, 'id' | 'name'> | null>(null)
  const back = () => (client ? setClient(null) : onClose())
  useBackButton(back)
  return (
    <div data-clients className="fixed inset-0 z-50 overflow-y-auto bg-page text-ink" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}>
      <div className="mx-auto md:max-w-app">{client ? <ClientScreen key={client.id} client={client} onBack={() => setClient(null)} /> : <ClientList onOpen={setClient} onClose={onClose} />}</div>
    </div>
  )
}

function ClientList({ onOpen, onClose }: { onOpen: (c: ClientSummary) => void; onClose: () => void }) {
  const { data, error, again } = useLoad(listClients)
  const [inviting, setInviting] = useState(false)
  // A new client who agreed since the last sync counts at once.
  const count = data?.length
  useEffect(() => {
    if (count !== undefined) void refreshMe().catch(() => undefined)
  }, [count])
  return (
    <>
      <header className="flex items-center justify-between gap-3 px-page pt-6">
        <h1 className="text-hero font-extrabold tracking-tight">My clients</h1>
        <Button size="md" onClick={() => setInviting(true)}>
          Invite
        </Button>
      </header>
      <div className="space-y-3 px-page pt-4">
        <ClientsSwitch clients onMine={onClose} />
        <Problem text={error} />
        {error && <TryAgain again={again} />}
        {!data && !error && <LoadingWords label="Loading your clients" />}
        {data?.length === 0 && (
          <Card className="space-y-3 p-card">
            <p className="font-bold">No clients yet</p>
            <p className="text-sm text-muted">Send someone a code. Once they agree, you'll see their food, progress and weight here, and can set their macros and plan meals.</p>
            <Button onClick={() => setInviting(true)}>Invite a client</Button>
          </Card>
        )}
        {data?.map((c) => {
          const last = loggedWords(c)
          return (
            <button key={c.id} aria-label={`Open ${c.name}`} onClick={() => onOpen(c)} className="block w-full rounded-card border border-line bg-card p-4 text-left">
              <span className="flex items-center gap-3">
                <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-extrabold text-accent">
                  {c.name
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase())
                    .join('')}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{c.name}</span>
                  <span className={`block text-sm ${last.quiet ? 'font-bold text-warn' : 'text-muted'}`}>{last.text}</span>
                </span>
                <ChevronRightIcon className="size-4 shrink-0 text-muted" />
              </span>
              <span className="mt-3 grid grid-cols-2 gap-4">
                <Meter used={c.eaten.calories} target={c.targets?.calories} unit="kcal" />
                <Meter used={c.eaten.protein} target={c.targets?.protein} unit="g protein" />
              </span>
            </button>
          )
        })}
      </div>
      {inviting && <InviteSheet onClose={() => setInviting(false)} />}
    </>
  )
}

function InviteSheet({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const make = () => {
    setError('')
    setCopied('')
    inviteClient()
      .then(setCode)
      .catch((e) => setError(problemText(e)))
  }
  return (
    <Sheet title="Invite a client" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm">Make a code for one person and send it to them. They sign in with Google, type the code, and see what you'll be able to see before they agree.</p>
        <Problem text={error} />
        {code ? (
          <>
            <div className="rounded-control bg-soft p-3">
              <p aria-label="Client code" className="text-title font-extrabold tracking-wide">
                {code}
              </p>
              <p className="mt-1 text-xs text-muted">Works once, for a week.</p>
            </div>
            <Button
              onClick={() =>
                void navigator.clipboard
                  .writeText(inviteWords(code))
                  .then(() => setCopied('Copied. Paste it into a message to your client.'))
                  .catch(() => setCopied("Couldn't copy. Type the code into a message instead."))
              }
            >
              Copy the invite
            </Button>
            {copied && <p className="text-sm text-muted">{copied}</p>}
            <LinkButton onClick={make}>Make a code for someone else</LinkButton>
          </>
        ) : (
          <Button onClick={make}>Make a code</Button>
        )}
      </div>
    </Sheet>
  )
}

function ClientScreen({ client, onBack }: { client: Pick<ClientSummary, 'id' | 'name'>; onBack: () => void }) {
  const [date, setDate] = useState(todayStr())
  const load = useCallback(() => seeClient(client.id, date), [client.id, date])
  const { data, error, again } = useLoad(load)
  const [view, setView] = useState<SummaryView>('remaining')
  const [open, setOpen] = useState<'macros' | 'plan' | 'stop' | null>(null)
  const [note, setNote] = useState('')
  const first = firstName(client.name) ?? client.name
  const today = todayStr()
  const entries = data?.entries ?? []
  const totals = sumMacros(entries)
  const step = 'flex size-10 items-center justify-center rounded-control border border-edge bg-card text-ink disabled:opacity-40'
  return (
    <>
      <header className="sticky top-0 z-10 border-b border-line bg-card px-page pt-2 pb-3">
        <button onClick={onBack} className="flex h-10 items-center gap-1 text-sm font-bold text-accent">
          <ChevronLeftIcon className="size-4" />
          My clients
        </button>
        <p className="text-xs text-muted">You're viewing a client</p>
        <h1 className="truncate text-stat font-extrabold tracking-tight">{client.name}</h1>
      </header>
      <div className="space-y-3 px-page pt-4">
        <Problem text={error} />
        {error && !data && <TryAgain again={again} />}
        {!data && !error && <LoadingWords label={`Loading ${first}'s day`} />}
        {data && (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <Button onClick={() => setOpen('macros')}>Set macros</Button>
              <Button onClick={() => setOpen('plan')}>Plan meals</Button>
            </div>
            {note && <p role="status" className="text-sm font-medium text-brand">{note}</p>}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-bold">{date === today ? 'Today' : dayHeading(date).replace('.', '')}</p>
                <p className="text-xs text-muted">{formatLongDate(date)}</p>
              </div>
              <div className="flex gap-2">
                <button aria-label="Previous day" className={step} onClick={() => setDate(shiftDate(date, -1))}>
                  <ChevronLeftIcon />
                </button>
                <button aria-label="Next day" className={step} disabled={date >= today} onClick={() => setDate(shiftDate(date, 1))}>
                  <ChevronRightIcon />
                </button>
              </div>
            </div>
            {data.targets ? (
              <TodaySummary
                totals={totals}
                targets={data.targets}
                view={view}
                onView={setView}
                coachLine={<p className="mt-3 border-t border-line pt-3 text-xs text-muted">{data.setByCoach ? 'These are the macros you set.' : `${first}'s own macros. You haven't set any yet.`}</p>}
              />
            ) : (
              <Card className="p-card">
                <p className="text-sm text-muted">{first} has no macros yet. Set some to see how each day compares.</p>
              </Card>
            )}
            <Card className="p-card">
              <h2 className="text-title font-extrabold tracking-tight">What {first} ate</h2>
              {entries.length === 0 && <p className="mt-1 text-sm text-muted">Nothing logged {date === today ? 'yet today' : 'this day'}.</p>}
              <ul className="divide-y divide-line">
                {MEALS.flatMap((meal) => entries.filter((e) => e.meal === meal).sort((a, b) => timeOfEntry(a).localeCompare(timeOfEntry(b)))).map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-sm font-bold break-words">{e.name}</span>
                      <span className="block text-xs text-muted">
                        {MEAL_LABEL[e.meal]}, {formatTime(timeOfEntry(e))} · {n(e.grams)} g{e.planned ? ' · from your plan' : ''}
                      </span>
                      <span className="block text-xs text-muted">
                        {n(e.protein)} g protein · {n(e.carbs)} g carbs · {n(e.fat)} g fat
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-bold tabular-nums">{n(e.calories)} kcal</span>
                  </li>
                ))}
              </ul>
            </Card>
            <WeekCard data={data} first={first} />
            <WeightCard data={data} first={first} />
            <div className="pt-2 text-center">
              <LinkButton className="text-danger!" onClick={() => setOpen('stop')}>
                Stop coaching {first}
              </LinkButton>
            </div>
          </>
        )}
      </div>
      {open === 'macros' && data && (
        <MacrosSheet
          data={data}
          first={first}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null)
            setNote(`Saved. ${first} sees the new macros next time their app is open and online.`)
            void again()
          }}
        />
      )}
      {open === 'plan' && data && <PlanScreen client={client} targets={data.targets} onClose={() => setOpen(null)} />}
      {open === 'stop' && <StopSheet id={client.id} first={first} onClose={() => setOpen(null)} onDone={onBack} />}
    </>
  )
}

/** The 7 full days before today. */
function weekBefore(data: ClientDay): { logged: ClientDay['days']; average: Macros | null } {
  const today = todayStr()
  const from = shiftDate(today, -7)
  const logged = data.days.filter((d) => d.date >= from && d.date < today)
  const avg = (k: keyof Macros) => logged.reduce((sum, d) => sum + d[k], 0) / logged.length
  return { logged, average: logged.length ? { calories: avg('calories'), protein: avg('protein'), carbs: avg('carbs'), fat: avg('fat') } : null }
}

function WeekCard({ data, first }: { data: ClientDay; first: string }) {
  const { logged, average } = weekBefore(data)
  return (
    <Card className="p-card">
      <h2 className="text-title font-extrabold tracking-tight">Last 7 days</h2>
      <p className="text-sm text-muted">{average ? `Daily average. ${first} logged ${logged.length} of 7 days.` : `${first} logged nothing in the 7 days before today.`}</p>
      {average && (
        <div className="mt-3 grid grid-cols-2 gap-4">
          <Meter used={average.calories} target={data.targets?.calories} unit="kcal" />
          <Meter used={average.protein} target={data.targets?.protein} unit="g protein" />
          <Meter used={average.carbs} target={data.targets?.carbs} unit="g carbs" />
          <Meter used={average.fat} target={data.targets?.fat} unit="g fat" />
        </div>
      )}
    </Card>
  )
}

function WeightCard({ data, first }: { data: ClientDay; first: string }) {
  const unit = useLiveQuery(() => myUnit(), []) ?? 'lb'
  // One point a day: that day's last weigh-in.
  const byDay = new Map(data.weights.map((w) => [w.date, w.kg]))
  const points: Point[] = [...byDay].map(([d, kg]) => ({ label: shortDate(d), value: Math.round((unit === 'kg' ? kg : kg * LB_PER_KG) * 10) / 10 }))
  const start = points[0]?.value ?? 0
  const now = points.at(-1)?.value ?? 0
  const change = Math.round((now - start) * 10) / 10
  const hidden = data.weightShare === 'change'
  const body = [...data.weights].reverse().find((w) => w.stats)
  const moved = change === 0 ? 'No change' : `${change < 0 ? 'Down' : 'Up'} ${Math.abs(change)} ${unit}`
  if (data.weightShare === 'none')
    return (
      <Card className="p-card">
        <h2 className="text-title font-extrabold tracking-tight">Weight</h2>
        <p className="text-sm text-muted">{first} chose not to share their weight.</p>
      </Card>
    )
  return (
    <Card className="p-card">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-title font-extrabold tracking-tight">{hidden ? 'Weight change' : 'Weight'}</h2>
        {points.length > 0 && !hidden && (
          <p className="text-sm font-bold tabular-nums">
            {now} {unit}
          </p>
        )}
      </div>
      <p className="mb-2 text-sm text-muted">
        {!points.length
          ? `${first} hasn't typed in a weight in the last 90 days. They can add one with Log weight, on Today.`
          : points.length === 1
            ? `Weighed in on ${points[0].label}.${hidden ? ' The change shows after the next weigh-in.' : ''}`
            : `${moved} since ${points[0].label}.${hidden ? ` ${first} shares only the change.` : ''}`}
      </p>
      {points.length > 1 && <Line points={points} unit={unit} name={hidden ? `${first}'s weight change` : `${first}'s weight`} fromZero={false} />}
      {data.weightShare === 'body' &&
        (body?.stats ? (
          <div className="mt-3">
            <p className="mb-2 text-sm font-bold">Body stats, {shortDate(body.date)}</p>
            <StatGrid s={body.stats} unit={unit} />
            <p className="mt-2 text-xs text-muted">Estimates from {first}'s scale, not medical results.</p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">No body stats yet. They show after {first} weighs in barefoot with a Bluetooth scale and fills in their height, age and sex.</p>
        ))}
    </Card>
  )
}

const FIELDS = [
  { key: 'calories', label: 'Calories' },
  { key: 'protein', label: 'Protein (g)' },
  { key: 'carbs', label: 'Carbs (g)' },
  { key: 'fat', label: 'Fat (g)' },
] as const

function MacrosSheet({ data, first, onClose, onSaved }: { data: ClientDay; first: string; onClose: () => void; onSaved: () => void }) {
  const [t, setT] = useState(() => Object.fromEntries(FIELDS.map(({ key }) => [key, data.targets ? String(Math.round(data.targets[key])) : ''])) as Record<keyof Macros, string>)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const v = { calories: Number(t.calories), protein: Number(t.protein), carbs: Number(t.carbs), fat: Number(t.fat) }
  const ready = FIELDS.every(({ key }) => t[key].trim() !== '' && v[key] >= 0)
  const adds = Math.round(v.protein * 4 + v.carbs * 4 + v.fat * 9)
  const { average } = weekBefore(data)
  const save = () => {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    setClientTargets(data.id, v)
      .then(onSaved)
      .catch((e) => setError(problemText(e)))
      .finally(() => setBusy(false))
  }
  return (
    <Sheet title={`Macros for ${first}`} onClose={onClose} onEnter={save}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          {FIELDS.map(({ key, label }) => (
            <label key={key} className={labelClass}>
              {label}
              <input type="number" inputMode="numeric" min="0" value={t[key]} onChange={(e) => setT((prev) => ({ ...prev, [key]: e.target.value }))} className={`${inputClass} mt-1`} />
            </label>
          ))}
        </div>
        {ready && Math.abs(adds - v.calories) > Math.max(50, v.calories * 0.05) && (
          <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
            This protein, carbs and fat add up to {n(adds)} calories, not {n(v.calories)}.
          </p>
        )}
        {ready && v.calories >= 800 && v.calories < 1200 && <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">That's under 1,200 calories a day, which is very low for most adults.</p>}
        {average && (
          <p className="text-sm text-muted">
            {first} averaged {n(average.calories)} calories and {n(average.protein)} g protein over the last week.
          </p>
        )}
        <Problem text={error} />
        <Button disabled={!ready || busy} onClick={save}>
          {busy ? 'Saving…' : `Save for ${first}`}
        </Button>
      </div>
    </Sheet>
  )
}

function StopSheet({ id, first, onClose, onDone }: { id: string; first: string; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <Sheet title={`Stop coaching ${first}?`} onClose={onClose}>
      <p className="mb-3 text-sm">You'll stop seeing {first}'s diary, progress and weight. {first} keeps everything, including the macros you set, but your meal plans are removed. To start again, they'd need a new code.</p>
      <Problem text={error} />
      <Button
        variant="dangerOutline"
        className="mt-1"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          removeClient(id)
            .then(onDone)
            .catch((e) => {
              setError(problemText(e))
              setBusy(false)
            })
        }}
      >
        {busy ? 'Stopping…' : `Stop coaching ${first}`}
      </Button>
    </Sheet>
  )
}

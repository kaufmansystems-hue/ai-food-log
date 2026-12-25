/*
 * The coach's screens: Set up your coach, the weekly check-in, Past check-ins, This week's calories and How much can I have?,
 * plus the small pieces it adds to Settings, Today, Progress and a food's amount box.
 * The coach is a formula in the app (services/coach.ts), never the AI.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import NameSearch from './NameSearch.tsx'
import { Switch } from './FastRing.tsx'
import { BodyPanel, ScaleWeighIn, bodyLine } from './Scale.tsx'
import { Toast, useToast } from './Toast.tsx'
import { Button, Card, LinkButton, inputClass, labelClass } from './ui.tsx'
import { ChevronRightIcon } from './icons.tsx'
import { DEFAULT_SETTINGS, db, getSettings, saveSettings, type CoachActivity, type CoachGoal, type CoachSex, type CoachStyle, type Food, type Settings, type TypedWeight } from '../services/db.ts'
import { whoSeesWeight } from '../services/coaching.ts'
import { todayStr } from '../services/dates.ts'
import { logFood } from '../services/foods.ts'
import { mealForNow, nowTime } from '../services/mealTimes.ts'
import { sizesOf, sizeCount } from '../services/sizes.ts'
import { leftOf } from '../services/nutrition.ts'
import {
  ACTIVITY,
  FIT_KEYS,
  GOALS,
  PACES,
  STYLES,
  WEEKDAYS,
  canMove,
  checkInDue,
  daysToCheckIn,
  fitAmount,
  fitsLine,
  floorFor,
  goalLabel,
  inUnit,
  trendDays,
  weekBudget,
  weeklyRate,
  type BudgetDay,
  type CheckInResult,
  type FitKey,
  type LoggedAnswer,
  type Targets,
} from '../services/coach.ts'
import {
  budgetInput,
  changeCoach,
  coachWeights,
  deleteWeight,
  finishCheckIn,
  lastCheckIn,
  latestKg,
  logWeight,
  myUnit,
  pastCheckIns,
  prepareCheckIn,
  saveWeekPlan,
  startCoach,
  startFor,
  stopCoach,
  switchGoal,
  targetsOf,
  todayTargets,
  typedWeights,
  weekPlan,
} from '../services/coachData.ts'
import { scaleInApp, scaleNeedsUpdate } from '../services/scale.ts'
import { openCoach, type CoachView } from '../services/coachNav.ts'

type Say = (message: string, undo?: () => Promise<void>) => void

const n = (v: number): string => Math.round(v).toLocaleString('en-US')
const atNoon = (date: string) => new Date(`${date}T12:00:00`)
const dayWords = (date: string) => atNoon(date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')
const signed = (v: number, unit = ''): string => (v === 0 ? 'same' : `${v > 0 ? '+' : '−'}${Math.abs(Math.round(v))}${unit}`)

function Back({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <LinkButton onClick={onClick} aria-label={`Back to ${label.replace('‹ ', '')}`}>
      ‹ {label}
    </LinkButton>
  )
}

function Page({ back, onBack, eyebrow, title, intro, children }: { back: string; onBack: () => void; eyebrow?: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <div className="space-y-3 px-page pt-5 pb-4 desk:max-w-2xl">
      <Back label={back} onClick={onBack} />
      <div>
        {eyebrow && <p className="text-eyebrow font-bold tracking-wider text-muted uppercase">{eyebrow}</p>}
        <h1 className="text-hero font-extrabold tracking-tight">{title}</h1>
        {intro && <p className="mt-1 text-sm text-muted">{intro}</p>}
      </div>
      {children}
    </div>
  )
}

function Choice<T extends string | number>({ label, options, value, onPick }: { label: string; options: { id: T; label: string }[]; value: T | undefined; onPick: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={String(o.id)} type="button" aria-pressed={value === o.id} onClick={() => onPick(o.id)} className={`rounded-full border px-3.5 py-2 text-sm ${value === o.id ? 'border-brand bg-soft font-bold' : 'border-line bg-card'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function TargetsGrid({ t, before }: { t: Targets; before?: Targets }) {
  const items: [string, number, string, keyof Targets][] = [
    ['Calories', t.calories, '', 'calories'],
    ['Protein', t.protein, ' g', 'protein'],
    ['Carbs', t.carbs, ' g', 'carbs'],
    ['Fat', t.fat, ' g', 'fat'],
  ]
  return (
    <div className="grid grid-cols-4 gap-2" aria-label="Targets">
      {items.map(([label, v, unit, key]) => (
        <div key={label} className="rounded-xl bg-page p-2.5" data-target={key}>
          <p className="text-xs text-muted">{label}</p>
          <p className="text-lg leading-tight font-extrabold tabular-nums">
            {n(v)}
            {unit}
          </p>
          {before && <p className={`text-xs font-bold ${v === before[key] ? 'text-muted' : 'text-brand'}`}>{signed(v - before[key])}</p>}
        </div>
      ))}
    </div>
  )
}

// ---------- The screen switcher ----------

export default function CoachScreen({ view, onView, onBack }: { view: CoachView; onView: (v: CoachView) => void; onBack: () => void }) {
  const settings = useLiveQuery(getSettings) ?? DEFAULT_SETTINGS
  const { toast, say, hide } = useToast()
  /** Past check-ins opened from the check-in go back to it; from Settings, back to Settings. */
  const [fromCheckIn, setFromCheckIn] = useState(false)
  useEffect(() => {
    document.querySelector('main')?.scrollTo(0, 0)
    if (view !== 'history') setFromCheckIn(view === 'checkin')
  }, [view])
  const undo = (run: () => Promise<void>) => {
    hide()
    run().catch(() => say("Couldn't undo that"))
  }
  let body: ReactNode
  if (view === 'setup') body = <Setup settings={settings} onBack={onBack} say={say} />
  else if (view === 'checkin') body = <CheckIn settings={settings} onBack={onBack} onHistory={() => onView('history')} say={say} />
  else if (view === 'history') body = <History back={fromCheckIn ? 'Check-in' : 'Settings'} onBack={fromCheckIn ? () => onView('checkin') : onBack} />
  else if (view === 'budget') body = <BudgetScreen settings={settings} onBack={onBack} />
  else body = <Solver settings={settings} start={view.solver} onBack={onBack} say={say} />
  return (
    <div>
      {body}
      <Toast toast={toast} onUndo={undo} />
    </div>
  )
}

// ---------- Set up your coach ----------

const IN_PER_CM = 1 / 2.54

function Setup({ settings, onBack, say }: { settings: Settings; onBack: () => void; say: Say }) {
  const had = settings.coach
  const [goal, setGoal] = useState<CoachGoal>(had?.goal ?? 'lose')
  const [pace, setPace] = useState<number>(had?.pace || 1)
  const [unit, setUnit] = useState<'lb' | 'kg'>('lb')
  const [cm, setCm] = useState(had ? String(had.heightCm) : '')
  const [ft, setFt] = useState(had ? String(Math.floor((had.heightCm * IN_PER_CM) / 12)) : '')
  const [inch, setInch] = useState(had ? String(Math.round(had.heightCm * IN_PER_CM) % 12) : '')
  const [age, setAge] = useState(had ? String(had.age) : '')
  const [sex, setSex] = useState<CoachSex | undefined>(had?.sex)
  const [activity, setActivity] = useState<CoachActivity>(had?.activity ?? 'walking')
  const [style, setStyle] = useState<CoachStyle>(had?.style ?? 'balanced')
  const [checkInDay, setCheckInDay] = useState(had?.checkInDay ?? 0)
  const [typed, setTyped] = useState('')
  const known = useLiveQuery(async () => ({ kg: await latestKg(), source: (await coachWeights(365)).source }), [])
  useEffect(() => void myUnit(settings).then(setUnit), [settings.weightUnit])

  const heightCm = unit === 'kg' ? Number(cm) : (Number(ft) * 12 + Number(inch || 0)) * 2.54
  const kg = known?.kg ?? (Number(typed) > 0 ? (unit === 'kg' ? Number(typed) : Number(typed) / 2.20462) : undefined)
  const paces = PACES[goal]
  const usePace = paces.length ? (paces.some((p) => p.pace === pace) ? pace : paces[1]?.pace ?? paces[0].pace) : 0
  const answers = { goal, pace: usePace, sex: sex!, heightCm: Math.round(heightCm), age: Number(age), activity, style }
  const ready = !!sex && heightCm > 100 && heightCm < 250 && Number(age) >= 13 && Number(age) < 110 && !!kg && kg > 25
  const start = useLiveQuery(async () => (ready ? startFor(answers, kg!) : null), [JSON.stringify(answers), kg, ready])

  const save = async () => {
    if (!start || !sex) return
    if (!known?.kg && Number(typed) > 0) await logWeight(Number(typed), unit)
    await saveSettings({ weightUnit: unit })
    const c = { ...answers, checkInDay, fastDays: had?.fastDays ?? 'out', keepProtein: had?.keepProtein ?? true }
    if (had?.on) await changeCoach({ ...had, ...c }, start.targets)
    else await startCoach(c, start.targets)
    say(had?.on ? 'Coach updated' : 'Your coach is on')
    onBack()
  }

  return (
    <Page back="Settings" onBack={onBack} title={had?.on ? 'Change your coach' : 'Set up your coach'} intro="A few questions, then the app works out your starting targets and checks in once a week.">
      <Card className="space-y-3 p-4">
        <h2 className="font-extrabold">Your goal</h2>
        <Choice label="Your goal" options={GOALS} value={goal} onPick={setGoal} />
        <p className="text-xs text-muted">"Eat more again" slowly raises calories after a diet (a reverse diet).</p>
        {paces.length > 0 && (
          <>
            <h3 className="pt-1 text-sm font-bold">How fast?</h3>
            <Choice label="How fast?" options={paces.map((p) => ({ id: p.pace, label: `${p.label} ${p.pace} lb/wk` }))} value={usePace} onPick={setPace} />
          </>
        )}
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="font-extrabold">About you</h2>
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-muted">Units</span>
          <Choice label="Units" options={[{ id: 'lb', label: 'lb, ft' }, { id: 'kg', label: 'kg, cm' }]} value={unit} onPick={(u) => setUnit(u as 'lb' | 'kg')} />
        </div>
        {unit === 'kg' ? (
          <label className={labelClass}>
            Height (cm)
            <input type="number" inputMode="numeric" value={cm} onChange={(e) => setCm(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Height (ft)
              <input type="number" inputMode="numeric" value={ft} onChange={(e) => setFt(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <label className={labelClass}>
              Height (in)
              <input type="number" inputMode="numeric" value={inch} onChange={(e) => setInch(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
          </div>
        )}
        <label className={labelClass}>
          Age
          <input type="number" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <p className="text-xs font-medium text-muted">Sex</p>
        <Choice label="Sex" options={[{ id: 'male', label: 'Male' }, { id: 'female', label: 'Female' }]} value={sex} onPick={(v) => setSex(v as CoachSex)} />
        <p className="text-xs font-medium text-muted">How active</p>
        <Choice label="How active" options={ACTIVITY} value={activity} onPick={setActivity} />
        {known?.kg ? (
          <p className="text-sm text-muted">
            Weight: {inUnit(known.kg, unit)} {unit}, {known.source === 'health' ? 'from Health Connect' : 'your newest weigh-in'}.
          </p>
        ) : (
          <label className={labelClass}>
            Your weight ({unit})
            <input type="number" inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
        )}
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="font-extrabold">How you like to eat</h2>
        <Choice label="How you like to eat" options={STYLES} value={style} onPick={setStyle} />
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="font-extrabold">Check-in day</h2>
        <Choice label="Check-in day" options={WEEKDAYS.map((d, i) => ({ id: i, label: d.slice(0, 3) }))} value={checkInDay} onPick={setCheckInDay} />
      </Card>
      {start ? (
        <Card className="space-y-3 border-accent! p-4">
          <p className="text-eyebrow font-bold tracking-wider text-muted uppercase">Your starting targets</p>
          <p aria-label="Starting calories" className="text-display font-extrabold tracking-tight tabular-nums">
            {n(start.targets.calories)} <span className="text-base font-bold text-muted">calories</span>
          </p>
          <TargetsGrid t={start.targets} />
          {start.capped && <p className="rounded-control bg-soft px-3 py-2 text-sm">Slowed to 1% of your body weight a week, the fastest the coach goes.</p>}
          {start.atFloor && (
            <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
              That's {n(floorFor(sex!))} calories, the lowest the coach will set. Think about "Stay the same" or "Eat more again" instead.
            </p>
          )}
          <p className="text-sm text-muted">An estimate to start. After a few weekly check-ins the coach learns what your body actually burns.</p>
          <Button onClick={() => void save()}>{had?.on ? 'Save changes' : 'Start coaching'}</Button>
        </Card>
      ) : (
        <p className="text-sm text-muted">Fill in the questions above to see your starting targets.</p>
      )}
      {had?.on ? (
        <Button
          variant="outline"
          onClick={() =>
            void stopCoach(settings).then(() => {
              say('Coach off. Your targets and past check-ins are kept.')
              onBack()
            })
          }
        >
          Turn the coach off
        </Button>
      ) : (
        <p className="text-center text-sm text-muted">
          Prefer your own numbers? <LinkButton onClick={onBack}>Keep typing targets in yourself</LinkButton>
        </p>
      )}
    </Page>
  )
}

// ---------- Weight ----------

/** Type in a weight or get it from my Bluetooth scale, and see or remove recent ones. */
export function LogWeightSheet({ onClose, say }: { onClose: () => void; say: Say }) {
  const settings = useLiveQuery(getSettings)
  const [unit, setUnit] = useState<'lb' | 'kg'>('lb')
  const [value, setValue] = useState('')
  const recent = useLiveQuery(() => typedWeights(Date.now() - 60 * 86_400_000), []) ?? []
  useEffect(() => void myUnit(settings ?? undefined).then(setUnit), [settings?.weightUnit])
  const [onScale, setOnScale] = useState(false)
  const ok = Number(value) > 20 && Number(value) < 700
  if (onScale)
    return (
      <Sheet title="Weigh with my scale" onClose={onClose}>
        <ScaleWeighIn unit={unit} say={say} onSaved={onClose} onType={() => setOnScale(false)} />
      </Sheet>
    )
  return (
    <Sheet title="Log weight" onClose={onClose} onEnter={ok ? () => void save() : undefined}>
      <div className="space-y-3">
        {scaleInApp() && (
          <Button variant="soft" className="w-full" onClick={() => setOnScale(true)}>
            Weigh with my scale
          </Button>
        )}
        <div className="flex items-end gap-2">
          <label className={`${labelClass} flex-1`}>
            Weight ({unit})
            <input type="number" inputMode="decimal" autoFocus={!scaleInApp()} value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
          <Choice
            label="Weight unit"
            options={[
              { id: 'lb', label: 'lb' },
              { id: 'kg', label: 'kg' },
            ]}
            value={unit}
            onPick={(u) => {
              setUnit(u as 'lb' | 'kg')
              void saveSettings({ weightUnit: u as 'lb' | 'kg' })
            }}
          />
        </div>
        <p className="text-xs text-muted">{whoSeesWeight(settings?.healthCoach)}</p>
        <Button disabled={!ok} onClick={() => void save()}>
          Save weight
        </Button>
        {scaleNeedsUpdate() && <p className="text-xs text-muted">Have an Etekcity ESF-551 scale? Reading it by Bluetooth needs the next app update.</p>}
        {recent.length > 0 && (
          <ul aria-label="Recent weights" className="divide-y divide-line">
            {[...recent].reverse().slice(0, 8).map((w) => (
              <WeightRow key={w.id} w={w} unit={unit} settings={settings ?? DEFAULT_SETTINGS} say={say} />
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  )
  async function save() {
    const back = await logWeight(Number(value), unit)
    say(`Weight saved: ${value} ${unit}`, back)
    onClose()
  }
}

function WeightRow({ w, unit, settings, say }: { w: TypedWeight; unit: 'lb' | 'kg'; settings: Settings; say: Say }) {
  const [open, setOpen] = useState(false)
  const line = bodyLine(w.kg, w.ohms, settings)
  return (
    <li className="py-2.5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span>
          {dayWords(w.date)} · <b className="tabular-nums">{inUnit(w.kg, unit)} {unit}</b>
          {line && <span className="block text-xs text-muted">{line}</span>}
        </span>
        <span className="flex shrink-0 gap-4">
          {w.ohms && (
            <LinkButton aria-expanded={open} aria-label={`${dayWords(w.date)} body stats`} onClick={() => setOpen(!open)}>
              {open ? 'Hide' : 'Body stats'}
            </LinkButton>
          )}
          <LinkButton className="text-danger!" aria-label={`Remove ${dayWords(w.date)} weight`} onClick={() => void deleteWeight(w).then((back) => say('Weight removed', back))}>
            Remove
          </LinkButton>
        </span>
      </div>
      {open && w.ohms && (
        <div className="mt-2.5">
          <BodyPanel kg={w.kg} ohms={w.ohms} unit={unit} settings={settings} />
        </div>
      )}
    </li>
  )
}

// ---------- The weekly check-in ----------

function CheckIn({ settings, onBack, onHistory, say }: { settings: Settings; onBack: () => void; onHistory: () => void; say: Say }) {
  const [answer, setAnswer] = useState<LoggedAnswer | null>(null)
  const [weighing, setWeighing] = useState(false)
  const unit = useLiveQuery(() => myUnit(settings), [settings.weightUnit]) ?? 'lb'
  const typedCount = useLiveQuery(() => db.weights.count(), [])
  const data = useLiveQuery(() => (settings.coach ? prepareCheckIn(answer ?? 'all', settings) : null), [answer, JSON.stringify(settings), typedCount])
  if (!settings.coach) return null
  if (!data) return null
  const { result, source, weights } = data
  const today = todayStr()
  const done = async (use: boolean) => {
    await finishCheckIn(result, use, settings)
    say(use && result.changed ? 'New targets saved' : 'Check-in saved')
    onBack()
  }
  return (
    <Page back="Back" onBack={onBack} eyebrow={`Weekly check-in · ${dayWords(today)}`} title="How did the week go?">
      <Card className="space-y-3 p-4">
        <h2 className="font-extrabold">Did you log everything you ate?</h2>
        <Choice
          label="Did you log everything you ate?"
          options={[
            { id: 'all', label: 'Every day' },
            { id: 'most', label: 'Most days' },
            { id: 'few', label: 'Not really' },
          ]}
          value={answer ?? undefined}
          onPick={(a) => setAnswer(a as LoggedAnswer)}
        />
        <p className="text-sm text-muted">The app saw food logged on {result.logged} of 7 days.</p>
      </Card>
      <TrendCard settings={settings} result={result} weights={weights} source={source} unit={unit} onWeigh={() => setWeighing(true)} />
      {answer ? (
        <Card className="space-y-3 p-4">
          <p className="text-eyebrow font-bold tracking-wider text-muted uppercase">The coach says</p>
          <h2 className="text-title font-extrabold tracking-tight">{result.headline}</h2>
          <p className="text-sm">{result.why}</p>
          <TargetsGrid t={result.targets} before={targetsOf(settings)} />
          {result.changed ? (
            <>
              <Button onClick={() => void done(true)}>Use my new targets</Button>
              <Button variant="outline" onClick={() => void done(false)}>
                Keep my targets this week
              </Button>
            </>
          ) : (
            <Button onClick={() => void done(false)}>OK</Button>
          )}
          {result.atFloor && (
            <div className="grid grid-cols-2 gap-2">
              <Button size="md" variant="soft" onClick={() => void switchGoal('maintain', settings).then(() => say('Goal: Stay the same'))}>
                Stay the same
              </Button>
              <Button size="md" variant="soft" onClick={() => void switchGoal('reverse', settings).then(() => say('Goal: Eat more again'))}>
                Eat more again
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <p className="text-sm text-muted">Answer the question above to see what the coach says.</p>
      )}
      <p className="text-xs text-muted">
        {source === 'health' || source === 'both' ? 'Your weight is read from Health Connect for this check-in only. It is never saved or synced. ' : ''}
        {source === 'typed' || source === 'both' ? 'Weights you type in stay private to you, like your diary.' : ''}
      </p>
      <Card className="px-4 py-1">
        <button onClick={onHistory} className="flex w-full items-center justify-between py-3.5 text-left font-bold">
          See past check-ins
          <ChevronRightIcon className="size-5 text-muted" />
        </button>
      </Card>
      {weighing && <LogWeightSheet onClose={() => setWeighing(false)} say={say} />}
    </Page>
  )
}

/** 4 weeks of weigh-in dots, the smooth trend, and the goal pace as a dashed line. */
function TrendCard({ settings, result, weights, source, unit, onWeigh }: { settings: Settings; result: CheckInResult; weights: { at: number; kg: number }[]; source: string; unit: 'lb' | 'kg'; onWeigh: () => void }) {
  const today = todayStr()
  const c = settings.coach!
  const goalRate = c.goal === 'lose' ? -c.pace : c.goal === 'gain' ? c.pace : 0
  const days = trendDays(weights, today).slice(-28)
  const rate = result.rate ?? (days.length > 1 ? weeklyRate(days) : null)
  const shown = (lb: number) => (unit === 'kg' ? `${(Math.abs(lb) / 2.20462).toFixed(1)} kg` : `${Math.abs(lb).toFixed(1)} lb`)
  const W = 320
  const H = 130
  let chart: ReactNode = null
  if (days.length > 1) {
    const vals = days.flatMap((d) => [d.trend, d.kg ?? d.trend])
    const first = days[0].trend
    const goalEnd = first + ((goalRate / 2.20462) * (days.length - 1)) / 7
    vals.push(goalEnd)
    const lo = Math.min(...vals) - 0.3
    const hi = Math.max(...vals) + 0.3
    const x = (i: number) => 8 + (i / (days.length - 1)) * (W - 16)
    const y = (v: number) => 8 + ((hi - v) / (hi - lo)) * (H - 16)
    chart = (
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Weight trend over ${days.length} days`}>
        <line x1={x(0)} y1={y(first)} x2={x(days.length - 1)} y2={y(goalEnd)} stroke="var(--color-muted)" strokeWidth="1.5" strokeDasharray="5 4" />
        {days.map((d, i) => (d.kg !== undefined ? <circle key={d.date} cx={x(i)} cy={y(d.kg)} r="2.6" fill="var(--color-chart-pale)" /> : null))}
        <polyline fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinejoin="round" points={days.map((d, i) => `${x(i)},${y(d.trend)}`).join(' ')} />
      </svg>
    )
  }
  return (
    <Card className="space-y-2.5 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-extrabold">Weight trend</h2>
        <span className="text-xs text-muted">{source === 'health' ? 'from Health Connect' : source === 'both' ? 'Health Connect and typed' : source === 'typed' ? 'from your weigh-ins' : ''} · 4 weeks</span>
      </div>
      {weights.length ? (
        <>
          {chart}
          <div className="flex gap-4 text-xs text-muted">
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-accent" /> Your trend
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed border-muted" /> Your goal pace
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-page p-2.5">
              <p className="text-xs text-muted">{rate === null ? 'Trend' : rate < 0 ? 'Losing' : 'Gaining'}</p>
              <p className="font-extrabold">{rate === null ? 'Not enough yet' : `${shown(rate)} a week`}</p>
            </div>
            <div className="rounded-xl bg-page p-2.5">
              <p className="text-xs text-muted">Your goal</p>
              <p className="font-extrabold">{goalRate === 0 ? goalLabel(c.goal) : `${shown(goalRate)} a week`}</p>
            </div>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted">No weights on this device yet. Tap Log weight to add one now and then, or connect Health Connect on your phone (Settings).</p>
      )}
      {result.avgEaten !== null && (
        <p className="text-sm">
          Average eaten: {n(result.avgEaten)} calories a day (target {n(settings.calories)})
        </p>
      )}
      <Button size="md" variant="soft" className="w-full" onClick={onWeigh}>
        Log weight
      </Button>
    </Card>
  )
}

// ---------- Past check-ins ----------

function History({ back, onBack }: { back: string; onBack: () => void }) {
  const list = useLiveQuery(pastCheckIns) ?? []
  const burn = useLiveQuery(async () => (await prepareCheckIn('all')).result.burn, [])
  return (
    <Page back={back} onBack={onBack} title="Past check-ins" intro="Every change the coach made, and why.">
      <Card className="bg-soft! p-4">
        <p className="text-sm font-bold">Your body burns about</p>
        <p aria-label="Your body burns about" className="text-display font-extrabold tracking-tight tabular-nums">
          {burn ? `${n(burn)} a day` : '—'}
        </p>
        <p className="text-xs text-muted">{burn ? 'Worked out on this phone from your trend and logs. Not saved.' : 'Needs two weeks of weigh-ins and logging. Worked out on this phone, never saved.'}</p>
      </Card>
      <ul aria-label="Past check-ins" className="space-y-2.5">
        {list.map((c) => (
          <li key={c.id}>
            <Card className="space-y-1.5 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">{dayWords(c.date)}</span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${c.change < 0 ? 'bg-soft text-brand' : c.change > 0 ? 'bg-warn-soft text-warn' : 'bg-page text-muted'}`}>
                  {c.started ? 'Started' : c.change ? `${signed(c.change)} cal` : 'No change'}
                </span>
              </div>
              <p className="text-sm">{c.reason}</p>
              <p className="text-xs text-muted">
                Targets after: {n(c.after.calories)} · P {c.after.protein} · C {c.after.carbs} · F {c.after.fat}
              </p>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">History keeps the changes and reasons only, never your weight.</p>
    </Page>
  )
}

// ---------- This week's calories ----------

const BAR: Record<BudgetDay['kind'], string> = { done: 'bg-chart-pale', plan: 'bg-accent', big: 'bg-chart-carbs', small: 'bg-accent', fast: 'bg-line' }

function BudgetScreen({ settings, onBack }: { settings: Settings; onBack: () => void }) {
  const today = todayStr()
  const input = useLiveQuery(() => budgetInput(settings, today), [JSON.stringify(settings), today])
  const plan = useLiveQuery(async () => (input ? weekPlan(input.start) : undefined), [input?.start])
  const [picked, setPicked] = useState<string | null>(null)
  if (!input) return null
  const b = weekBudget(input)
  const upcoming = b.days.filter((d) => d.kind !== 'done' && d.kind !== 'fast')
  const sel = upcoming.find((d) => d.date === picked) ?? upcoming.find((d) => d.extra) ?? upcoming.at(-1)
  const max = Math.max(...b.days.map((d) => d.calories), 1)
  const move = (date: string, by: number) => {
    if (!canMove(input, date, by)) return
    void saveWeekPlan(input.start, { ...(plan?.extra ?? {}), ...input.extra, [date]: (input.extra[date] ?? 0) + by })
  }
  const coach = settings.coach!
  const cannotUp = sel ? !canMove(input, sel.date, 100) : true
  return (
    <Page back="Today" onBack={onBack} title="This week's calories" intro="Give bigger days more. The other days adjust so the week still adds up.">
      <Card className="space-y-3 p-4">
        <div className="flex items-baseline justify-between">
          <p className="text-sm text-muted">Week budget</p>
          <p aria-label="Week budget" className="text-title font-extrabold tabular-nums">
            {n(b.budget)}
          </p>
        </div>
        <div className="flex h-44 items-end gap-1.5" role="group" aria-label="Days of the week">
          {b.days.map((d) => {
            const can = d.kind !== 'done' && d.kind !== 'fast'
            return (
              <button
                key={d.date}
                type="button"
                disabled={!can}
                aria-pressed={sel?.date === d.date}
                aria-label={`${atNoon(d.date).toLocaleDateString('en-US', { weekday: 'long' })}: ${n(d.calories)} calories${d.kind === 'done' ? ', done' : d.kind === 'fast' ? ', fast day' : ''}`}
                onClick={() => setPicked(d.date)}
                className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
              >
                <span className="text-[10px] text-muted tabular-nums">{d.calories >= 1000 ? `${(d.calories / 1000).toFixed(1)}k` : d.calories}</span>
                <span data-kind={d.kind} className={`w-full rounded-t-md ${BAR[d.kind]} ${sel?.date === d.date ? 'ring-2 ring-ink ring-offset-1' : ''}`} style={{ height: `${Math.max(3, (d.calories / max) * 120)}px` }} />
                <span className={`text-xs ${d.date === today ? 'font-extrabold' : 'text-muted'}`}>{atNoon(d.date).toLocaleDateString('en-US', { weekday: 'narrow' })}</span>
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-chart-pale" /> Done
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-accent" /> Planned
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-chart-carbs" /> Bigger day
          </span>
        </div>
      </Card>
      {sel && (
        <Card className="flex items-center justify-between gap-3 p-4">
          <span className="min-w-0">
            <span className="block font-bold">{atNoon(sel.date).toLocaleDateString('en-US', { weekday: 'long' })}</span>
            <span className="block text-sm text-muted" aria-label="Selected day">
              {n(sel.calories)} · {sel.extra > 0 ? `+${sel.extra} over a normal day` : sel.extra < 0 ? `${sel.extra} under a normal day` : 'A normal day'}
            </span>
          </span>
          <span className="flex shrink-0 gap-2">
            <button aria-label={`Smaller ${sel.date}`} disabled={!canMove(input, sel.date, -100)} onClick={() => move(sel.date, -100)} className="flex size-10 items-center justify-center rounded-control border border-edge bg-card text-xl font-bold text-ink disabled:opacity-40">
              −
            </button>
            <button aria-label={`Bigger ${sel.date}`} disabled={cannotUp} onClick={() => move(sel.date, 100)} className="flex size-10 items-center justify-center rounded-control border border-edge bg-card text-xl font-bold text-ink disabled:opacity-40">
              +
            </button>
          </span>
        </Card>
      )}
      {(b.atFloor || cannotUp) && upcoming.length > 1 && (
        <p role="note" className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
          Other days can't go below {n(input.floor)}, so that's as far as this week can move.
        </p>
      )}
      <Card className="flex items-center justify-between gap-3 p-4">
        <span>
          <span className="block font-bold">Keep protein the same every day</span>
          <span className="block text-sm text-muted">Only carbs and fat move</span>
        </span>
        <Switch on={coach.keepProtein !== false} label="Keep protein the same every day" onChange={(on) => void saveSettings({ coach: { ...coach, keepProtein: on } })} />
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="font-extrabold">Fast days</h2>
        <Choice
          label="Fast days"
          options={[
            { id: 'out', label: 'Leave their calories out' },
            { id: 'spread', label: 'Spread them over eating days' },
          ]}
          value={coach.fastDays ?? 'out'}
          onPick={(v) => void saveSettings({ coach: { ...coach, fastDays: v as 'out' | 'spread' } })}
        />
        {input.fastDays.length > 0 && <p className="text-xs text-muted">Planned fast days this week: {input.fastDays.map((d) => atNoon(d).toLocaleDateString('en-US', { weekday: 'short' })).join(', ')}</p>}
      </Card>
      <Button variant="outline" onClick={() => void saveWeekPlan(input.start, {})}>
        Reset to even days
      </Button>
      <Button onClick={onBack}>Done</Button>
    </Page>
  )
}

// ---------- How much can I have? ----------

function useLeft(settings: Settings) {
  const today = todayStr()
  return useLiveQuery(async () => {
    const [{ targets }, entries] = await Promise.all([todayTargets(settings), db.entries.where('date').equals(today).toArray()])
    const sum = (k: keyof Targets) => entries.filter((e) => !e.pending).reduce((s, e) => s + (e[k] ?? 0), 0)
    return {
      targets,
      left: { calories: leftOf(targets.calories, sum('calories')), protein: leftOf(targets.protein, sum('protein')), carbs: leftOf(targets.carbs, sum('carbs')), fat: leftOf(targets.fat, sum('fat')) },
    }
  }, [JSON.stringify(settings), today])
}

/** Whole pieces, when the food has a piece size such as "1 large egg". */
function pieces(food: Food, grams: number): string | null {
  const size = sizesOf(food).find((s) => !/\b(g|grams?|oz|ounces?|cups?|tbsp|tsp|tablespoons?|teaspoons?|ml|l|lb|servings?|slices? of|pieces? of)\b/i.test(s.label) && s.grams > 0)
  if (!size) return null
  const one = size.grams / sizeCount(size.label)
  const count = Math.floor(grams / one)
  if (count < 1) return null
  const label = size.label.replace(/^(\d+(?:\.\d+)?|\d+\/\d+|½|¼|¾)\s+/, '')
  return `${count} × ${label}`
}

function Solver({ settings, start, onBack, say }: { settings: Settings; start: Food | null; onBack: () => void; say: Say }) {
  const [food, setFood] = useState<Food | null>(start)
  const [name, setName] = useState('')
  const [key, setKey] = useState<FitKey>('protein')
  const data = useLeft(settings)
  const unit = useLiveQuery(() => myUnit(settings), [settings.weightUnit]) ?? 'lb'
  if (!data) return null
  if (!(settings.calories > 0)) return null
  const { left } = data
  const fit = food ? fitAmount(food.per100g, left, key) : null
  const label = FIT_KEYS.find((k) => k.key === key)!.label.toLowerCase()
  const log = async () => {
    if (!food || !fit?.grams) return
    await logFood(food, fit.grams, todayStr(), mealForNow(), { time: nowTime() })
    say(`Logged ${fit.grams} g of ${food.name}`)
    onBack()
  }
  return (
    <Page back="Back" onBack={onBack} title="How much can I have?" intro="Pick a food and what to fit it to. The app works out the amount.">
      {food ? (
        <Card className="flex items-center justify-between gap-3 p-4">
          <span className="min-w-0">
            <span className="block truncate font-bold">{food.name}</span>
            <span className="block text-xs text-muted">
              Per 100 g: {Math.round(food.per100g.calories)} cal · P {food.per100g.protein} · C {food.per100g.carbs} · F {food.per100g.fat}
            </span>
          </span>
          <Button size="sm" variant="outline" onClick={() => setFood(null)}>
            Change
          </Button>
        </Card>
      ) : (
        <Card className="p-4">
          <NameSearch label="Food" value={name} onChange={setName} onPick={(f) => setFood(f)} autoFocus scan={false} />
        </Card>
      )}
      <Card className="p-4">
        <p className="mb-2 text-eyebrow font-bold tracking-wider text-muted uppercase">Left today</p>
        <div className="grid grid-cols-4 gap-2 text-center" aria-label="Left today">
          {FIT_KEYS.map((k) => (
            <div key={k.key}>
              <p className={`text-lg font-extrabold tabular-nums ${left[k.key] < 0 ? 'text-dot-skip' : ''}`}>
                {left[k.key].toLocaleString('en-US')}
                {k.key === 'calories' ? '' : ' g'}
              </p>
              <p className="text-xs text-muted">{k.key === 'calories' ? 'cal' : k.label.toLowerCase()}</p>
            </div>
          ))}
        </div>
      </Card>
      {food && fit && (
        <>
          <p className="text-sm font-bold">Fit it to my…</p>
          <Choice label="Fit it to my" options={FIT_KEYS.map((k) => ({ id: k.key, label: k.label }))} value={key} onPick={setKey} />
          <Card className="space-y-3 p-4">
            <p className="text-eyebrow font-bold tracking-wider text-muted uppercase">You can have</p>
            {fit.grams === null ? (
              <>
                <p className="text-display font-extrabold tracking-tight">Any amount</p>
                <p className="text-sm text-muted">
                  {food.name.split(',')[0]} has no {label}. Fit it to something else.
                </p>
              </>
            ) : (
              <>
                <p aria-label="You can have" className="text-display font-extrabold tracking-tight tabular-nums">
                  {fit.grams} g
                </p>
                <p className="text-sm text-muted">
                  {[unit === 'lb' ? `About ${(fit.grams / 28.35).toFixed(1)} oz` : null, pieces(food, fit.grams), `${Math.round((food.per100g.calories * fit.grams) / 100)} calories`].filter(Boolean).join(' · ')}
                </p>
              </>
            )}
            <p className="pt-1 text-eyebrow font-bold tracking-wider text-muted uppercase">After you log it</p>
            <ul aria-label="After you log it" className="divide-y divide-line text-sm">
              {FIT_KEYS.map((k) => {
                const v = fit.after[k.key]
                return (
                  <li key={k.key} className="flex justify-between py-2">
                    <span>{k.label}</span>
                    <span data-over={v < 0 ? 'yes' : 'no'} className={`font-bold tabular-nums ${v < 0 ? 'text-dot-skip' : ''}`}>
                      {Math.abs(v).toLocaleString('en-US')}
                      {k.unit} {v < 0 ? 'over' : 'left'}
                    </span>
                  </li>
                )
              })}
            </ul>
            <Button disabled={!fit.grams} onClick={() => void log()}>
              {fit.grams === null ? 'Pick another way to fit' : `Log ${fit.grams} g`}
            </Button>
          </Card>
        </>
      )}
    </Page>
  )
}

/** On a food's amount box: "Fits? 150 g fills your protein". Hidden with no targets. */
export function FitsLine({ food }: { food: Food | null | undefined }) {
  const settings = useLiveQuery(getSettings)
  const data = useLeft(settings ?? DEFAULT_SETTINGS)
  if (!food || !settings || !(settings.calories > 0) || !data) return null
  const f = fitsLine(food.per100g, data.left)
  if (!f) return null
  const what = FIT_KEYS.find((k) => k.key === f.key)!.label.toLowerCase()
  return (
    <button type="button" onClick={() => openCoach({ solver: food })} className="mb-4 flex w-full items-center justify-between gap-2 rounded-control bg-soft px-3 py-2 text-left text-sm">
      <span>{f.grams > 0 ? `Fits? ${f.grams} g fills your ${what}` : `Fits? You have no ${what} left today`}</span>
      <span className="shrink-0 font-bold text-accent">How much? ›</span>
    </button>
  )
}

// ---------- Settings, Today and Progress ----------

/** Settings: "Set up your coach", or the plan with Change. */
export function CoachCard({ settings }: { settings: Settings }) {
  const c = settings.coach
  return (
    <Card className="space-y-2 p-card">
      <h2 className="text-title font-extrabold tracking-tight">Coach</h2>
      {c?.on ? (
        <>
          <p className="text-sm">
            {goalLabel(c.goal)}
            {c.pace ? ` · ${c.pace} lb a week` : ''} · {STYLES.find((s) => s.id === c.style)!.label} · check-in {WEEKDAYS[c.checkInDay]}
          </p>
          <p className="text-sm text-muted">The coach sets your daily targets and checks in once a week. Your targets above are its latest.</p>
          <div className="flex gap-4">
            <LinkButton onClick={() => openCoach('setup')}>Change</LinkButton>
            <LinkButton onClick={() => openCoach('history')}>Past check-ins</LinkButton>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">Answer a few questions and the app works out your targets, then adjusts them a little each week from your weight trend and what you logged. It's a formula in the app, never the AI.</p>
          <Button variant="soft" onClick={() => openCoach('setup')}>
            Set up your coach
          </Button>
        </>
      )}
    </Card>
  )
}

/** Is a check-in waiting? */
export function useCheckInDue(settings: Settings): boolean {
  const last = useLiveQuery(lastCheckIn, [])
  const c = settings.coach
  if (!c?.on) return false
  return checkInDue(todayStr(), c, last)
}

/** Today: the check-in card, How much can I have?, and Log weight. Only while the coach is on. */
export function CoachToday({ settings, say }: { settings: Settings; say: Say }) {
  const due = useCheckInDue(settings)
  const [weighing, setWeighing] = useState(false)
  const c = settings.coach
  if (!c?.on) return null
  const left = daysToCheckIn(todayStr(), c.checkInDay)
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2.5">
        <Button size="md" variant="soft" className="px-2! text-sm" onClick={() => openCoach({ solver: null })}>
          How much can I have?
        </Button>
        <Button size="md" variant="soft" onClick={() => setWeighing(true)}>
          Log weight
        </Button>
      </div>
      <CheckInCard due={due} day={c.checkInDay} left={left} />
      {weighing && <LogWeightSheet onClose={() => setWeighing(false)} say={say} />}
    </div>
  )
}

export function CheckInCard({ due, day, left }: { due: boolean; day: number; left: number }) {
  return (
    <button onClick={() => openCoach('checkin')} aria-label={due ? 'Time for your check-in' : 'Coach check-in'} className={`flex w-full items-center justify-between gap-3 rounded-card border px-4 py-3 text-left shadow-card ${due ? 'border-brand bg-soft' : 'border-line bg-card'}`}>
      <span className="min-w-0">
        <span className="block font-bold">{due ? 'Time for your check-in' : `Coach check-in on ${WEEKDAYS[day]}`}</span>
        <span className="block text-sm text-muted">{due ? 'A minute to see how the week went' : `${left} day${left === 1 ? '' : 's'} left · keep logging every day · or check in now`}</span>
      </span>
      <ChevronRightIcon className="size-5 shrink-0 text-muted" />
    </button>
  )
}

/** Progress: the check-in card, on check-in day (or while one is waiting). */
export function CoachProgress() {
  const settings = useLiveQuery(getSettings)
  const due = useCheckInDue(settings ?? DEFAULT_SETTINGS)
  if (!settings?.coach?.on || !due) return null
  return (
    <div className="px-page pt-3">
      <CheckInCard due day={settings.coach.checkInDay} left={0} />
    </div>
  )
}

/** Today's calories card line: today's number from the week's budget, and why it's bigger or lighter. */
export function useCoachToday(settings: Settings) {
  return useLiveQuery(async () => (settings.coach?.on ? todayTargets(settings) : null), [JSON.stringify(settings), todayStr()])
}

export function CoachTargetLine({ budget, today, target }: { budget: NonNullable<Awaited<ReturnType<typeof todayTargets>>['budget']>; today: string; target: number }) {
  const day = budget.days.find((d) => d.date === today)
  const bigger = budget.days.filter((d) => d.kind === 'big' && d.date !== today)
  const names = bigger.map((d) => atNoon(d.date).toLocaleDateString('en-US', { weekday: 'long' }))
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
  const line = !day ? null : day.kind === 'big' ? 'Bigger day today.' : bigger.length && day.calories < budget.even - 5 ? `Lighter today so ${list} can be bigger.` : day.kind === 'fast' ? 'A fast day.' : null
  return (
    <div className="mt-2 space-y-1">
      <LinkButton onClick={() => openCoach('budget')}>Today's target {n(target)} ›</LinkButton>
      {line && <p className="text-sm text-muted">{line}</p>}
    </div>
  )
}


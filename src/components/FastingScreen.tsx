import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import { Chip, FastRing, useNow } from './FastRing.tsx'
import { Button, Card, LinkButton, ScreenHeader, inputClass, labelClass } from './ui.tsx'
import { ChevronLeftIcon, ChevronRightIcon, DropIcon } from './icons.tsx'
import { Toast, useToast } from './Toast.tsx'
import {
  BreakSteps,
  EatingPage,
  ElectrolytesNowCard,
  ElectrolytesPage,
  FastingTop,
  FatFastPage,
  FeelingsCard,
  GuideList,
  PlansView,
  PreparePage,
  SaltNote,
  StartHerePage,
  type GuideGo,
  type Section,
} from './FastingGuide.tsx'
import { BREAK, type GuidePageId } from '../services/fastingGuide.ts'
import { DEFAULT_SETTINGS, db, getSettings, type Fast, type FastType, type Feeling, type Hunger, type Planned } from '../services/db.ts'
import { todayStr } from '../services/dates.ts'
import {
  FAST_TYPES,
  FEELINGS,
  HOUR,
  HUNGER,
  PLANS,
  STAGES,
  atLocal,
  clockLength,
  dayOfPlanned,
  eatingDay,
  fastName,
  fastingSettings,
  fullTime,
  goalEnd,
  goalReached,
  hm,
  lengthOf,
  localOf,
  weekStartOf,
  movePlanned,
  plannedDetail,
  plannedEnd,
  shiftDay,
  shortTime,
  stageAt,
  stageLabel,
  stageLine,
  typeFor,
  weekday,
  nextFastWords,
  planLabel,
  saltNoteFor,
  type FastingSettings,
} from '../services/fastingRules.ts'
import {
  allFasts,
  breakFoods,
  deleteFast,
  drinksOn,
  endFast,
  goalFor,
  lastCheckInFor,
  logBreakFood,
  nextPlanned,
  saveCheckIn,
  saveWeek,
  setPlan,
  startFast,
  tapDrink,
  updateFast,
  weekFasts,
} from '../services/fasting.ts'

/** Now ('main'), Plans and Guide at the top; the rest are pages inside them. */
export type FastingView = 'main' | 'plans' | 'guide' | 'stages' | 'planner' | { page: GuidePageId } | { break: string } | { planner: string; hours?: number[] }

interface Props {
  view: FastingView
  onView: (v: FastingView) => void
  /** Open the Log screen. */
  onLog: () => void
  /** Open food search for these words. */
  onSearch: (text: string) => void
}

/** My fasting: Now (the live fast), Plans, and the Guide, plus stages, the week plan, and breaking a fast. */
export default function FastingScreen({ view, onView, onLog, onSearch }: Props) {
  const now = useNow()
  const settings = useLiveQuery(getSettings) ?? DEFAULT_SETTINGS
  const s = fastingSettings(settings)
  const fasts = useLiveQuery(allFasts)
  const running = fasts?.find((f) => f.end === undefined)
  const next = useLiveQuery(() => nextPlanned(Date.now(), s), [JSON.stringify(s), fasts?.length, running?.id])
  const { toast, say, hide } = useToast()
  const [editing, setEditing] = useState<Fast | null>(null)
  const [feeling, setFeeling] = useState(false)
  const [picked, setPicked] = useState<Feeling[]>([])
  /** The fast the guide's Break your fast page is for, kept while it ends. */
  const [breaking, setBreaking] = useState<string | undefined>()
  const onBreakPage = typeof view === 'object' && 'page' in view && view.page === 'break'
  const loaded = fasts !== undefined
  useEffect(() => {
    if (!onBreakPage) setBreaking(undefined)
    else if (loaded) setBreaking((id) => id ?? running?.id)
    // Only when the page opens, or the fasts first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onBreakPage, loaded])

  useEffect(() => {
    document.querySelector('main')?.scrollTo(0, 0)
  }, [view])

  if (!fasts) return null
  const undo = (run: () => Promise<void>) => {
    hide()
    run().catch(() => say("Couldn't undo that"))
  }

  const end = async (f: Fast) => {
    const back = await endFast(f)
    onView({ break: f.id! })
    say(`Fast ended at ${hm(lengthOf({ ...f, end: Date.now() }))}`, back)
  }

  const go = (g: GuideGo) => {
    if (g.to === 'now') onView('main')
    else if (g.to === 'plans' || g.to === 'guide') onView(g.to)
    else if (g.to === 'page') onView({ page: g.page })
    else if (g.to === 'planner') onView({ planner: g.weekStart, hours: g.hours })
    else onSearch(g.text)
  }
  /** End a fast from Break your fast, staying on that page so the meal can be logged. */
  const endHere = async (f: Fast) => {
    const back = await endFast(f)
    say(`Fast ended at ${hm(lengthOf({ ...f, end: Date.now() }))}`, back)
  }

  const section: Section | null = view === 'main' ? 'now' : view === 'plans' ? 'plans' : view === 'guide' ? 'guide' : null
  let body
  if (typeof view === 'object' && 'break' in view) {
    const f = fasts.find((x) => x.id === view.break)
    body = f ? <BreakView fast={f} next={next} onLog={onLog} onPlanner={() => onView('planner')} onDone={() => onView('main')} say={say} onEnd={() => endHere(f)} /> : null
  } else if (typeof view === 'object' && 'page' in view) {
    const p = view.page
    if (p === 'start') body = <StartHerePage s={s} say={say} go={go} />
    else if (p === 'prepare') body = <PreparePage go={go} />
    else if (p === 'during') body = <ElectrolytesPage s={s} say={say} go={go} />
    else if (p === 'fat') body = <FatFastPage settings={settings} go={go} />
    else if (p === 'eating') body = <EatingPage settings={settings} say={say} go={go} />
    else {
      const f = fasts.find((x) => x.id === breaking)
      body = <BreakView fast={f} next={next} onLog={onLog} onPlanner={() => onView('planner')} onDone={() => onView('guide')} say={say} onEnd={f ? () => endHere(f) : undefined} fromGuide={() => onView('guide')} />
    }
  } else if (typeof view === 'object' && 'planner' in view) body = <Planner key={`${view.planner}-${view.hours?.join('+')}`} s={s} fasts={fasts} now={now} onBack={() => onView('main')} say={say} startWeek={view.planner} preset={view.hours} />
  else if (view === 'stages') body = <StagesView fast={running} now={now} onBack={() => onView('main')} />
  else if (view === 'planner') body = <Planner s={s} fasts={fasts} now={now} onBack={() => onView('main')} say={say} />
  else if (view === 'plans') body = <PlansView s={s} say={say} go={go} />
  else if (view === 'guide') body = <GuideList settings={settings} go={go} />
  if (!body)
    body = running ? (
      <LiveFast
        fast={running}
        now={now}
        s={s}
        next={next}
        onStages={() => onView('stages')}
        onEdit={() => setEditing(running)}
        onFeel={() => setFeeling(true)}
        onEnd={() => void end(running)}
        onBreak={() => onView({ break: running.id! })}
        say={say}
        fasts={fasts}
        onEditPast={setEditing}
        onPlanner={() => onView('planner')}
        feelings={<FeelingsCard picked={picked} onPick={setPicked} onElectrolytes={() => onView({ page: 'during' })} onSave={() => setFeeling(true)} />}
      />
    ) : (
      <NotFasting now={now} s={s} next={next} fasts={fasts} onPlanner={() => onView('planner')} onEditPast={setEditing} say={say} onStages={() => onView('stages')} />
    )

  return (
    <div>
      {section && <FastingTop section={section} plan={planLabel(s.plan)} onSection={(x) => onView(x === 'now' ? 'main' : x)} />}
      {body}
      {editing && (
        <EditFast
          fast={editing}
          onClose={() => setEditing(null)}
          onDeleted={(back) => {
            setEditing(null)
            say('Fast deleted', back)
          }}
        />
      )}
      {feeling && running && (
        <HungerSheet
          fast={running}
          now={now}
          s={s}
          initial={picked}
          onClose={() => setFeeling(false)}
          onSaved={() => {
            setPicked([])
            say('Saved how you feel')
          }}
          onElectrolytes={() => {
            setFeeling(false)
            onView({ page: 'during' })
          }}
          say={say}
        />
      )}
      <Toast toast={toast} onUndo={undo} />
    </div>
  )
}

type Say = (message: string, undo?: () => Promise<void>) => void

// ---------- The live fast ----------

function LiveFast({ fast, now, s, next, onStages, onEdit, onFeel, onEnd, onBreak, say, fasts, onEditPast, onPlanner, feelings }: { fast: Fast; now: number; s: FastingSettings; next?: Planned; onStages: () => void; onEdit: () => void; onFeel: () => void; onEnd: () => void; onBreak: () => void; say: Say; fasts: Fast[]; onEditPast: (f: Fast) => void; onPlanner: () => void; feelings: ReactNode }) {
  const length = lengthOf(fast, now)
  const hours = length / HOUR
  const reached = goalReached(fast, now)
  const due = useLiveQuery(async () => (s.checkInHours > 0 ? (await lastCheckInFor(fast)) + s.checkInHours * HOUR <= Date.now() : false), [fast.id, s.checkInHours, now])
  return (
    <>
      <ScreenHeader eyebrow={`Fasting · ${fastName(fast)}`} title="You're fasting." />
      <div className="px-page pt-4 desk:grid desk:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] desk:items-start desk:gap-8">
        <div className="flex flex-col items-center gap-3.5">
          <FastRing share={length / (fast.goalHours * HOUR)} label={`Fast progress: ${hm(length).replace(' h', ' hours').replace(' m', ' minutes')} of ${fast.goalHours} hours`}>
            <span className="text-xs font-bold tracking-wider text-muted uppercase">{reached ? 'Goal reached' : 'Fasted'}</span>
            <span className="text-[2.75rem] leading-none font-extrabold tracking-tight tabular-nums">{clockLength(length)}</span>
            <span className="text-sm text-muted">{reached ? `Goal reached · ${hm(length)}` : `${hm(goalEnd(fast) - now)} to go`}</span>
          </FastRing>
          <div className="flex flex-wrap justify-center gap-2">
            <Chip onClick={onEdit}>
              Started {weekday(fast.start)} {fullTime(fast.start)}
            </Chip>
            <Chip onClick={onEdit}>
              {reached ? 'Goal was' : 'Ends'} {weekday(goalEnd(fast))} {fullTime(goalEnd(fast))}
            </Chip>
          </div>
          <button onClick={onStages} className="text-center text-sm font-bold text-accent">
            {stageLine(hours)} ›
          </button>
        </div>

        <div className="mt-4 space-y-2.5 desk:mt-0">
          {due && (
            <button onClick={onFeel} className="w-full rounded-card bg-soft px-4 py-3 text-left text-sm text-brand">
              <b>Time for a check-in.</b> {hm(length)} into your fast. How do you feel?
            </button>
          )}
          {feelings}
          <ElectrolytesNowCard s={s} say={say} />
          <DrinksCard s={s} say={say} />
          {s.saltHours > 0 && hours >= s.saltHours && (
            <Card className="flex items-center gap-3 px-4 py-3.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-edge bg-card text-ink">
                <DropIcon />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold">Salt and water</span>
                <span className="block text-sm text-muted">Past {s.saltHours} hours: a pinch of salt in water keeps headaches away.</span>
              </span>
            </Card>
          )}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <Button variant="soft" onClick={onFeel} className="font-extrabold">
              How do you feel?
            </Button>
            <Button variant="outline" onClick={onEnd} className="font-extrabold">
              End fast
            </Button>
          </div>
          <Button onClick={onBreak}>End fast and break it gently</Button>
          {next && (
            <p className="pt-2 text-sm text-muted">
              Next fast: {nextFastWords(next)} · <LinkButton onClick={onPlanner}>Week plan</LinkButton>
            </p>
          )}
          {!next && (
            <p className="pt-2 text-sm text-muted">
              <LinkButton onClick={onPlanner}>Week plan</LinkButton>
            </p>
          )}
          <PastFasts fasts={fasts} now={now} onEdit={onEditPast} />
        </div>
      </div>
    </>
  )
}

function NotFasting({ now, s, next, fasts, onPlanner, onEditPast, say, onStages }: { now: number; s: FastingSettings; next?: Planned; fasts: Fast[]; onPlanner: () => void; onEditPast: (f: Fast) => void; say: Say; onStages: () => void }) {
  const last = fasts.filter((f) => f.end !== undefined).at(-1)
  const suggested = useLiveQuery(() => goalFor(Date.now(), s), [JSON.stringify(s)])
  const [type, setType] = useState<FastType | null>(null)
  const [custom, setCustom] = useState('30')
  const picked = type ?? suggested?.type ?? '16:8'
  const hours = picked === 'custom' ? Math.max(1, Number(custom) || 0) : picked === suggested?.type ? suggested.hours : FAST_TYPES.find((t) => t.id === picked)!.hours
  return (
    <>
      <ScreenHeader eyebrow="Fasting" title="Not fasting." subtitle={s.auto ? 'Your last food of the day starts a fast by itself. Or start one now.' : 'Start a fast whenever you like.'} />
      <div className="space-y-2.5 px-page pt-4 desk:grid desk:grid-cols-2 desk:items-start desk:gap-6 desk:space-y-0">
        <div className="space-y-2.5">
          {last && (
            <Card className="flex items-center gap-4 p-card">
              <FastRing share={lengthOf(last) / (last.goalHours * HOUR)} size={64} stroke={7} />
              <div className="min-w-0">
                <p className="text-eyebrow font-bold tracking-wider text-muted uppercase">Last fast</p>
                <p className="text-stat font-extrabold tabular-nums">{hm(lengthOf(last))}</p>
                <p className="text-sm text-muted">
                  {goalReached(last) ? 'Goal reached' : `Goal was ${last.goalHours} hours`} · ended {weekday(last.end!)} {fullTime(last.end!)}
                </p>
              </div>
            </Card>
          )}
          <Card className="space-y-3 p-card">
            <h2 className="text-title font-extrabold tracking-tight">Start a fast</h2>
            <div role="group" aria-label="Kind of fast" className="flex flex-wrap gap-2">
              {FAST_TYPES.map((t) => (
                <Chip key={t.id} active={picked === t.id} onClick={() => setType(t.id)}>
                  {t.label}
                </Chip>
              ))}
            </div>
            {picked === 'custom' && (
              <label className={labelClass}>
                Hours
                <input type="number" inputMode="numeric" min="1" max="240" value={custom} onChange={(e) => setCustom(e.target.value)} className={`${inputClass} mt-1`} />
              </label>
            )}
            {FAST_TYPES.find((t) => t.id === picked)?.detail && <p className="text-sm text-muted">{FAST_TYPES.find((t) => t.id === picked)!.detail}.</p>}
            <Button
              onClick={() =>
                void startFast(hours, picked === 'custom' ? typeFor(hours) : picked).then(() => {
                  say(`Started a ${fastName({ type: picked, goalHours: hours })}`)
                })
              }
            >
              Start fast
            </Button>
          </Card>
          <Card className="p-card">
            <p className="text-sm">{next ? `Next fast: ${nextFastWords(next)}` : 'No fast planned yet.'}</p>
            <div className="mt-2 flex gap-4">
              <LinkButton onClick={onPlanner}>Week plan</LinkButton>
              <LinkButton onClick={onStages}>What happens as you fast</LinkButton>
            </div>
          </Card>
        </div>
        <div className="space-y-2.5">
          <ElectrolytesNowCard s={s} say={say} />
          <DrinksCard s={s} say={say} />
          <PastFasts fasts={fasts} now={now} onEdit={onEditPast} />
        </div>
      </div>
    </>
  )
}

/** Short names for the buttons: "Coffee" for black coffee, "Broth" for bone broth. */
const buttonName = (drink: string): string => ({ 'black coffee': 'Coffee', 'bone broth': 'Broth', 'sparkling water': 'Sparkling' })[drink.toLowerCase()] ?? drink

export function DrinksCard({ s, say }: { s: FastingSettings; say: Say }) {
  const today = todayStr()
  const counts = useLiveQuery(() => drinksOn(today), [today]) ?? {}
  return (
    <Card className="space-y-2.5 px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-extrabold">Fasting drinks</h2>
        <span className="text-xs text-muted">Won't break your fast</span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1.5 desk:grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] desk:gap-2">
        {s.drinks.map((d) => (
          <button
            key={d}
            aria-label={`Log ${d}`}
            onClick={() => void tapDrink(d).then((back) => say(`${d} ×${(counts[d] ?? 0) + 1}`, back))}
            className="flex h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl bg-page px-0.5 text-[11.5px] font-bold desk:text-xs"
          >
            <span className="max-w-full truncate">{buttonName(d)}</span>
            <span className={`text-[11px] font-semibold ${counts[d] ? 'text-brand' : 'text-muted'}`}>{counts[d] ? `×${counts[d]}` : '+'}</span>
          </button>
        ))}
      </div>
    </Card>
  )
}

function PastFasts({ fasts, now, onEdit }: { fasts: Fast[]; now: number; onEdit: (f: Fast) => void }) {
  const past = fasts.filter((f) => f.end !== undefined).slice(-8).reverse()
  if (!past.length) return null
  return (
    <Card className="px-card pt-3">
      <h2 className="font-extrabold">Recent fasts</h2>
      <ul className="divide-y divide-line" aria-label="Recent fasts">
        {past.map((f) => (
          <li key={f.id}>
            <button onClick={() => onEdit(f)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left">
              <span className="min-w-0">
                <span className="block text-sm font-bold">
                  {new Date(f.end!).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · {hm(lengthOf(f, now))}
                </span>
                <span className="block text-xs text-muted">
                  {fastName(f)} · {goalReached(f) ? 'goal reached' : `goal ${f.goalHours} h`} · {weekday(f.start)} {shortTime(f.start)} → {weekday(f.end!)} {shortTime(f.end!)}
                </span>
              </span>
              <span className="text-xs font-bold text-brand">Edit</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

// ---------- Fixing a fast ----------

function EditFast({ fast, onClose, onDeleted }: { fast: Fast; onClose: () => void; onDeleted: (undo: () => Promise<void>) => void }) {
  const [start, setStart] = useState(localOf(fast.start))
  const [end, setEnd] = useState(fast.end !== undefined ? localOf(fast.end) : '')
  const [hours, setHours] = useState(String(fast.goalHours))
  const startAt = atLocal(start)
  const endAt = end ? atLocal(end) : undefined
  const problem = !start ? 'Pick when it started.' : startAt > Date.now() + 60_000 ? "A fast can't start in the future." : endAt !== undefined && endAt <= startAt ? 'It has to end after it starts.' : endAt !== undefined && endAt > Date.now() + 60_000 ? "It can't end in the future." : !(Number(hours) > 0) ? 'Give the goal in hours.' : ''
  const save = async () => {
    const goal = Number(hours)
    await updateFast(fast.id!, { start: startAt, ...(fast.end !== undefined && endAt !== undefined && { end: endAt }), goalHours: goal, type: goal === fast.goalHours ? fast.type : typeFor(goal) })
    onClose()
  }
  return (
    <Sheet title={fast.end === undefined ? 'Your fast' : 'Edit fast'} onClose={onClose} onEnter={() => !problem && void save()}>
      <div className="space-y-3">
        <label className={labelClass}>
          Started
          <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        {fast.end !== undefined && (
          <label className={labelClass}>
            Ended
            <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
        )}
        <label className={labelClass}>
          Goal (hours)
          <input type="number" inputMode="decimal" min="1" value={hours} onChange={(e) => setHours(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        {problem && <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">{problem}</p>}
        <Button disabled={!!problem} onClick={() => void save()}>
          Save
        </Button>
        <Button variant="dangerOutline" size="md" className="w-full" onClick={() => void deleteFast(fast).then(onDeleted)}>
          Delete fast
        </Button>
      </div>
    </Sheet>
  )
}

// ---------- How do you feel? ----------

function HungerSheet({ fast, now, s, initial, onClose, onSaved, onElectrolytes, say }: { fast: Fast; now: number; s: FastingSettings; initial: Feeling[]; onClose: () => void; onSaved: () => void; onElectrolytes: () => void; say: Say }) {
  const [hunger, setHunger] = useState<Hunger | null>(null)
  const [feelings, setFeelings] = useState<Feeling[]>(initial)
  const tea = s.drinks.find((d) => /\btea\b/i.test(d))
  const toggle = (f: Feeling) => setFeelings((list) => (list.includes(f) ? list.filter((x) => x !== f) : [...list, f]))
  return (
    <Sheet title="How do you feel?" onClose={onClose}>
      <p className="-mt-3 mb-4 text-sm text-muted">
        {hm(lengthOf(fast, now))} into your {fastName(fast)}
      </p>
      <p className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">Hunger</p>
      <div role="group" aria-label="Hunger" className="grid grid-cols-5 gap-1.5">
        {HUNGER.map((h, i) => (
          <button key={h} aria-pressed={hunger === i} onClick={() => setHunger(i as Hunger)} className={`h-11 rounded-control text-sm font-bold ${hunger === i ? 'bg-brand text-card' : 'bg-page text-ink'}`}>
            {h}
          </button>
        ))}
      </div>
      <p className="mt-4 mb-2 text-xs font-bold tracking-wider text-muted uppercase">Anything else?</p>
      <div role="group" aria-label="Anything else?" className="flex flex-wrap gap-2">
        {FEELINGS.map((f) => (
          <button key={f.id} aria-pressed={feelings.includes(f.id)} onClick={() => toggle(f.id)} className={`rounded-full px-3.5 py-2 text-sm font-bold ${feelings.includes(f.id) ? 'bg-brand text-card' : 'bg-soft text-brand'}`}>
            {f.label}
          </button>
        ))}
      </div>
      <div className="mt-4 space-y-2">
        <div className="rounded-control bg-page px-3.5 py-3 text-sm">
          <p className="font-bold">Hunger comes in waves</p>
          <p className="text-muted">This one usually passes in 20 to 30 minutes. Try sparkling water or a hot tea.</p>
        </div>
        {saltNoteFor(feelings) && <SaltNote onElectrolytes={onElectrolytes} />}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Button
          disabled={hunger === null}
          onClick={() =>
            void saveCheckIn(fast, hunger!, feelings).then(() => {
              onSaved()
              onClose()
            })
          }
        >
          Save
        </Button>
        <Button variant="soft" onClick={() => void tapDrink(tea ?? 'Tea').then((back) => say(`Logged ${tea ?? 'Tea'}`, back))}>
          Log a tea
        </Button>
      </div>
    </Sheet>
  )
}

// ---------- Stages ----------

function StagesView({ fast, now, onBack }: { fast?: Fast; now: number; onBack: () => void }) {
  const hours = fast ? lengthOf(fast, now) / HOUR : -1
  const here = fast ? stageAt(hours).now : undefined
  return (
    <>
      <ScreenHeader eyebrow={fast ? `Fasting · ${hm(lengthOf(fast, now))} in` : 'Fasting'} title="What's happening." subtitle="As Dr. Jason Fung explains it" />
      <ol className="space-y-2 px-page pt-4 desk:max-w-2xl">
        {STAGES.map((st) => {
          const on = here === st
          return (
            <li key={st.at} aria-current={on ? 'step' : undefined} className={`rounded-card border px-4 py-3.5 ${on ? 'border-accent bg-accent-soft' : 'border-line bg-card'}`}>
              <div className="flex gap-3">
                <span className={`w-16 shrink-0 text-sm font-extrabold ${on ? 'text-accent' : 'text-muted'}`}>{stageLabel(st)}</span>
                <span className="min-w-0">
                  <span className="block font-bold">{st.name}</span>
                  <span className="block text-sm text-muted">{st.text}</span>
                  {on && <span className="mt-1.5 inline-block rounded-full bg-brand px-2.5 py-1 text-[11px] font-bold text-card">You're about here</span>}
                </span>
              </div>
            </li>
          )
        })}
      </ol>
      <div className="px-page pt-4">
        <LinkButton onClick={onBack}>{fast ? 'Back to my fast' : 'Back to fasting'}</LinkButton>
      </div>
    </>
  )
}

// ---------- Breaking the fast ----------

function BreakView({ fast, next, onLog, onPlanner, onDone, say, onEnd, fromGuide }: { fast?: Fast; next?: Planned; onLog: () => void; onPlanner: () => void; onDone: () => void; say: Say; onEnd?: () => Promise<void>; fromGuide?: () => void }) {
  const usual = useLiveQuery(() => breakFoods(), [fast?.id, fast?.end])
  const now = useNow()
  const ended = fast?.end !== undefined
  return (
    <>
      {fromGuide && (
        <div className="px-page pt-5">
          <LinkButton onClick={fromGuide} aria-label="Back to the guide">
            ‹ Guide
          </LinkButton>
        </div>
      )}
      {fast && ended ? (
        <div className="flex flex-col items-center px-page pt-6 text-center">
          <p className="text-eyebrow font-bold tracking-wider text-muted uppercase">Fast complete</p>
          <p className="text-display font-extrabold tracking-tight tabular-nums">{hm(lengthOf(fast))}</p>
          <p className="mt-1 text-sm text-muted">Goal was {fast.goalHours} hours</p>
        </div>
      ) : null}
      <div className="mx-auto space-y-2.5 px-page pt-4 desk:max-w-2xl">
        <div>
          <h1 className={`${ended ? 'text-title' : 'text-hero'} font-extrabold tracking-tight`}>{BREAK.title}</h1>
          {fast && !ended && <p className="text-sm font-bold text-brand">Fasting for {hm(lengthOf(fast, now))}</p>}
          <p className="mt-1 text-sm text-muted">{BREAK.intro}</p>
        </div>
        <BreakSteps fast={fast} say={say} onEnd={onEnd} />
        {!!usual?.length && (
          <Card className="px-4 pt-3.5">
            <h2 className="font-extrabold">Your usual ways to break a fast</h2>
            <ul className="divide-y divide-line">
              {usual.map((u) => (
                <li key={u.key} className="flex items-center justify-between gap-3 py-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{u.label}</span>
                    <span className="block text-xs text-muted">
                      {u.calories} kcal · {u.protein} g protein
                    </span>
                  </span>
                  <Button size="sm" variant="soft" aria-label={`Log ${u.label}`} onClick={() => void logBreakFood(u).then((back) => say(`Logged ${u.label}`, back))}>
                    Log
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {next && (
          <Card className="flex items-center justify-between gap-3 px-4 py-3.5">
            <span className="text-sm">Next fast: {nextFastWords(next)}</span>
            <LinkButton onClick={onPlanner}>Week plan</LinkButton>
          </Card>
        )}
        <Button variant="soft" onClick={onLog}>
          Log something else
        </Button>
        <Button variant="outline" size="md" className="w-full" onClick={onDone}>
          Done
        </Button>
      </div>
    </>
  )
}

// ---------- The week planner ----------

const DAYS = [0, 1, 2, 3, 4, 5, 6]

function Planner({ s, fasts, now, onBack, say, startWeek, preset }: { s: FastingSettings; fasts: Fast[]; now: number; onBack: () => void; say: Say; startWeek?: string; preset?: number[] }) {
  const [weekStart, setWeekStart] = useState(startWeek ?? weekStartOf(todayStr()))
  /** Lengths still to add, from a longer fast picked in Plans. */
  const [toAdd, setToAdd] = useState<number[]>(preset ?? [])
  const week = useLiveQuery(() => weekFasts(weekStart, s), [weekStart, JSON.stringify(s)])
  const entries = useLiveQuery(() => db.entries.where('date').between(weekStart, shiftDay(weekStart, 6), true, true).toArray(), [weekStart])
  const [moving, setMoving] = useState<string | null>(null)
  const [adding, setAdding] = useState(!!preset?.length)
  if (!week) return null
  const list = week.fasts
  const total = list.reduce((n, p) => n + p.hours, 0)
  const range = `${new Date(atLocal(`${weekStart}T12:00`)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${new Date(atLocal(`${shiftDay(weekStart, 6)}T12:00`)).toLocaleDateString('en-US', { day: 'numeric', ...(shiftDay(weekStart, 6).slice(5, 7) !== weekStart.slice(5, 7) && { month: 'short' }) })}`
  const save = async (fastsNow: Planned[], words: string, before = list) => {
    await saveWeek(weekStart, fastsNow)
    say(words, () => saveWeek(weekStart, before))
  }
  const thisWeek = weekStart === weekStartOf(todayStr())
  return (
    <>
      <ScreenHeader
        eyebrow={`Fasting · ${range}`}
        title={thisWeek ? 'This week.' : weekStart < weekStartOf(todayStr()) ? 'That week.' : 'Coming week.'}
        subtitle={`${list.length} fast${list.length === 1 ? '' : 's'} planned · ${Math.round(total * 10) / 10} hours`}
        right={
          <div className="flex shrink-0 gap-2">
            <button aria-label="Previous week" onClick={() => setWeekStart(shiftDay(weekStart, -7))} className="flex size-10 items-center justify-center rounded-control border border-edge bg-card text-ink">
              <ChevronLeftIcon />
            </button>
            <button aria-label="Next week" onClick={() => setWeekStart(shiftDay(weekStart, 7))} className="flex size-10 items-center justify-center rounded-control border border-edge bg-card text-ink">
              <ChevronRightIcon />
            </button>
          </div>
        }
      />
      <div className="px-page pt-4 desk:max-w-2xl">
        <div role="group" aria-label="Weekly plan" className="-mx-page flex gap-2 overflow-x-auto px-page pb-1 [scrollbar-width:none]">
          {PLANS.map((p) => (
            <span key={p.id} className="shrink-0">
              <Chip active={s.plan === p.id} onClick={() => void setPlan(p.id).then(() => say(`Weekly plan: ${p.label}`))}>
                {p.label}
              </Chip>
            </span>
          ))}
        </div>
        <Card className="mt-3.5 px-4 py-1">
          <ul className="divide-y divide-line" aria-label="Days of the week">
            {DAYS.map((d) => {
              const date = shiftDay(weekStart, d)
              const on = list.filter((p) => dayOfPlanned(p) === date)
              const name = new Date(atLocal(`${date}T12:00`)).toLocaleDateString('en-US', { weekday: 'short' })
              if (!on.length) {
                const movedAway = list.find((p) => p.movedFrom === date)
                const day = date <= todayStr() && entries ? eatingDay(entries.filter((e) => e.date === date), s) : undefined
                const detail = movedAway ? `Moved fast to ${new Date(atLocal(`${dayOfPlanned(movedAway)}T12:00`)).toLocaleDateString('en-US', { weekday: 'short' })}` : day ? (day.times ? `${day.meals} meal${day.meals === 1 ? '' : 's'}${day.snacks ? ` · ${day.snacks} snack${day.snacks === 1 ? '' : 's'}` : ''}` : 'Nothing logged') : ''
                return (
                  <li key={date} className="flex items-center gap-3 py-3">
                    <span className="w-9 shrink-0 text-sm font-extrabold">{name}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-muted">Eating day</span>
                      {detail && <span className="block text-xs text-muted">{detail}</span>}
                    </span>
                  </li>
                )
              }
              return on.map((p) => {
                const startAt = atLocal(p.start)
                const nowIn = now >= startAt && now < plannedEnd(p)
                const did = fasts.find((f) => Math.abs(f.start - startAt) <= 6 * HOUR)
                return (
                  <li key={p.id} className="py-3">
                    <div className="flex items-center gap-3">
                      <span className="w-9 shrink-0 text-sm font-extrabold">{name}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold">{fastName(p)}</span>
                        <span className="block text-xs text-muted">{plannedDetail(p, s.from, s.to)}</span>
                      </span>
                      {did && did.end === undefined ? (
                        <Chip>Now</Chip>
                      ) : did && goalReached(did) ? (
                        <Chip>Done</Chip>
                      ) : nowIn ? (
                        <Chip>Now</Chip>
                      ) : startAt > now ? (
                        <Button size="sm" variant="outline" aria-label={`Move ${name}'s fast`} onClick={() => setMoving(moving === p.id ? null : p.id)}>
                          Move
                        </Button>
                      ) : null}
                    </div>
                    {moving === p.id && (
                      <div className="mt-2.5 rounded-control bg-page p-3">
                        <p className="mb-2 text-xs font-bold text-muted">Move it to</p>
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Move to">
                          {DAYS.map((d2) => {
                            const to = shiftDay(weekStart, d2)
                            const toName = new Date(atLocal(`${to}T12:00`)).toLocaleDateString('en-US', { weekday: 'short' })
                            const moved = movePlanned(p, to)
                            return (
                              <Chip
                                key={to}
                                active={to === date}
                                onClick={() => {
                                  setMoving(null)
                                  if (to === date) return
                                  void save(list.map((x) => (x.id === p.id ? moved : x)), `Moved the fast to ${toName}`)
                                }}
                              >
                                {toName}
                              </Chip>
                            )
                          })}
                        </div>
                        <div className="mt-2.5 flex gap-4">
                          <LinkButton
                            className="text-danger!"
                            onClick={() => {
                              setMoving(null)
                              void save(list.filter((x) => x.id !== p.id), 'Took the fast out of this week')
                            }}
                          >
                            Take it out
                          </LinkButton>
                          <LinkButton onClick={() => setMoving(null)}>Cancel</LinkButton>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })
            })}
          </ul>
        </Card>
        <Button variant="soft" className="mt-3" onClick={() => setAdding(true)}>
          + Add a fast
        </Button>
        <div className="pt-4">
          <LinkButton onClick={onBack}>Back to fasting</LinkButton>
        </div>
      </div>
      {adding && (
        <AddFast
          key={toAdd.join('+')}
          weekStart={weekStart}
          s={s}
          hours={toAdd[0]}
          note={toAdd.length > 1 ? `Then add the ${toAdd.slice(1).join(' h and ')} h fast.` : undefined}
          onClose={() => {
            setAdding(false)
            setToAdd([])
          }}
          onAdd={(p) => {
            const rest = toAdd.slice(1)
            setToAdd(rest)
            setAdding(rest.length > 0)
            void save([...list, p], `Added a ${fastName(p)}`)
          }}
        />
      )}
    </>
  )
}

function AddFast({ weekStart, s, hours: preset, note, onClose, onAdd }: { weekStart: string; s: FastingSettings; hours?: number; note?: string; onClose: () => void; onAdd: (p: Planned) => void }) {
  const [type, setType] = useState<FastType>(preset ? typeFor(preset) : '24')
  const [custom, setCustom] = useState(String(preset ?? 28))
  const [day, setDay] = useState(shiftDay(weekStart, -1))
  const [time, setTime] = useState(s.to)
  const hours = type === 'custom' ? Math.max(1, Number(custom) || 0) : FAST_TYPES.find((t) => t.id === type)!.hours
  const starts = [-1, 0, 1, 2, 3, 4, 5].map((d) => shiftDay(weekStart, d))
  const add = () => onAdd({ id: `added-${Date.now().toString(36)}`, start: `${day}T${time}`, hours, type: type === 'custom' ? typeFor(hours) : type })
  return (
    <Sheet title="Add a fast" onClose={onClose} onEnter={add}>
      <div className="space-y-3">
        <div role="group" aria-label="Kind of fast" className="flex flex-wrap gap-2">
          {FAST_TYPES.map((t) => (
            <Chip key={t.id} active={type === t.id} onClick={() => setType(t.id)}>
              {t.label}
            </Chip>
          ))}
        </div>
        {type === 'custom' && (
          <label className={labelClass}>
            Hours
            <input type="number" inputMode="numeric" min="1" max="240" value={custom} onChange={(e) => setCustom(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
        )}
        <p className="text-xs font-medium text-muted">Starts</p>
        <div role="group" aria-label="Starts on" className="flex flex-wrap gap-1.5">
          {starts.map((d) => (
            <Chip key={d} active={day === d} onClick={() => setDay(d)}>
              {new Date(atLocal(`${d}T12:00`)).toLocaleDateString('en-US', { weekday: 'short' })}
            </Chip>
          ))}
        </div>
        <label className={labelClass}>
          At
          <input type="time" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <p className="text-sm text-muted">
          {fastName({ type, goalHours: hours })}: {weekday(atLocal(`${day}T${time}`))} {shortTime(atLocal(`${day}T${time}`))} → {weekday(atLocal(`${day}T${time}`) + hours * HOUR)} {shortTime(atLocal(`${day}T${time}`) + hours * HOUR)}
        </p>
        {note && <p className="rounded-control bg-soft px-3 py-2 text-sm text-brand">{note}</p>}
        <Button onClick={add}>Add</Button>
      </div>
    </Sheet>
  )
}

import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import { Chip, FastRing, useNow } from './FastRing.tsx'
import { BigButton, Button, Card, LinkButton, MainAction, Round, TopBar, inputClass, labelClass, type Tone } from './ui.tsx'
import MenuSheet from './MenuSheet.tsx'
import { isDesktop } from '../services/desktop.ts'
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon, CupIcon, InfoIcon, MoodIcon, MoonIcon, PencilIcon, StopIcon } from './icons.tsx'
import { Toast, useToast } from './Toast.tsx'
import {
  BreakSteps,
  EatingPage,
  ElectrolytesNowCard,
  ElectrolytesPage,
  FastingTop,
  FatFastPage,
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
  const [menu, setMenu] = useState(false)
  /** Drinks and salt, opened from its row. */
  const [drinks, setDrinks] = useState(false)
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
        fasts={fasts}
        onEditPast={setEditing}
        onPlanner={() => onView('planner')}
        onDrinks={() => setDrinks(true)}
      />
    ) : (
      <NotFasting now={now} s={s} next={next} fasts={fasts} onPlanner={() => onView('planner')} onEditPast={setEditing} say={say} onDrinks={() => setDrinks(true)} />
    )

  return (
    <div>
      {section && <FastingTop section={section} onMenu={() => setMenu(true)} onSection={(x) => onView(x === 'now' ? 'main' : x)} />}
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
          onClose={() => setFeeling(false)}
          onSaved={() => say('Saved how you feel')}
          onElectrolytes={() => {
            setFeeling(false)
            onView({ page: 'during' })
          }}
          say={say}
        />
      )}
      {drinks && (
        <Sheet title="Drinks and salt" onClose={() => setDrinks(false)}>
          <div className="space-y-3">
            <DrinksCard s={s} say={say} />
            <ElectrolytesNowCard s={s} say={say} />
          </div>
        </Sheet>
      )}
      {menu && (
        <MenuSheet
          onClose={() => setMenu(false)}
          items={[
            { label: 'Week plan', icon: <CalendarIcon />, detail: planLabel(s.plan), onPick: () => onView('planner') },
            { label: 'What happens as you fast', icon: <InfoIcon />, onPick: () => onView('stages') },
            !!running && { label: 'Change start or goal', icon: <PencilIcon />, onPick: () => setEditing(running) },
            { label: 'Drinks and salt', icon: <CupIcon />, onPick: () => setDrinks(true) },
          ]}
        />
      )}
      <Toast toast={toast} onUndo={undo} />
    </div>
  )
}

type Say = (message: string, undo?: () => Promise<void>) => void

// ---------- The live fast ----------

/** One of the rows under the ring: a round picture, what it is, and how it stands now. */
function FastRow({ tone, icon, title, detail, when, onClick, label }: { tone: Tone; icon: ReactNode; title: string; detail: string; when?: string; onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} aria-label={label} className="flex min-h-16 w-full items-center gap-3 py-2 text-left">
      <Round tone={tone}>{icon}</Round>
      <span className="min-w-0 flex-1">
        <span className="block text-name font-medium">{title}</span>
        <span className="block text-sm text-muted">{detail}</span>
      </span>
      {when && <span className="shrink-0 text-xs text-muted">{when}</span>}
    </button>
  )
}

/** Today's drinks in a few words: "1 Coffee, 2 Broth". */
function DrinksRow({ onClick }: { onClick: () => void }) {
  const today = todayStr()
  const counts = useLiveQuery(() => drinksOn(today), [today]) ?? {}
  const had = Object.entries(counts).filter(([, n]) => n > 0)
  return <FastRow tone="yellow" icon={<CupIcon filled />} title="Drinks and salt" detail={had.length ? `${had.map(([d, n]) => `${n} ${buttonName(d).toLowerCase()}`).join(', ')} today` : 'Nothing yet today'} onClick={onClick} />
}

function NextFast({ next, onPlanner }: { next?: Planned; onPlanner: () => void }) {
  return <FastRow tone="blue" icon={<CalendarIcon filled />} title="Week plan" detail={next ? `Next fast: ${nextFastWords(next)}` : 'No fast planned yet'} onClick={onPlanner} />
}

function LiveFast({ fast, now, s, next, onStages, onEdit, onFeel, onEnd, onBreak, fasts, onEditPast, onPlanner, onDrinks }: { fast: Fast; now: number; s: FastingSettings; next?: Planned; onStages: () => void; onEdit: () => void; onFeel: () => void; onEnd: () => void; onBreak: () => void; fasts: Fast[]; onEditPast: (f: Fast) => void; onPlanner: () => void; onDrinks: () => void }) {
  const length = lengthOf(fast, now)
  const reached = goalReached(fast, now)
  const checkIn = useLiveQuery(async () => {
    const last = await lastCheckInFor(fast)
    return { due: s.checkInHours > 0 && last + s.checkInHours * HOUR <= Date.now(), last: last > fast.start ? last : undefined }
  }, [fast.id, s.checkInHours, now])
  return (
    <>
      <div className="px-page pt-4 short:pt-2 desk:grid desk:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] desk:items-start desk:gap-8">
        <div className="flex flex-col items-center gap-4">
          <div className="fast-ring">
            <FastRing size={256} stroke={20} share={length / (fast.goalHours * HOUR)} label={`Fast progress: ${hm(length).replace(' h', ' hours').replace(' m', ' minutes')} of ${fast.goalHours} hours`}>
              <span className="text-sm text-muted">{reached ? 'Goal reached' : "You're fasting"}</span>
              <span className="text-4xl font-medium tabular-nums">{clockLength(length)}</span>
              <span className="text-sm text-muted">{reached ? `${fastName(fast)}, ${hm(length)}` : `${hm(goalEnd(fast) - now)} to go`}</span>
            </FastRing>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 text-center">
            {[
              ['Started', fast.start],
              [reached ? 'Goal was' : 'Ends', goalEnd(fast)],
            ].map(([label, at]) => (
              <button key={label} onClick={onEdit} className="rounded-card bg-soft px-3 py-3">
                <span className="block text-xs text-muted">{label}</span>
                <span className="block text-base font-medium">
                  {weekday(at as number)} {fullTime(at as number)}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 desk:mt-0">
          <FastRow tone="teal" icon={<MoonIcon filled />} title={stageLine(length / HOUR)} detail="What your body is doing now" onClick={onStages} />
          <FastRow
            tone="purple"
            icon={<MoodIcon filled />}
            title="How do you feel?"
            detail={checkIn?.due ? 'Time for a check-in' : checkIn?.last ? 'Last check-in' : 'Not checked in yet'}
            when={checkIn?.last ? fullTime(checkIn.last) : undefined}
            onClick={onFeel}
          />
          <DrinksRow onClick={onDrinks} />
          <NextFast next={next} onPlanner={onPlanner} />
          {s.saltHours > 0 && length / HOUR >= s.saltHours && (
            <p className="mt-2 rounded-card bg-blue px-4 py-3 text-base text-blue-ink">Past {s.saltHours} hours: a pinch of salt in water keeps headaches away.</p>
          )}
          <Button variant="soft" onClick={onBreak} className="my-3">
            End fast and break it gently
          </Button>
          <PastFasts fasts={fasts} now={now} onEdit={onEditPast} />
          {!isDesktop() ? null : (
            <BigButton danger onClick={onEnd} className="mt-4 max-w-sm">
              <StopIcon filled />
              End fast
            </BigButton>
          )}
        </div>
      </div>
      {!isDesktop() && (
        <MainAction>
          <BigButton danger onClick={onEnd}>
            <StopIcon filled />
            End fast
          </BigButton>
        </MainAction>
      )}
    </>
  )
}

function NotFasting({ now, s, next, fasts, onPlanner, onEditPast, say, onDrinks }: { now: number; s: FastingSettings; next?: Planned; fasts: Fast[]; onPlanner: () => void; onEditPast: (f: Fast) => void; say: Say; onDrinks: () => void }) {
  const last = fasts.filter((f) => f.end !== undefined).at(-1)
  const suggested = useLiveQuery(() => goalFor(Date.now(), s), [JSON.stringify(s)])
  const [type, setType] = useState<FastType | null>(null)
  const [custom, setCustom] = useState('30')
  const picked = type ?? suggested?.type ?? '16:8'
  const hours = picked === 'custom' ? Math.max(1, Number(custom) || 0) : picked === suggested?.type ? suggested.hours : FAST_TYPES.find((t) => t.id === picked)!.hours
  const start = (
    <BigButton
      onClick={() =>
        void startFast(hours, picked === 'custom' ? typeFor(hours) : picked).then(() => {
          say(`Started a ${fastName({ type: picked, goalHours: hours })}`)
        })
      }
    >
      <ClockIcon />
      Start fast
    </BigButton>
  )
  return (
    <>
      <div className="space-y-4 px-page pt-4 desk:max-w-2xl">
        <Card className="space-y-3 p-5">
          <div>
            <h2 className="text-screen font-medium">You're not fasting</h2>
            <p className="mt-0.5 text-base text-muted">{s.auto ? 'Your last food of the day starts a fast by itself. Or start one now.' : 'Pick how long, then start.'}</p>
          </div>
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
        </Card>
        {isDesktop() && <div className="max-w-sm">{start}</div>}
        <div>
          {last && (
            <FastRow
              tone="teal"
              icon={<ClockIcon filled />}
              title={`Last fast, ${hm(lengthOf(last))}`}
              detail={`${goalReached(last) ? 'Goal reached' : `Goal was ${last.goalHours} hours`}, ended ${weekday(last.end!)} ${fullTime(last.end!)}`}
              onClick={() => onEditPast(last)}
            />
          )}
          <DrinksRow onClick={onDrinks} />
          <NextFast next={next} onPlanner={onPlanner} />
        </div>
        <PastFasts fasts={fasts} now={now} onEdit={onEditPast} />
      </div>
      {!isDesktop() && <MainAction>{start}</MainAction>}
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
            className="flex h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl bg-page px-0.5 text-xs font-bold desk:text-xs"
          >
            <span className="max-w-full truncate">{buttonName(d)}</span>
            <span className={`text-xs font-semibold ${counts[d] ? 'text-brand' : 'text-muted'}`}>{counts[d] ? `×${counts[d]}` : '+'}</span>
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
      <ul  aria-label="Recent fasts">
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

function HungerSheet({ fast, now, s, onClose, onSaved, onElectrolytes, say }: { fast: Fast; now: number; s: FastingSettings; onClose: () => void; onSaved: () => void; onElectrolytes: () => void; say: Say }) {
  const [hunger, setHunger] = useState<Hunger | null>(null)
  const [feelings, setFeelings] = useState<Feeling[]>([])
  const tea = s.drinks.find((d) => /\btea\b/i.test(d))
  const toggle = (f: Feeling) => setFeelings((list) => (list.includes(f) ? list.filter((x) => x !== f) : [...list, f]))
  return (
    <Sheet title="How do you feel?" onClose={onClose}>
      <p className="-mt-3 mb-4 text-sm text-muted">
        {hm(lengthOf(fast, now))} into your {fastName(fast)}
      </p>
      <p className="mb-2 text-xs font-bold tracking-wider text-muted">Hunger</p>
      <div role="group" aria-label="Hunger" className="grid grid-cols-5 gap-1.5">
        {HUNGER.map((h, i) => (
          <button key={h} aria-pressed={hunger === i} onClick={() => setHunger(i as Hunger)} className={`h-11 rounded-control text-sm font-bold ${hunger === i ? 'bg-brand text-on-brand' : 'bg-page text-ink'}`}>
            {h}
          </button>
        ))}
      </div>
      <p className="mt-4 mb-2 text-xs font-bold tracking-wider text-muted">Anything else?</p>
      <div role="group" aria-label="Anything else?" className="flex flex-wrap gap-2">
        {FEELINGS.map((f) => (
          <button key={f.id} aria-pressed={feelings.includes(f.id)} onClick={() => toggle(f.id)} className={`min-h-11 rounded-full px-4 text-sm font-bold ${feelings.includes(f.id) ? 'bg-brand text-on-brand' : 'bg-soft text-brand'}`}>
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
      <TopBar title="What's happening" onBack={onBack} backLabel={fast ? 'Back to my fast' : 'Back to fasting'} />
      <ol className="space-y-2 px-page pt-1 desk:max-w-2xl">
        {STAGES.map((st) => {
          const on = here === st
          return (
            <li key={st.at} aria-current={on ? 'step' : undefined} className={`rounded-card px-4 py-3.5 ${on ? 'bg-accent-soft' : 'bg-soft'}`}>
              <div className="flex gap-3">
                <span className={`w-16 shrink-0 text-sm font-extrabold ${on ? 'text-accent' : 'text-muted'}`}>{stageLabel(st)}</span>
                <span className="min-w-0">
                  <span className="block font-bold">{st.name}</span>
                  <span className="block text-sm text-muted">{st.text}</span>
                  {on && <span className="mt-1.5 inline-block rounded-full bg-brand px-2.5 py-1 text-xs font-bold text-on-brand">You're about here</span>}
                </span>
              </div>
            </li>
          )
        })}
      </ol>
      <p className="px-page pt-4 text-sm text-muted">As Dr. Jason Fung explains it{fast ? `. You are ${hm(lengthOf(fast, now))} in.` : '.'}</p>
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
      <TopBar title={BREAK.title} onBack={fromGuide ?? onDone} backLabel={fromGuide ? 'Back to the guide' : 'Back to fasting'} />
      {fast && ended ? (
        <div className="flex flex-col items-center px-page pt-2 text-center">
          <p className="text-sm text-muted">Fast complete</p>
          <p className="text-display font-extrabold tracking-tight tabular-nums">{hm(lengthOf(fast))}</p>
          <p className="mt-1 text-sm text-muted">Goal was {fast.goalHours} hours</p>
        </div>
      ) : null}
      <div className="mx-auto space-y-2.5 px-page pt-4 desk:max-w-2xl">
        <div>
          {fast && !ended && <p className="text-sm font-bold text-brand">Fasting for {hm(lengthOf(fast, now))}</p>}
          <p className="mt-1 text-sm text-muted">{BREAK.intro}</p>
        </div>
        <BreakSteps fast={fast} say={say} onEnd={onEnd} />
        {!!usual?.length && (
          <Card className="px-4 pt-3.5">
            <h2 className="font-extrabold">Your usual ways to break a fast</h2>
            <ul >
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
      <TopBar
        title={thisWeek ? 'This week' : weekStart < weekStartOf(todayStr()) ? 'That week' : 'Coming week'}
        onBack={onBack}
        backLabel="Back to fasting"
        right={
          <div className="flex shrink-0 gap-2">
            <button aria-label="Previous week" onClick={() => setWeekStart(shiftDay(weekStart, -7))} className="flex size-11 items-center justify-center rounded-full text-ink">
              <ChevronLeftIcon />
            </button>
            <button aria-label="Next week" onClick={() => setWeekStart(shiftDay(weekStart, 7))} className="flex size-11 items-center justify-center rounded-full text-ink">
              <ChevronRightIcon />
            </button>
          </div>
        }
      />
      <div className="px-page desk:max-w-2xl">
        <p className="mb-3 text-base text-muted">
          {range}, {list.length} fast{list.length === 1 ? '' : 's'} planned, {Math.round(total * 10) / 10} hours
        </p>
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
          <ul  aria-label="Days of the week">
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

import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import LoadingWords from './LoadingWords.tsx'
import Sheet from './Sheet.tsx'
import { PillsRow } from './Pills.tsx'
import { ChevronLeftIcon, ChevronRightIcon } from './icons.tsx'
import { Button, Card, LinkButton } from './ui.tsx'
import { DEFAULT_SETTINGS, MICROS, getSettings, saveSettings, type Entry, type Micro, type PillRow, type ProfileSettings } from '../services/db.ts'
import { shiftDate, todayStr } from '../services/dates.ts'
import {
  AGE_BANDS,
  DAYS_NEEDED,
  MICRO,
  enoughKnown,
  fillMicros,
  foodMicros,
  fullDays,
  helpersFor,
  howKnown,
  myGoals,
  openNutrients,
  recentEntries,
  report,
  showMicro,
  sourcesOf,
  sumMicro,
  type AgeBand,
  type FoodMicros,
  type MicroReport,
  type NutrientSex,
} from '../services/micros.ts'
import { takenOn } from '../services/pills.ts'
import { useBackButton } from '../services/native.ts'

const percent = (part: number, whole: number): number => Math.round((part / whole) * 100)

function Bar({ share, low = false, unknown = false }: { share: number; low?: boolean; unknown?: boolean }) {
  return (
    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-soft" style={unknown ? { background: 'repeating-linear-gradient(45deg, var(--color-line) 0 5px, var(--color-soft) 5px 10px)' } : undefined}>
      {!unknown && <div className={`h-full rounded-full ${low ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} />}
    </div>
  )
}

/** Which foods use estimates, and which have nothing. */
function HowKnownSheet({ guessed, without, onClose }: { guessed: string[]; without: string[]; onClose: () => void }) {
  const list = (title: string, words: string, names: string[]) =>
    names.length > 0 && (
      <section>
        <h3 className="font-bold">{title}</h3>
        <p className="text-sm text-muted">{words}</p>
        <ul className="mt-1 divide-y divide-line">
          {names.map((name) => (
            <li key={name} className="py-2.5 text-sm break-words">
              {name}
            </li>
          ))}
        </ul>
      </section>
    )
  return (
    <Sheet title="Where the numbers come from" onClose={onClose}>
      <div className="space-y-5">
        {list('Estimated', "These don't list some or all of their vitamins and minerals, so the AI estimates those from the name, the macros and, for a recipe, the ingredients. A real label or a plain food from search is more exact.", guessed)}
        {list('No numbers yet', "These aren't counted, and aren't treated as zero. New foods get an estimate a few seconds after you log them, when you're online. A name that says what the food is helps.", without)}
      </div>
    </Sheet>
  )
}

const KEY = 'food-log-vitamins-open'
const readOpen = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}

/** Today: what I'm lowest on so far, and foods that would help. */
export function NutrientsToday({ entries, settings, date }: { entries: Entry[]; settings: ProfileSettings; date: string }) {
  const [open, setOpen] = useState(readOpen)
  const [missingOpen, setMissingOpen] = useState(false)
  const today = date === todayStr()
  const foods = useLiveQuery(() => foodMicros(entries), [entries])
  const taken = useLiveQuery(() => takenOn(date), [date])
  const { goals } = myGoals(settings)

  const eaten = entries.filter((e) => !e.pending)
  const calorieShare = settings.calories > 0 ? eaten.reduce((s, e) => s + e.calories, 0) / settings.calories : 1
  const rows = foods && taken
    ? MICROS.map((key) => ({ key, goal: goals[key], sum: sumMicro(key, eaten, foods, taken) }))
        .filter((r) => (r.sum.known > 0 && enoughKnown(r.sum)) || r.sum.total >= r.goal)
        .map((r) => ({ ...r, part: r.sum.total / r.goal }))
        .sort((a, b) => a.part - b.part)
        .slice(0, 4)
        // Behind only when it lags the food eaten so far, so a morning doesn't look like a problem.
        .map((r) => ({ ...r, behind: r.part < 0.8 && r.part < Math.min(1, calorieShare) * 0.7 }))
    : []
  const helping: { key: Micro; food: ReturnType<typeof helpersFor>[number] }[] = []
  for (const r of rows) {
    const food = r.behind && helping.length < 2 ? helpersFor(r.key).find((h) => !helping.some((x) => x.food.name === h.name)) : undefined
    if (food) helping.push({ key: r.key, food })
  }
  const how = foods ? howKnown(eaten, foods) : { count: 0, guessed: [], without: [] }
  const day = today ? 'today' : 'this day'

  const toggle = () => {
    setOpen(!open)
    try {
      localStorage.setItem(KEY, open ? '0' : '1')
    } catch {
      // Remembering is only a convenience.
    }
  }

  return (
    <section aria-label="Vitamins and minerals" className="rounded-card border border-line bg-card px-card shadow-card">
      <button onClick={toggle} aria-expanded={open} className="flex w-full items-center justify-between py-3 text-left text-sm font-bold">
        Vitamins & minerals
        <ChevronRightIcon className={`size-4 text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="pb-card">
          <p className="text-xs text-muted">
            {!eaten.length && !rows.length
              ? `Nothing logged ${today ? 'yet today' : 'this day'}.`
              : !foods
                ? 'Adding it up…'
                : rows.length
                  ? `The lowest ${today ? 'so far today' : 'this day'}, from your food${taken?.length ? ' and pills' : ''}`
                  : `Can't tell ${day} yet: too few of your foods have vitamin and mineral numbers.`}
          </p>
          <ul>
            {rows.map((r) => (
              <li key={r.key} className="mt-3 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="font-bold">{MICRO[r.key].label}</span>
                  <span className={`tabular-nums ${r.behind ? 'font-bold text-warn' : ''}`}>
                    {r.sum.guessed > 0 && '~'}
                    {showMicro(r.key, r.sum.total).replace(/ \S+$/, '')} of {showMicro(r.key, r.goal)}
                    {r.part >= 1 ? ' ✓' : ''}
                  </span>
                </div>
                <Bar share={r.part} low={r.behind} />
              </li>
            ))}
          </ul>
          {today && helping.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <h3 className="text-sm font-bold">What would help today</h3>
              <ul>
                {helping.map(({ key, food }) => (
                  <li key={key} className="mt-2 flex items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="block">{food.name}</span>
                      <span className="block text-xs text-muted">
                        {food.portion} · {food.kcal} kcal
                      </span>
                    </span>
                    <span className="text-right font-bold text-accent tabular-nums">
                      +{showMicro(key, food.amount)} {MICRO[key].label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {how.guessed.length + how.without.length > 0 && (
            <p className="mt-3 text-xs text-muted">
              {[how.guessed.length > 0 && `~ includes AI estimates for ${how.guessed.length} of your ${how.count} food${how.count === 1 ? '' : 's'}.`, how.without.length > 0 && `${how.without.length} of ${how.count} ${how.without.length === 1 ? 'has' : 'have'} no numbers yet.`].filter(Boolean).join(' ')}{' '}
              <button type="button" onClick={() => setMissingOpen(true)} className="py-1 font-bold text-accent">
                See which
              </button>
            </p>
          )}
          <div className="mt-4 border-t border-line pt-3">
            <PillsRow date={date} />
          </div>
          <Button size="md" variant="soft" className="mt-3 w-full" onClick={openNutrients}>
            See all
          </Button>
        </div>
      )}
      {missingOpen && <HowKnownSheet {...how} onClose={() => setMissingOpen(false)} />}
    </section>
  )
}

const chip = (on: boolean) => `h-11 rounded-control border text-sm font-bold ${on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-card'}`

/** The goals differ by age and sex. */
function GoalsSheet({ settings, onClose }: { settings: ProfileSettings; onClose: () => void }) {
  const mine = myGoals(settings)
  const [sex, setSex] = useState<NutrientSex | undefined>(mine.sex)
  const [age, setAge] = useState<AgeBand | undefined>(mine.age)
  return (
    <Sheet title="Who are the goals for?" onClose={onClose}>
      <div className="space-y-4">
        <div role="group" aria-label="Sex" className="grid grid-cols-2 gap-2">
          {(['male', 'female'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={sex === s} onClick={() => setSex(s)} className={chip(sex === s)}>
              {s === 'male' ? 'Man' : 'Woman'}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Age" className="grid grid-cols-2 gap-2">
          {AGE_BANDS.map((b) => (
            <button key={b.id} type="button" aria-pressed={age === b.id} onClick={() => setAge(b.id)} className={chip(age === b.id)}>
              {b.label}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">These are the usual US goals for healthy adults. Pregnancy, breastfeeding, being under 19 and some health conditions change them, so ask your doctor. Only you see this.</p>
        <Button disabled={!sex || !age} onClick={() => void saveSettings({ nutrientSex: sex, nutrientAge: age }).then(onClose)}>
          Save
        </Button>
      </div>
    </Sheet>
  )
}

const NotADiagnosis = () => (
  <p className="rounded-card bg-warn-soft px-card py-3 text-sm text-warn">
    <b>Low in your food isn't the same as a deficiency.</b> Only a blood test can show that. Ask your doctor. Pills count on the days you mark them taken.
  </p>
)

function Group({ title, tone = '', note, rows, days, onOpen }: { title: string; tone?: string; note?: string; rows: MicroReport[]; days: number; onOpen: (key: Micro) => void }) {
  if (!rows.length) return null
  return (
    <Card className="p-card">
      <h2 className={`text-title font-extrabold tracking-tight ${tone}`}>{title}</h2>
      {note && <p className="text-sm text-muted">{note}</p>}
      <ul className="mt-1 divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key}>
            <button type="button" onClick={() => onOpen(r.key)} className="w-full py-3 text-left text-sm">
              <span className="flex items-center justify-between gap-2">
                <span className="font-bold">{MICRO[r.key].label}</span>
                <span className="flex items-center gap-1.5">
                  <span className={r.verdict === 'unknown' ? 'text-xs text-muted' : `tabular-nums ${r.verdict === 'low' ? 'font-bold text-warn' : ''}`}>
                    {r.verdict === 'unknown' ? (r.foods ? `known for ${r.known} of ${r.foods} foods` : 'nothing logged') : `${r.guessed ? '~' : ''}${percent(r.average, r.goal)}%`}
                  </span>
                  <ChevronRightIcon className="size-4 text-muted" />
                </span>
              </span>
              <Bar share={r.average / r.goal} low={r.verdict === 'low'} unknown={r.verdict === 'unknown'} />
              {r.verdict === 'low' && (
                <span className="mt-1 block text-xs text-muted">
                  Low on {r.lowDays} of {days} days
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Detail({ r, days, foods, taken, words, range }: { r: MicroReport; days: Entry[][]; foods: FoodMicros; taken: PillRow[]; words: string; range: number }) {
  const dates = new Set(days.map((d) => d[0].date))
  const sources = sourcesOf(r.key, days.flat(), foods, taken.filter((p) => dates.has(p.date!)))
  const helpers = helpersFor(r.key)
  const { label, what } = MICRO[r.key]
  return (
    <>
      <Card className="p-card">
        {r.known > 0 || r.average > 0 ? (
          <>
            <p className={`text-stat font-extrabold tabular-nums ${r.verdict === 'low' ? 'text-warn' : ''}`}>
              {r.verdict === 'unknown' ? 'At least ' : r.guessed > 0 ? '~' : ''}
              {showMicro(r.key, r.average)} <span className="text-sm font-normal text-muted">a day, on average</span>
            </p>
            <Bar share={r.average / r.goal} low={r.verdict === 'low'} unknown={r.verdict === 'unknown'} />
          </>
        ) : (
          <p className="font-bold">No numbers for this yet</p>
        )}
        <p className="mt-2 text-sm text-muted">
          The goal is {showMicro(r.key, r.goal)} a day, {words}.
        </p>
        {r.foods > 0 && (
          <p className="mt-1 text-sm text-muted">
            Known for {r.known} of the {r.foods} foods you logged{r.guessed > 0 ? `, ${r.guessed === r.known ? 'all' : r.guessed} of them AI estimates` : ''}.{r.verdict === 'unknown' && days.length >= DAYS_NEEDED ? " That's too few to say if you're low." : r.known < r.foods && r.verdict !== 'enough' ? ' The rest could add some more.' : ''}
          </p>
        )}
        <p className="mt-2 text-sm">{what}</p>
      </Card>
      {sources.length > 0 && (
        <Card className="p-card">
          <h2 className="text-title font-extrabold tracking-tight">Where yours came from</h2>
          <p className="text-sm text-muted">Added up over the last {range} days</p>
          <ul className="mt-1 divide-y divide-line text-sm">
            {sources.map((s, i) => (
              <li key={i} className="flex justify-between gap-3 py-2.5">
                <span className="font-bold break-words">
                  {s.name}
                  {s.pill && <span className="font-normal text-muted"> · pill</span>}
                </span>
                <span className="shrink-0 tabular-nums">{s.guess && '~'}{showMicro(r.key, s.amount)}</span>
              </li>
            ))}
          </ul>
          {sources.some((s) => s.guess) && <p className="mt-1 text-xs text-muted">~ is an AI estimate.</p>}
        </Card>
      )}
      <Card className="p-card">
        <h2 className="text-title font-extrabold tracking-tight">Foods with a lot of it</h2>
        <ul aria-label={`Foods with a lot of ${label}`} className="mt-1 divide-y divide-line text-sm">
          {helpers.map((h) => (
            <li key={h.name} className="flex items-center justify-between gap-3 py-2.5">
              <span>
                <span className="block font-bold">{h.name}</span>
                <span className="block text-xs text-muted">
                  {h.portion} · {h.kcal} kcal
                </span>
              </span>
              <span className="shrink-0 font-bold text-accent tabular-nums">{showMicro(r.key, h.amount)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

/** Everything over the last 7 or 30 days: often low, close, enough, or can't tell. Tap one to see why. */
export default function NutrientsScreen({ onClose }: { onClose: () => void }) {
  const [range, setRange] = useState<7 | 30>(7)
  const [picked, setPicked] = useState<Micro | null>(null)
  const [goalsOpen, setGoalsOpen] = useState(false)
  const [missingOpen, setMissingOpen] = useState(false)
  const back = () => (picked ? setPicked(null) : onClose())
  useBackButton(back)
  const settings = useLiveQuery(getSettings) ?? DEFAULT_SETTINGS
  const entries = useLiveQuery(() => recentEntries(range), [range])
  const foods = useLiveQuery(() => (entries ? foodMicros(entries) : undefined), [entries])
  const taken = useLiveQuery(() => takenOn(shiftDate(todayStr(), -range), todayStr()), [range])
  /** Still getting estimates for foods that have none. */
  const [filling, setFilling] = useState(true)
  useEffect(() => {
    let here = true
    void recentEntries(30)
      .then(fillMicros)
      .finally(() => here && setFilling(false))
    return () => void (here = false)
  }, [])

  const { goals, words, sex, age } = myGoals(settings)
  const days = useMemo(() => fullDays(entries ?? [], settings.calories, todayStr()), [entries, settings.calories])
  const rows = useMemo(() => (foods && taken ? report(days, foods, goals, taken).sort((a, b) => a.average / a.goal - b.average / b.goal) : []), [days, foods, goals, taken])
  const how = foods ? howKnown(days.flat(), foods) : { count: 0, guessed: [], without: [] }
  const row = rows.find((r) => r.key === picked)
  const of = (v: MicroReport['verdict']) => rows.filter((r) => r.verdict === v)

  return (
    <div key={picked ?? 'all'} data-nutrients role="dialog" aria-label="Vitamins and minerals" className="fixed inset-0 z-50 overflow-y-auto bg-page text-ink" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}>
      <div className="mx-auto md:max-w-app">
        <header className="sticky top-0 z-10 border-b border-line bg-card px-page pt-2 pb-3">
          <button onClick={back} aria-label={picked ? 'Back to vitamins and minerals' : 'Close vitamins and minerals'} className="flex h-10 items-center gap-1 text-sm font-bold text-accent">
            <ChevronLeftIcon className="size-4" />
            {picked ? 'Vitamins & minerals' : 'Back'}
          </button>
          <h1 className="text-stat font-extrabold tracking-tight">{picked ? MICRO[picked].label : 'Vitamins & minerals'}</h1>
        </header>
        <div className="space-y-3 px-page pt-4">
          <div role="group" aria-label="Time range" className="flex rounded-full bg-soft p-1">
            {([7, 30] as const).map((d) => (
              <button key={d} type="button" aria-pressed={range === d} onClick={() => setRange(d)} className={`flex-1 rounded-full px-2 py-1.5 text-sm font-bold ${range === d ? 'bg-card text-ink' : 'text-muted'}`}>
                Last {d} days
              </button>
            ))}
          </div>
          {!foods || !taken ? (
            <LoadingWords label="Adding up your vitamins and minerals" />
          ) : row ? (
            <>
              <Detail r={row} days={days} foods={foods} taken={taken} words={words} range={range} />
              <NotADiagnosis />
            </>
          ) : (
            <>
              <Card className="p-card">
                <PillsRow date={todayStr()} />
              </Card>
              {filling && how.without.length > 0 && <p role="status" className="text-sm text-muted">Estimating the foods that don't list theirs…</p>}
              {days.length < DAYS_NEEDED ? (
                <p className="rounded-card bg-accent-soft px-card py-3 text-sm">
                  {days.length === 0 ? 'No full days logged yet.' : `${days.length} full day${days.length === 1 ? '' : 's'} logged so far.`} It takes {DAYS_NEEDED} before it can say what's low. A day counts once it's over and at least half your calories are logged.
                </p>
              ) : (
                <p className="text-sm text-muted">
                  A day, on average, over the {days.length} full day{days.length === 1 ? '' : 's'} you logged.
                </p>
              )}
              <Group title="Often low" tone="text-warn" rows={of('low')} days={days.length} onOpen={setPicked} />
              <Group title="Nearly there" rows={of('close')} days={days.length} onOpen={setPicked} />
              <Group title="Getting enough" rows={of('enough')} days={days.length} onOpen={setPicked} />
              <Group
                title="Can't tell yet"
                tone="text-muted"
                note={days.length < DAYS_NEEDED ? undefined : 'Too many of your foods have no number for these yet.'}
                rows={of('unknown')}
                days={days.length}
                onOpen={setPicked}
              />
              {how.guessed.length + how.without.length > 0 && (
                <p className="text-sm text-muted">
                  {how.guessed.length > 0 && `~ includes AI estimates for ${how.guessed.length} of ${how.count} foods. `}
                  <LinkButton onClick={() => setMissingOpen(true)}>See which</LinkButton>
                </p>
              )}
              <NotADiagnosis />
              <Card className="p-card">
                <p className="text-sm">
                  Daily goals: {words}.{!sex || !age ? ' Tell it your age and sex for goals that fit you.' : ''}
                </p>
                <Button size="md" variant="soft" className="mt-3 w-full" onClick={() => setGoalsOpen(true)}>
                  {sex && age ? 'Change' : 'Set my age and sex'}
                </Button>
              </Card>
            </>
          )}
        </div>
      </div>
      {goalsOpen && <GoalsSheet settings={settings} onClose={() => setGoalsOpen(false)} />}
      {missingOpen && <HowKnownSheet {...how} onClose={() => setMissingOpen(false)} />}
    </div>
  )
}

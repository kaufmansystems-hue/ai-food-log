import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import LoadingWords from './LoadingWords.tsx'
import FastingProgress from './FastingProgress.tsx'
import { Bars, Calendar, Line, Numbers, Ring, type Point } from './Charts.tsx'
import { ActionRow, Card, ScreenHeader } from './ui.tsx'
import { ChartIcon } from './icons.tsx'
import { openNutrients } from '../services/micros.ts'
import { CoachProgress } from './Coach.tsx'
import { BodyCard } from './BodyCard.tsx'
import { DEFAULT_SETTINGS, getSettings } from '../services/db.ts'
import { shiftDate, todayStr } from '../services/dates.ts'
import { showWeight, weightHistory, type WeightProblem } from '../services/health.ts'
import { RANGES, average, byWeek, daysIn, macroSplit, smooth, type Day, type Range } from '../services/progress.ts'

const RANGE_KEY = 'food-log-progress-range'
const readRange = (): Range => {
  try {
    const r = localStorage.getItem(RANGE_KEY) as Range | null
    return r && RANGES.some((x) => x.id === r) ? r : 'week'
  } catch {
    return 'week'
  }
}

const short = (date: string, withDay = false): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, withDay ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' })
const span: Record<Range, string> = { week: 'this week', month: 'this month', quarter: 'over 3 months', year: 'this year' }
const n = (v: number) => Math.round(v).toLocaleString()

function Section({ title, summary, children }: { title: string; summary: string; children: React.ReactNode }) {
  return (
    <Card className="p-card">
      <h2 className="text-title font-extrabold tracking-tight">{title}</h2>
      <p className="mt-0.5 mb-3 text-sm text-muted">{summary}</p>
      {children}
    </Card>
  )
}

/** How things are going: calm charts of calories, protein, macros, weight and how often I logged. */
export default function ProgressScreen() {
  const [range, setRange] = useState<Range>(readRange)
  const settings = useLiveQuery(getSettings) ?? DEFAULT_SETTINGS
  const days = useLiveQuery(() => daysIn(range), [range])
  const [weight, setWeight] = useState<Awaited<ReturnType<typeof weightHistory>> | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(RANGE_KEY, range)
    } catch {
      // Remembering the range is only a convenience.
    }
    const length = RANGES.find((r) => r.id === range)!.days
    // A week before the range too, so the 7-day average starts out right.
    const from = new Date(`${shiftDate(todayStr(), -(length - 1 + 7))}T00:00:00`).getTime()
    void weightHistory(from, Date.now()).then(setWeight)
  }, [range])

  return (
    <div>
      <ScreenHeader eyebrow="Fuel Log" title="Progress." subtitle="How your eating is going, at a glance." />
      <CoachProgress />
      <div className="px-page pt-4">
        <Card className="mb-4 px-card">
          <ul>
            <ActionRow icon={<ChartIcon />} title="Vitamins & minerals" detail="What you're often low on, and what would help" onClick={openNutrients} />
          </ul>
        </Card>
        <div role="group" aria-label="Time range" className="flex rounded-full bg-soft p-1 desk:w-fit">
          {RANGES.map((r) => (
            <button key={r.id} aria-pressed={range === r.id} onClick={() => setRange(r.id)} className={`flex-1 rounded-full px-2 py-1.5 text-sm font-bold whitespace-nowrap desk:px-4 ${range === r.id ? 'bg-accent-soft text-accent' : 'text-muted'}`}>
              {r.label}
            </button>
          ))}
        </div>
        {!days ? (
          <LoadingWords label="Working out your progress" className="mt-4" />
        ) : (
          <Charts days={days} range={range} targets={settings} weight={weight} fastingMode={settings.fastingMode === true} />
        )}
        <BodyCard settings={settings} length={RANGES.find((r) => r.id === range)!.days} />
      </div>
    </div>
  )
}

function Charts({ days, range, targets, weight, fastingMode }: { days: Day[]; range: Range; targets: { calories: number; protein: number }; weight: Awaited<ReturnType<typeof weightHistory>> | null; fastingMode: boolean }) {
  const logged = days.filter((d) => d.count > 0)
  const shown = range === 'year' ? byWeek(days) : days
  const label = (d: Day) => (range === 'year' ? short(d.date) : range === 'week' ? new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' }) : short(d.date))
  const per = range === 'year' ? 'a day, by week' : 'a day'

  if (!logged.length)
    return (
      <Card className="mt-4 p-card text-center">
        <p className="font-bold">Nothing logged {span[range]} yet.</p>
        <p className="mt-1 text-sm text-muted">Your charts fill in as you log food.</p>
      </Card>
    )

  const avgCal = average(days, 'calories')!
  const avgPro = average(days, 'protein')!
  const overDays = logged.filter((d) => (d.calories ?? 0) > targets.calories).length
  const calDiff = avgCal - targets.calories
  const proDiff = Math.round(avgPro - targets.protein)
  const split = macroSplit(days)
  const calPoints: Point[] = shown.map((d) => ({ label: label(d), value: d.calories === null ? null : Math.round(d.calories), detail: d.calories === null ? undefined : d.calories > targets.calories ? `${n(d.calories - targets.calories)} over target` : `${n(targets.calories - d.calories)} under target` }))
  const proPoints: Point[] = shown.map((d) => ({ label: label(d), value: d.protein === null ? null : Math.round(d.protein), detail: d.protein === null ? undefined : `target ${targets.protein} g` }))

  return (
    <div className="mt-4 space-y-3 desk:grid desk:grid-cols-2 desk:items-start desk:gap-4 desk:space-y-0">
      <Section
        title="Calories"
        summary={`You averaged ${n(avgCal)} kcal ${per} ${span[range]}, ${n(Math.abs(calDiff))} ${calDiff > 0 ? 'over' : 'under'} your target. ${overDays === 0 ? 'No days went over.' : `${overDays} day${overDays === 1 ? '' : 's'} went over.`}`}
      >
        <Bars points={calPoints} target={targets.calories} unit="kcal" name="Calories per day, with the target line" />
        <Numbers head={['Day', 'kcal', 'vs target']} rows={shown.filter((d) => d.calories !== null).map((d) => [short(d.date, true), n(d.calories!), `${d.calories! > targets.calories ? '+' : '−'}${n(Math.abs(d.calories! - targets.calories))}`])} />
      </Section>

      <Section title="Protein" summary={`You averaged ${n(avgPro)} g protein ${per} ${span[range]}, ${Math.abs(proDiff)} g ${proDiff >= 0 ? 'over' : 'under'} target.`}>
        <Line points={proPoints} target={targets.protein} unit="g" name="Protein per day, with the target line" />
        <Numbers head={['Day', 'Protein']} rows={shown.filter((d) => d.protein !== null).map((d) => [short(d.date, true), `${n(d.protein!)} g`])} />
      </Section>

      {split && (
        <Section title="Macro split" summary={`Of your calories ${span[range]}, ${split.protein}% came from protein, ${split.carbs}% from carbs and ${split.fat}% from fat.`}>
          <Ring
            name="Share of calories from protein, carbs and fat"
            center={
              <>
                <span className="text-stat font-extrabold tabular-nums">{n(avgCal)}</span>
                <span className="text-[10px] text-muted">kcal a day</span>
              </>
            }
            parts={[
              { label: 'Protein', value: split.protein, color: 'var(--color-chart-protein)', detail: `${n(avgPro)} g a day` },
              { label: 'Carbs', value: split.carbs, color: 'var(--color-chart-carbs)', detail: `${n(average(days, 'carbs')!)} g a day` },
              { label: 'Fat', value: split.fat, color: 'var(--color-chart-fat)', detail: `${n(average(days, 'fat')!)} g a day` },
            ]}
          />
        </Section>
      )}

      <Section title="Averages" summary={`A day ${span[range]}, over the ${logged.length} day${logged.length === 1 ? '' : 's'} you logged.`}>
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              ['Calories', average(days, 'calories'), 'kcal'],
              ['Protein', average(days, 'protein'), 'g'],
              ['Carbs', average(days, 'carbs'), 'g'],
              ['Fat', average(days, 'fat'), 'g'],
              ['Fiber', average(days, 'fiber'), 'g'],
              ['Sugar', average(days, 'sugar'), 'g'],
              ['Sodium', average(days, 'sodium'), 'mg'],
            ] as const
          ).map(([name, value, unit]) => (
            <div key={name} className="rounded-control bg-page px-2 py-2.5">
              <p className="text-xs text-muted">{name}</p>
              <p className="text-title font-extrabold tabular-nums">{value === null ? '–' : n(value)}</p>
              <p className="text-[10px] text-muted">{value === null ? 'not known' : unit}</p>
            </div>
          ))}
        </div>
      </Section>

      <FastingProgress range={range} mode={fastingMode} />

      <WeightSection weight={weight} days={days} range={range} />

      <Section title="Consistency" summary={`You logged something on ${logged.length} of ${days.length} days ${span[range]}.`}>
        <Calendar days={days.map((d) => ({ date: d.date, logged: d.count > 0 }))} name={`Days with food logged: ${logged.length} of ${days.length}`} />
      </Section>
    </div>
  )
}

const WEIGHT_WHY: Record<WeightProblem, string> = {
  not_app: 'Weight comes from Health Connect, so it only shows in the Android app, on the phone owner\'s phone. It is never synced or saved, so it can\'t show here.',
  not_owner: 'Weight is only shown on the phone owner\'s own phone, for their profile. It is never synced or saved.',
  not_shared: 'Turn on Weight under Health Connect in Settings to see your weight trend here.',
  needs_update: 'The weight chart needs the next app update. Once it\'s installed, your weight trend shows here.',
  none: 'No weight readings in Health Connect for this time yet.',
}

function WeightSection({ weight, days, range }: { weight: Awaited<ReturnType<typeof weightHistory>> | null; days: Day[]; range: Range }) {
  if (!weight) return null
  if ('problem' in weight)
    return (
      <Section title="Weight" summary="Your weight trend, from Health Connect.">
        <p className="rounded-control bg-page px-3 py-2 text-sm text-muted">{WEIGHT_WHY[weight.problem]}</p>
      </Section>
    )
  const toUnit = (kg: number) => (weight.unit === 'kg' ? kg : kg * 2.20462)
  const trend = smooth(weight.points.map((p) => ({ at: p.at, value: toUnit(p.kg) })))
  // One point a day: that day's last reading, and the smoothed value at it.
  const pts: Point[] = []
  const tr: Point[] = []
  for (const d of days) {
    const same = weight.points.filter((p) => new Date(p.at).toLocaleDateString('en-CA') === d.date)
    const last = same.at(-1)
    const t = last && trend.find((x) => x.at === last.at)
    pts.push({ label: short(d.date), value: last ? Math.round(toUnit(last.kg) * 10) / 10 : null, detail: t ? `7-day average ${Math.round(t.value * 10) / 10} ${weight.unit}` : undefined })
    tr.push({ label: short(d.date), value: t ? Math.round(t.value * 10) / 10 : null })
  }
  const known = tr.filter((p) => p.value !== null)
  const first = known[0]?.value
  const last = known.at(-1)?.value
  const summary = first !== undefined && last !== undefined && first !== null && last !== null ? `Your 7-day average went from ${first} to ${last} ${weight.unit} ${span[range]}.` : 'Your weight trend, from Health Connect.'
  return (
    <Section title="Weight" summary={summary}>
      <Line points={pts} trend={tr} unit={weight.unit} name="Weight, with a 7-day average line" fromZero={false} />
      <p className="mt-1 text-xs text-muted">Dots are readings; the line is the 7-day average. Only on this phone, never synced or saved. Latest: {showWeight(weight.points.at(-1)!.kg, weight.unit)}.</p>
    </Section>
  )
}

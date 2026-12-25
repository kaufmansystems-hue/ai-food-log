import { useEffect, useState } from 'react'
import MenuSheet, { MenuButton } from './MenuSheet.tsx'
import AccountButton from './AccountButton.tsx'
import { Toast, useToast } from './Toast.tsx'
import { openCoach } from '../services/coachNav.ts'
import { coachWeights, myUnit } from '../services/coachData.ts'
import { useLiveQuery } from 'dexie-react-hooks'
import LoadingWords from './LoadingWords.tsx'
import FastingProgress from './FastingProgress.tsx'
import { Bars, Calendar, Line, Numbers, Ring, type Point } from './Charts.tsx'
import { ActionRow, BigButton, Card, MainAction, ScreenHeader, pillClass } from './ui.tsx'
import { CalculateIcon, CoachIcon, PillIcon, ScaleIcon } from './icons.tsx'
import { openNutrients } from '../services/micros.ts'
import { CoachProgress, LogWeightSheet } from './Coach.tsx'
import { BodyCard } from './BodyCard.tsx'
import { DEFAULT_SETTINGS, getSettings } from '../services/db.ts'
import { shiftDate, todayStr } from '../services/dates.ts'
import { showWeight, weightHistory, type WeightProblem } from '../services/health.ts'
import { RANGES, average, byWeek, daysIn, macroSplit, smooth, type Day, type Range } from '../services/progress.ts'

/** Weights to draw: Health Connect on the phone owner's own phone, plus the ones typed in. */
interface Weights {
  points: { at: number; kg: number }[]
  unit: 'lb' | 'kg'
  source: 'health' | 'typed' | 'both' | 'none'
  /** Why Health Connect has nothing here. */
  problem?: WeightProblem
}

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
  const [menu, setMenu] = useState(false)
  const [weighing, setWeighing] = useState(false)
  const { toast, say, hide } = useToast()
  const length = RANGES.find((r) => r.id === range)!.days
  // A week before the range too, so the 7-day average starts out right.
  const weight = useLiveQuery(async (): Promise<Weights> => {
    const from = new Date(`${shiftDate(todayStr(), -(length - 1 + 7))}T00:00:00`).getTime()
    const [{ weights, source }, unit, health] = await Promise.all([coachWeights(length + 7), myUnit(), weightHistory(from, Date.now())])
    return { points: weights, unit, source, problem: 'problem' in health ? health.problem : undefined }
  }, [range])

  useEffect(() => {
    try {
      localStorage.setItem(RANGE_KEY, range)
    } catch {
      // Remembering the range is only a convenience.
    }
  }, [range])

  return (
    <div>
      <ScreenHeader
        title="Progress"
        right={
          <div className="flex shrink-0 items-center">
            <MenuButton onClick={() => setMenu(true)} />
            <AccountButton />
          </div>
        }
      />
      <CoachProgress />
      <div className="px-page pt-1">
        <div role="group" aria-label="Time range" className="-mx-page flex gap-2 overflow-x-auto px-page [scrollbar-width:none]">
          {RANGES.map((r) => (
            <button key={r.id} aria-pressed={range === r.id} onClick={() => setRange(r.id)} className={pillClass(range === r.id)}>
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
        <ul className="mt-4">
          <ActionRow tone="green" icon={<PillIcon />} title="Vitamins and minerals" detail="What you're often low on, and what would help" onClick={openNutrients} />
        </ul>
      </div>
      <MainAction>
        <BigButton onClick={() => setWeighing(true)}>
          <ScaleIcon />
          Log weight
        </BigButton>
      </MainAction>
      {weighing && <LogWeightSheet onClose={() => setWeighing(false)} say={say} />}
      {menu && (
        <MenuSheet
          onClose={() => setMenu(false)}
          items={[
            { label: 'Vitamins and pills', icon: <PillIcon />, onPick: openNutrients },
            settings.calories > 0 && { label: 'How much can I have?', icon: <CalculateIcon />, onPick: () => openCoach({ solver: null }) },
            !!settings.coach?.on && { label: 'Check in now', icon: <CoachIcon />, onPick: () => openCoach('checkin') },
            !!settings.coach?.on && { label: 'Past check-ins', icon: <CoachIcon />, onPick: () => openCoach('history') },
          ]}
        />
      )}
      <Toast
        toast={toast}
        onUndo={(run) => {
          hide()
          run().catch(() => say("Couldn't undo that"))
        }}
      />
    </div>
  )
}

function Charts({ days, range, targets, weight, fastingMode }: { days: Day[]; range: Range; targets: { calories: number; protein: number }; weight?: Weights; fastingMode: boolean }) {
  const logged = days.filter((d) => d.count > 0)
  const shown = range === 'year' ? byWeek(days) : days
  const label = (d: Day) => (range === 'year' ? short(d.date) : range === 'week' ? new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' }) : short(d.date))
  const per = range === 'year' ? 'a day, by week' : 'a day'

  if (!logged.length)
    return (
      <Card className="mt-4 p-5">
        <p className="text-base">Nothing logged {span[range]} yet. Log some food and your charts fill in here.</p>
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
        summary={`You averaged ${n(avgCal)} calories ${per} ${span[range]}, ${n(Math.abs(calDiff))} ${calDiff > 0 ? 'over' : 'under'} your target. ${overDays === 0 ? 'No days went over.' : `${overDays} day${overDays === 1 ? '' : 's'} went over.`}`}
      >
        <Bars points={calPoints} target={targets.calories} unit="cal" name="Calories per day, with the target line" />
        <Numbers head={['Day', 'Calories', 'vs target']} rows={shown.filter((d) => d.calories !== null).map((d) => [short(d.date, true), n(d.calories!), `${d.calories! > targets.calories ? '+' : '−'}${n(Math.abs(d.calories! - targets.calories))}`])} />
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
                <span className="text-xs text-muted">cal a day</span>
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
              ['Calories', average(days, 'calories'), 'cal'],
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
              <p className="text-xs text-muted">{value === null ? 'not known' : unit}</p>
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
  not_app: 'Weight from Health Connect only shows in the Android app, on the phone owner\'s phone. It is never synced or saved, so it can\'t show here.',
  not_owner: 'Weight from Health Connect is only shown on the phone owner\'s own phone, for their profile. It is never synced or saved.',
  not_shared: 'Turn on Weight under Health Connect in Settings to see your weight trend here.',
  needs_update: 'The weight chart needs the next app update. Once it\'s installed, your weight trend shows here.',
  none: 'No weight readings in Health Connect for this time yet.',
}

function WeightSection({ weight, days, range }: { weight?: Weights; days: Day[]; range: Range }) {
  if (!weight) return null
  if (!weight.points.length)
    return (
      <Section title="Weight" summary="Tap Log weight to start your trend.">
        {weight.problem && <p className="rounded-control bg-page px-4 py-3 text-sm text-muted">{WEIGHT_WHY[weight.problem]}</p>}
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
  const summary = first !== undefined && last !== undefined && first !== null && last !== null ? `Your 7-day average went from ${first} to ${last} ${weight.unit} ${span[range]}.` : 'Your weight trend.'
  return (
    <Section title="Weight" summary={summary}>
      <Line points={pts} trend={tr} unit={weight.unit} name="Weight, with a 7-day average line" fromZero={false} />
      <p className="mt-1 text-xs text-muted">Dots are readings, and the line is the 7-day average. {weight.source === 'typed' ? 'These are the weights you typed in. Only you see them, and a health coach you agreed to.' : 'Weights from Health Connect stay on this phone, and are never synced or saved.'} Latest: {showWeight(weight.points.at(-1)!.kg, weight.unit)}.</p>
    </Section>
  )
}

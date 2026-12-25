import { useLiveQuery } from 'dexie-react-hooks'
import { Bars, Line, Numbers, type Point } from './Charts.tsx'
import { Card } from './ui.tsx'
import { shiftDate, todayStr } from '../services/dates.ts'
import { allFasts, fastingDays, type FastingDay } from '../services/fasting.ts'
import { HUNGER, hungerWord, mostly } from '../services/fastingRules.ts'
import { RANGES, type Range } from '../services/progress.ts'

const span: Record<Range, string> = { week: 'this week', month: 'this month', quarter: 'in 3 months', year: 'this year' }
const before: Record<Range, string> = { week: 'the week before', month: 'the month before', quarter: 'the 3 months before', year: 'the year before' }
const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const one = (n: number) => Math.round(n * 10) / 10
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** For a year, the longest fast of each week, and each week's averages. */
function byWeek(days: FastingDay[]): FastingDay[] {
  const out: FastingDay[] = []
  for (let i = 0; i < days.length; i += 7) {
    const week = days.slice(i, i + 7)
    const best = week.filter((d) => d.hours !== null).sort((a, b) => b.hours! - a.hours!)[0]
    const ate = week.filter((d) => d.times !== null)
    const levels = week.flatMap((d) => d.levels)
    out.push({
      date: week[0].date,
      hours: best?.hours ?? null,
      goal: best?.goal ?? null,
      reached: best?.reached ?? false,
      times: ate.length ? ate.reduce((n, d) => n + d.times!, 0) / ate.length : null,
      snacks: week.reduce((n, d) => n + d.snacks, 0),
      hunger: levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : null,
      levels,
    })
  }
  return out
}

function compare(now: number, then: number | null, digits = true): string {
  if (then === null) return 'Nothing to compare with yet'
  const a = digits ? one(now) : now
  const b = digits ? one(then) : then
  if (a === b) return `Same as ${b === 0 ? 'before' : 'before'}`
  return `${a < b ? 'Down' : 'Up'} from ${b.toLocaleString()}`
}

/** Fasting on the Progress tab: hours fasted each day, how often I ate, and hunger during fasts. */
export default function FastingProgress({ range, mode }: { range: Range; mode: boolean }) {
  const length = RANGES.find((r) => r.id === range)!.days
  const today = todayStr()
  const from = shiftDate(today, -(length - 1))
  const data = useLiveQuery(async () => {
    const [days, earlier, any] = await Promise.all([fastingDays(from, today), fastingDays(shiftDate(from, -length), shiftDate(from, -1)), allFasts()])
    return { days, earlier, any: any.length > 0 }
  }, [from, today, length])
  if (!data || (!data.any && !mode)) return null
  const { days, earlier } = data
  const shown = range === 'year' ? byWeek(days) : days
  const label = (d: FastingDay) => (range === 'week' ? new Date(`${d.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }) : short(d.date))

  // Hours fasted
  const fasted = days.filter((d) => d.hours !== null)
  const longer = fasted.filter((d) => d.hours! >= 24)
  const counted = longer.length ? longer : fasted
  const avg = counted.length ? Math.round(counted.reduce((n, d) => n + d.hours!, 0) / counted.length) : 0
  const longest = fasted.length ? Math.round(Math.max(...fasted.map((d) => d.hours!))) : 0
  const fastSummary = fasted.length
    ? `${plural(counted.length, longer.length ? 'longer fast' : 'fast')} ${span[range]}, averaging ${plural(avg, 'hour')}. Your longest was ${plural(longest, 'hour')}.`
    : `No fasts ${span[range]} yet.`
  const goals = [...new Set(fasted.map((d) => d.goal!))].sort((a, b) => a - b).slice(-3)
  const bars: Point[] = shown.map((d) => ({ label: label(d), value: d.hours, color: d.reached ? 'var(--color-accent)' : 'var(--color-chart-pale)', detail: d.goal ? `Goal ${d.goal} h${d.reached ? ', reached' : ''}` : undefined }))

  // Times I ate
  const avgTimes = (list: FastingDay[]) => {
    const ate = list.filter((d) => d.times !== null)
    return ate.length ? ate.reduce((n, d) => n + d.times!, 0) / ate.length : null
  }
  const timesNow = avgTimes(days)
  const timesThen = avgTimes(earlier)
  const snacksNow = days.reduce((n, d) => n + d.snacks, 0)
  const snacksThen = earlier.some((d) => d.times !== null) ? earlier.reduce((n, d) => n + d.snacks, 0) : null

  // Hunger
  const lastWeek = days.slice(-7).flatMap((d) => d.levels)
  const weekBefore = [...earlier, ...days].slice(-14, -7).flatMap((d) => d.levels)
  const all = days.flatMap((d) => d.levels)
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
  const trend = lastWeek.length && weekBefore.length ? (mean(lastWeek) <= mean(weekBefore) - 0.3 ? 'easing' : mean(lastWeek) >= mean(weekBefore) + 0.3 ? 'rising' : 'steady') : null
  const most = mostly(lastWeek.length ? lastWeek : all)
  const hungerSummary = !all.length
    ? `No check-ins during fasts ${span[range]} yet. Tap How do you feel? during a fast.`
    : `Hunger during fasts ${trend ? `is ${trend}` : 'has been'}: mostly "${hungerWord(most!)}" ${lastWeek.length ? 'this week' : span[range]}.`
  const hunger: Point[] = shown.map((d) => ({ label: label(d), value: d.hunger === null ? null : one(d.hunger), detail: d.levels.length ? `${plural(d.levels.length, 'check-in')}` : undefined }))

  return (
    <>
      <Card className="p-card">
        <h2 className="text-title font-extrabold tracking-tight">Fasting</h2>
        <p className="mt-0.5 mb-3 text-sm text-muted">{fastSummary}</p>
        <Bars points={bars} unit="h" overIsBad={false} lines={goals.map((g) => ({ value: g, label: `${g} h` }))} empty="No fast ended" name="Hours fasted each day, with goal lines" />
        <div className="mt-2 flex gap-4 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-accent" />
            Hit goal
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-chart-pale" />
            Overnight only
          </span>
        </div>
        <Numbers head={['Day', 'Hours', 'Goal']} rows={shown.filter((d) => d.hours !== null).map((d) => [short(d.date), `${d.hours} h`, `${d.goal} h${d.reached ? ' ✓' : ''}`])} />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-control bg-page px-3 py-2.5">
            <p className="text-xs text-muted">Times you ate a day</p>
            <p className="text-stat font-extrabold tabular-nums">{timesNow === null ? '–' : one(timesNow)}</p>
            <p className="text-xs text-muted">{timesNow === null ? 'Nothing logged yet' : compare(timesNow, timesThen)}</p>
          </div>
          <div className="rounded-control bg-page px-3 py-2.5">
            <p className="text-xs text-muted">Snacks {span[range]}</p>
            <p className="text-stat font-extrabold tabular-nums">{snacksNow}</p>
            <p className="text-xs text-muted">{compare(snacksNow, snacksThen, false)}</p>
          </div>
        </div>
        <p className="mt-1 text-[11px] text-muted">Compared with {before[range]}.</p>
      </Card>
      <Card className="p-card">
        <h2 className="text-title font-extrabold tracking-tight">Hunger during fasts</h2>
        <p className="mt-0.5 mb-3 text-sm text-muted">{hungerSummary}</p>
        {!!all.length && <Line points={hunger} unit="" scale={{ max: 4, ticks: [0, 1, 2, 3, 4], label: (v) => HUNGER[v] ?? '' }} empty="No check-ins" name="Hunger during fasts, from None to Very" />}
      </Card>
    </>
  )
}

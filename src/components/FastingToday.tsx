import { useLiveQuery } from 'dexie-react-hooks'
import { Card } from './ui.tsx'
import { FastRing, useNow } from './FastRing.tsx'
import type { Entry } from '../services/db.ts'
import { allFasts, nextPlanned } from '../services/fasting.ts'
import { FAT_TARGET, HOUR, clockLength, fatShare, eatingDay, fastName, goalEnd, goalReached, hm, lengthOf, nextFastSentence, windowHours, type FastingSettings } from '../services/fastingRules.ts'

/** Today's fasting card: the live ring, or the fast just finished and the next one. Small unless Fasting mode is on. */
export function FastingCard({ s, onOpen }: { s: FastingSettings; onOpen: () => void }) {
  const now = useNow()
  const fasts = useLiveQuery(allFasts)
  const running = fasts?.find((f) => f.end === undefined)
  const next = useLiveQuery(() => nextPlanned(Date.now(), s), [JSON.stringify(s), fasts?.length, running?.id])
  if (!fasts) return null
  if (!s.mode) {
    if (!running) return null
    const length = lengthOf(running, now)
    return (
      <button onClick={onOpen} aria-label="Open fasting" className="flex w-full items-center gap-3 rounded-card border border-line bg-card px-4 py-3 text-left shadow-card">
        <FastRing share={length / (running.goalHours * HOUR)} size={44} stroke={6} />
        <span className="min-w-0 flex-1">
          <span className="block text-eyebrow font-bold tracking-wider text-muted uppercase">Fasting · {fastName(running)}</span>
          <span className="block font-extrabold tabular-nums">
            {clockLength(length)} <span className="text-sm font-normal text-muted">· {goalReached(running, now) ? 'goal reached' : `${hm(goalEnd(running) - now)} to go`}</span>
          </span>
        </span>
        <span className="text-muted">›</span>
      </button>
    )
  }
  const last = fasts.filter((f) => f.end !== undefined).at(-1)
  const recent = last && now - last.end! < 24 * HOUR ? last : undefined
  const length = running ? lengthOf(running, now) : recent ? lengthOf(recent) : 0
  return (
    <button onClick={onOpen} aria-label="Open fasting" className="flex w-full items-center gap-4 rounded-card bg-fast-bg p-4.5 text-left text-fast-ink">
      <FastRing share={running ? length / (running.goalHours * HOUR) : recent ? 1 : 0} size={76} stroke={8} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs font-bold tracking-wider text-fast-muted uppercase">{running ? `Fasting · ${fastName(running)}` : recent ? 'Fast complete' : 'Not fasting'}</span>
        {(running || recent) && <span className="text-2xl font-extrabold tracking-tight tabular-nums">{running ? clockLength(length) : hm(length)}</span>}
        <span className="text-sm text-fast-muted">{running ? (goalReached(running, now) ? `Goal reached · ${hm(length)}` : `${hm(goalEnd(running) - now)} to go`) : next ? `Next: ${nextFastSentence(next, now)}` : 'No fast planned. Tap to start one.'}</span>
      </span>
    </button>
  )
}

/** How many separate times I ate, which were snacks, and the hours from first to last. */
export function TimesYouAte({ entries, s, today }: { entries: Entry[]; s: FastingSettings; today: boolean }) {
  const day = eatingDay(entries, s)
  const tiles: [string, string][] = [
    [String(day.meals), day.meals === 1 ? 'Meal' : 'Meals'],
    [String(day.snacks), day.snacks === 1 ? 'Snack' : 'Snacks'],
    [windowHours(day.windowMs, day.times), 'Eating window'],
  ]
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-extrabold">{today ? 'Times you ate today' : 'Times you ate'}</h2>
        {s.eatTimesGoal > 0 && <span className="text-xs text-muted">Goal: {s.eatTimesGoal} or fewer</span>}
      </div>
      <div className="grid grid-cols-3 gap-2" aria-label="Times you ate">
        {tiles.map(([value, label]) => (
          <div key={label} className="flex flex-col gap-0.5 rounded-xl bg-page p-2.5">
            <span className="text-[1.375rem] leading-tight font-extrabold tabular-nums">{value}</span>
            <span className="text-xs text-muted">{label}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}

/** While Fat fast mode is on: the share of today's calories from fat, in one small line. */
export function FatShareLine({ entries }: { entries: Entry[] }) {
  const share = fatShare(entries)
  const inBand = share !== null && share >= FAT_TARGET.from && share <= FAT_TARGET.to
  return (
    <p aria-label="Fat share today" className="flex items-center justify-between gap-2 rounded-card border border-line bg-card px-4 py-2.5 text-sm shadow-card">
      <span className="text-muted">Fat fast mode</span>
      <span className={`font-extrabold tabular-nums ${inBand ? 'text-brand' : ''}`}>{share === null ? 'Fat —' : `Fat ${share}%`}</span>
    </p>
  )
}

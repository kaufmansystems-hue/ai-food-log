import { useLayoutEffect, useRef } from 'react'
import { formatLongDate, shiftDate, todayStr } from '../services/dates.ts'

/** How many weeks back a swipe can go. Any older day is under the three dots, in Go to a day. */
const WEEKS_BACK = 12

const dayOf = (date: string): number => new Date(`${date}T12:00:00`).getDay()
const weekOf = (date: string): string => shiftDate(date, -dayOf(date))

/** The week on top of Today, Sunday to Saturday. Today is a solid blue circle. Swipe for earlier weeks, tap a day to see it. */
export default function WeekStrip({ date, onPick }: { date: string; onPick: (date: string) => void }) {
  const today = todayStr()
  const strip = useRef<HTMLDivElement>(null)
  const last = weekOf(today)
  const weeks = Array.from({ length: WEEKS_BACK + 2 }, (_, i) => shiftDate(last, (i - WEEKS_BACK) * 7))
  const shown = weekOf(date)
  if (!weeks.includes(shown)) weeks.splice(shown < weeks[0] ? 0 : weeks.length, 0, shown)
  const at = weeks.indexOf(shown)
  useLayoutEffect(() => {
    const el = strip.current
    if (el) el.scrollLeft = at * el.clientWidth
  }, [at])

  return (
    <div ref={strip} aria-label="Week" className="flex snap-x snap-mandatory overflow-x-auto short:hidden">
      {weeks.map((week) => (
        <div key={week} className="flex w-full shrink-0 snap-start justify-between px-2 pb-2">
          {Array.from({ length: 7 }, (_, i) => shiftDate(week, i)).map((d) => {
            const isToday = d === today
            const on = d === date
            return (
              <button key={d} onClick={() => onPick(d)} aria-label={formatLongDate(d)} aria-current={on ? 'date' : undefined} className="flex w-12 flex-col items-center gap-1 text-xs">
                <span className={isToday ? 'font-strong text-accent' : 'text-muted'}>{new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
                <span className={`flex size-11 items-center justify-center rounded-full text-base font-medium ${isToday ? `bg-brand text-on-brand ${on ? '' : 'opacity-60'}` : on ? 'bg-accent-soft text-blue-ink' : 'text-ink'}`}>{Number(d.slice(8))}</span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

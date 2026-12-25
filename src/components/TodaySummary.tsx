import type { ReactNode } from 'react'
import { Card } from './ui.tsx'
import type { Macros, SummaryView } from '../services/db.ts'
import { leftOf } from '../services/nutrition.ts'

interface Props {
  totals: Macros
  targets: Macros
  view: SummaryView
  onView: (view: SummaryView) => void
  /** While the coach is on: today's target from the week's budget, and why it's bigger or lighter. */
  coachLine?: ReactNode
  /** `row`: four number boxes across the top of Today on a computer. */
  layout?: 'card' | 'row'
}

const MACROS = [
  { key: 'protein', label: 'Protein' },
  { key: 'carbs', label: 'Carbs' },
  { key: 'fat', label: 'Fat' },
] as const

function Bar({ used, target, over, thin }: { used: number; target: number; over: boolean; thin?: boolean }) {
  const pct = Math.min(100, (used / Math.max(1, target)) * 100)
  return (
    <div className={`overflow-hidden rounded-full bg-soft ${thin ? 'h-1' : 'h-1.5'}`}>
      <div className={`h-full rounded-full ${over ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

const VIEWS: { id: SummaryView; label: string }[] = [
  { id: 'remaining', label: 'Remaining' },
  { id: 'eaten', label: 'Eaten' },
]

function ViewSwitch({ view, onView }: { view: SummaryView; onView: (view: SummaryView) => void }) {
  return (
    <div role="group" aria-label="Show on this card" className="flex shrink-0 rounded-control bg-soft p-0.5">
      {VIEWS.map(({ id, label }) => (
        <button key={id} type="button" aria-pressed={view === id} onClick={() => onView(id)} className={`rounded-[5px] border px-2.5 py-1 text-xs font-bold ${view === id ? 'border-line bg-card text-ink' : 'border-transparent text-muted'}`}>
          {label}
        </button>
      ))}
    </div>
  )
}

/** The calorie ring on the phone: how much of today's target is used, red once past it. */
function Ring({ used, target, over, children }: { used: number; target: number; over: boolean; children: ReactNode }) {
  const r = 52
  const whole = 2 * Math.PI * r
  const share = Math.min(1, used / Math.max(1, target))
  return (
    <div className="relative size-31 shrink-0">
      <svg viewBox="0 0 124 124" aria-hidden="true" className="size-full -rotate-90">
        <circle cx="62" cy="62" r={r} fill="none" stroke="var(--color-soft)" strokeWidth="10" />
        {share > 0 && (
          <circle cx="62" cy="62" r={r} fill="none" stroke={over ? 'var(--color-danger)' : 'var(--color-accent)'} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${share * whole} ${whole}`} />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  )
}

/**
 * What is left today, or what I have eaten so far, against my own targets. Red means past a target in either view.
 * On the phone it is one card with a calorie ring; on a computer, `row` shows four number boxes across the top.
 */
export default function TodaySummary({ totals, targets, view, onView, coachLine, layout = 'card' }: Props) {
  const eaten = view === 'eaten'
  const calEaten = Math.round(totals.calories)
  const calLeft = leftOf(targets.calories, totals.calories)
  const calOver = calLeft < 0
  const calTitle = eaten ? 'Calories eaten' : calOver ? 'Calories over' : 'Calories remaining'
  const calNumber = (eaten ? calEaten : Math.abs(calLeft)).toLocaleString()
  const macros = MACROS.map(({ key, label }) => {
    const left = leftOf(targets[key], totals[key])
    const over = left < 0
    return { key, label, left, over, title: eaten ? label : `${label} ${over ? 'over' : 'left'}` }
  })

  if (layout === 'row')
    return (
      <div className="grid grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-start justify-between gap-2">
            <p className={`text-sm ${calOver ? 'font-bold text-danger' : 'text-muted'}`}>{calTitle}</p>
            <ViewSwitch view={view} onView={onView} />
          </div>
          <p className="mt-1">
            <span data-calories className={`text-[1.75rem] leading-9 font-bold tracking-tight tabular-nums ${calOver ? 'text-danger' : ''}`}>{calNumber}</span>
            <span className="ml-1.5 text-xs text-muted">of {targets.calories.toLocaleString()} kcal</span>
          </p>
          <div className="mt-2.5">
            <Bar used={totals.calories} target={targets.calories} over={calOver} />
          </div>
          {coachLine}
        </Card>
        {macros.map(({ key, title, left, over }) => (
          <Card key={key} className="p-4">
            <p className={`text-sm ${over ? 'font-bold text-danger' : 'text-muted'}`}>{title}</p>
            <p className="mt-1">
              <span className={`text-[1.75rem] leading-9 font-bold tracking-tight tabular-nums ${over ? 'text-danger' : ''}`}>{eaten ? Math.round(totals[key]) : `${Math.abs(left)}g`}</span>
              <span className="ml-1.5 text-xs text-muted">of {targets[key]} g</span>
            </p>
            <div className="mt-2.5">
              <Bar used={totals[key]} target={targets[key]} over={over} />
            </div>
          </Card>
        ))}
      </div>
    )

  return (
    <Card className="p-card">
      <div className="flex items-start justify-between gap-2">
        <p className={`text-sm font-bold ${calOver ? 'text-danger' : ''}`}>{calTitle}</p>
        <ViewSwitch view={view} onView={onView} />
      </div>
      <div className="mt-3 flex items-center gap-5">
        <Ring used={totals.calories} target={targets.calories} over={calOver}>
          <span data-calories className={`text-[1.75rem] leading-8 font-bold tracking-tight tabular-nums ${calOver ? 'text-danger' : ''}`}>{calNumber}</span>
          <span className="text-[11px] text-muted">of {targets.calories.toLocaleString()} kcal</span>
        </Ring>
        <div className="min-w-0 flex-1 space-y-3">
          {macros.map(({ key, title, left, over }) => (
            <div key={key}>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <p className={over ? 'font-bold text-danger' : 'text-muted'}>{title}</p>
                <p className={`text-sm font-bold tabular-nums ${over ? 'text-danger' : ''}`}>
                  {eaten ? (
                    <>
                      {Math.round(totals[key])}
                      <span className="ml-1 text-xs font-normal text-muted">of {targets[key]} g</span>
                    </>
                  ) : (
                    `${Math.abs(left)}g`
                  )}
                </p>
              </div>
              <div className="mt-1.5">
                <Bar used={totals[key]} target={targets[key]} over={over} thin />
              </div>
            </div>
          ))}
        </div>
      </div>
      {coachLine}
    </Card>
  )
}

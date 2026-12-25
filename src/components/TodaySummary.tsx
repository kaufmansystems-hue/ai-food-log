import type { ReactNode } from 'react'
import { Card, LinkButton } from './ui.tsx'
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

function Bar({ used, target, over }: { used: number; target: number; over: boolean }) {
  const pct = Math.min(100, (used / Math.max(1, target)) * 100)
  return (
    <div className="h-2 overflow-hidden rounded-full bg-(--g-bg)">
      <div className={`h-full rounded-full ${over ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

const VIEWS: { id: SummaryView; label: string }[] = [
  { id: 'remaining', label: 'Show left' },
  { id: 'eaten', label: 'Show eaten' },
]

function ViewSwitch({ view, onView }: { view: SummaryView; onView: (view: SummaryView) => void }) {
  const other = VIEWS.find((v) => v.id !== view)!
  return (
    <LinkButton onClick={() => onView(other.id)} className="shrink-0">
      {other.label}
    </LinkButton>
  )
}

/**
 * What is left today, or what I have eaten so far, against my own targets. Red means past a target in either view.
 * On the phone it is one blue block, the most important thing on the screen; on a computer, `row` shows four number boxes across the top.
 */
export default function TodaySummary({ totals, targets, view, onView, coachLine, layout = 'card' }: Props) {
  const eaten = view === 'eaten'
  const calEaten = Math.round(totals.calories)
  const calLeft = leftOf(targets.calories, totals.calories)
  const calOver = calLeft < 0
  const calTitle = eaten ? 'calories eaten' : calOver ? 'calories over' : 'calories left'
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
            <p className={`text-sm ${calOver ? 'font-bold text-danger' : 'text-muted'}`}>{calTitle.replace(/^c/, 'C')}</p>
            <ViewSwitch view={view} onView={onView} />
          </div>
          <p className="mt-1">
            <span data-calories className={`text-hero font-medium tabular-nums ${calOver ? 'text-danger' : ''}`}>{calNumber}</span>
            <span className="ml-1.5 text-xs text-muted">of {targets.calories.toLocaleString()} calories</span>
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
              <span className={`text-hero font-medium tabular-nums ${over ? 'text-danger' : ''}`}>{eaten ? Math.round(totals[key]) : `${Math.abs(left)} g`}</span>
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
    <section aria-label="Calories and macros" className="rounded-card bg-blue p-5 text-blue-ink short:px-5 short:py-3.5">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span data-calories className={`text-display font-medium tabular-nums short:text-4xl short:leading-none ${calOver ? 'text-danger' : ''}`}>
          {calNumber}
        </span>
        <span className={`text-name ${calOver ? 'font-medium text-danger' : ''}`}>{calTitle}</span>
      </p>
      <p className="mt-1.5 mb-2.5 text-sm">
        {eaten ? `of ${targets.calories.toLocaleString()} today` : `${calEaten.toLocaleString()} eaten of ${targets.calories.toLocaleString()}`}
      </p>
      <Bar used={totals.calories} target={targets.calories} over={calOver} />
      <div className="mt-4 flex gap-4 short:hidden">
        {macros.map(({ key, title, left, over }) => (
          <div key={key} className="min-w-0 flex-1">
            <p className={`text-name font-medium tabular-nums ${over ? 'text-danger' : ''}`}>{eaten ? Math.round(totals[key]) : Math.abs(left)} g</p>
            <p className={`mb-1.5 text-xs whitespace-nowrap ${over ? 'font-medium text-danger' : ''}`}>{eaten ? `${title} of ${targets[key]}` : title}</p>
            <Bar used={totals[key]} target={targets[key]} over={over} />
          </div>
        ))}
      </div>
      {coachLine}
    </section>
  )
}

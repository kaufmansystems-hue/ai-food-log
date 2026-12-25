import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Line, type Point } from './Charts.tsx'
import { LogWeightSheet } from './Coach.tsx'
import { BodyPanel } from './Scale.tsx'
import { Toast, useToast } from './Toast.tsx'
import { Button, Card } from './ui.tsx'
import type { Settings } from '../services/db.ts'
import { bodyProfile, bodyStats, type BodyStats } from '../services/bodyStats.ts'
import { inUnit } from '../services/coach.ts'
import { myUnit, typedWeights } from '../services/coachData.ts'
import { shiftDate, todayStr } from '../services/dates.ts'
import { scaleInApp } from '../services/scale.ts'

type Kind = 'weight' | 'fat' | 'muscle' | 'water'
const KINDS: { id: Kind; label: string }[] = [
  { id: 'weight', label: 'Weight' },
  { id: 'fat', label: 'Body fat' },
  { id: 'muscle', label: 'Muscle' },
  { id: 'water', label: 'Water' },
]
const dayOf = (at: number | string): string => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** Progress: the weights I logged myself, by hand or with my scale, and the body stats that came with them. */
export function BodyCard({ settings, length }: { settings: Settings; length: number }) {
  const [picked, setPicked] = useState<Kind>('weight')
  const [weighing, setWeighing] = useState(false)
  const { toast, say, hide } = useToast()
  const all = useLiveQuery(() => typedWeights(), [])
  const unit = useLiveQuery(() => myUnit(settings), [settings.weightUnit]) ?? 'lb'
  if (!all || (!all.length && !scaleInApp())) return null

  const latest = all.at(-1)
  const lastBody = [...all].reverse().find((w) => w.ohms)
  const profile = bodyProfile(settings)
  const hasStats = !!lastBody && !!profile && !!bodyStats(lastBody.kg, lastBody.ohms, profile)
  const kind = hasStats ? picked : 'weight'
  const valueOf = (kg: number, s: BodyStats | undefined): number | null => {
    if (kind === 'weight') return inUnit(kg, unit)
    if (!s) return null
    return kind === 'fat' ? s.fat : kind === 'water' ? s.water : inUnit(s.muscleKg, unit)
  }
  // One point for each day with a weigh-in: that day's last one. For body stats, the last one that has them.
  const from = shiftDate(todayStr(), 1 - length)
  const byDay = new Map(all.filter((w) => w.date >= from && (kind === 'weight' || w.ohms)).map((w) => [w.date, w]))
  const points: Point[] = [...byDay].map(([date, w]) => ({ label: dayOf(`${date}T12:00:00`), value: valueOf(w.kg, profile && bodyStats(w.kg, w.ohms, profile)) }))
  return (
    <Card className="mt-3 p-card desk:mt-4">
      <h2 className="text-title font-extrabold tracking-tight">My weigh-ins</h2>
      <p className="mt-0.5 mb-3 text-sm text-muted">{latest ? `Latest: ${inUnit(latest.kg, unit)} ${unit}, ${dayOf(latest.at)}.` : 'Weigh in with your Bluetooth scale, and it shows here.'}</p>
      {hasStats && (
        <div role="group" aria-label="What to show" className="mb-3 flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setPicked(k.id)} className={`rounded-full border px-3 py-1.5 text-sm ${kind === k.id ? 'border-brand bg-soft font-bold' : 'border-line bg-card'}`}>
              {k.label}
            </button>
          ))}
        </div>
      )}
      {points.length ? (
        <Line key={kind} points={points} unit={kind === 'fat' || kind === 'water' ? '%' : unit} name={`${KINDS.find((k) => k.id === kind)!.label} at each weigh-in`} fromZero={false} />
      ) : (
        latest && <p className="rounded-control bg-page px-3 py-2 text-sm text-muted">No weigh-ins in this time.</p>
      )}
      {lastBody?.ohms && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-bold text-accent">All my body stats, {dayOf(lastBody.at)}</summary>
          <div className="mt-3">
            <BodyPanel kg={lastBody.kg} ohms={lastBody.ohms} unit={unit} settings={settings} />
          </div>
        </details>
      )}
      <Button size="md" variant="soft" className="mt-3 w-full" onClick={() => setWeighing(true)}>
        Weigh in
      </Button>
      {weighing && <LogWeightSheet onClose={() => setWeighing(false)} say={say} />}
      <Toast
        toast={toast}
        onUndo={(undo) => {
          hide()
          void undo()
        }}
      />
    </Card>
  )
}

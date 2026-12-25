import { Card } from './ui.tsx'
import { showWeight, type HealthToday as Today } from '../services/health.ts'

/** Weight and calories burned from Health Connect. Shown to the phone's owner only. */
export default function HealthToday({ health }: { health: Today }) {
  const { weightKg, burned, unit, countBurned } = health
  if (weightKg === undefined && burned === undefined) return null
  return (
    <Card className="flex items-start justify-between gap-4 p-card">
      {weightKg !== undefined && (
        <div>
          <p className="text-xs text-muted">Weight</p>
          <p className="text-title font-extrabold tabular-nums">{showWeight(weightKg, unit)}</p>
        </div>
      )}
      {burned !== undefined && (
        <div className="text-right">
          <p className="text-xs text-muted">Burned today</p>
          <p className="text-title font-extrabold tabular-nums">{Math.round(burned).toLocaleString()} kcal</p>
          {countBurned && <p className="text-xs text-muted">Counted in calories left</p>}
        </div>
      )}
    </Card>
  )
}

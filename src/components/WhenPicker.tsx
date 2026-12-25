import { useRef } from 'react'
import { inputClass, labelClass } from './ui.tsx'
import { MEALS, type Meal } from '../services/db.ts'
import { mealForTime } from '../services/mealTimes.ts'

export interface When {
  date: string
  /** "HH:MM" */
  time: string
  meal: Meal
}

/** Day, time and meal. The meal follows the time until I pick one myself. */
export default function WhenPicker({ value, onChange }: { value: When; onChange: (when: When) => void }) {
  const pickedMeal = useRef(false)

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <label className={labelClass}>
          Day
          <input type="date" value={value.date} onChange={(e) => e.target.value && onChange({ ...value, date: e.target.value })} className={`${inputClass} mt-1 min-w-0`} />
        </label>
        <label className={labelClass}>
          Time
          <input
            type="time"
            value={value.time}
            onChange={(e) => {
              const time = e.target.value
              if (time) onChange({ ...value, time, meal: pickedMeal.current ? value.meal : mealForTime(time) })
            }}
            className={`${inputClass} mt-1 min-w-0`}
          />
        </label>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {MEALS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={value.meal === m}
            onClick={() => {
              pickedMeal.current = true
              onChange({ ...value, meal: m })
            }}
            className={`rounded-full py-2 text-sm font-bold capitalize ${value.meal === m ? 'bg-brand text-on-brand' : 'bg-soft text-brand'}`}
          >
            {m}
          </button>
        ))}
      </div>
    </div>
  )
}

import { useState } from 'react'
import { Button, inputClass, labelClass } from './ui.tsx'
import { MEALS, type Meal } from '../services/db.ts'

const NAMES: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' }

interface Props {
  count: number
  date: string
  onMove: (meal: Meal) => void
  onCopy: (date: string) => void
  onDelete: () => void
  onSaveMeal: () => void
  onSelectAll: () => void
  onDone: () => void
}

/** What to do with the foods ticked on Today. It sits above the bottom bar, out of the way of the list. */
export default function SelectionBar({ count, date, onMove, onCopy, onDelete, onSaveMeal, onSelectAll, onDone }: Props) {
  const [step, setStep] = useState<'main' | 'move' | 'copy'>('main')
  const [copyTo, setCopyTo] = useState(date)
  const none = count === 0

  return (
    <div
      role="region"
      aria-label="Selected foods"
      className="fixed inset-x-page z-40 mx-auto md:max-w-app rounded-card border border-line bg-card p-3 shadow-toast desk:bottom-6!"
      style={{ bottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-sm font-bold">{count === 1 ? '1 food selected' : `${count} foods selected`}</p>
        <div className="flex gap-3">
          <button onClick={onSelectAll} className="text-sm font-bold text-accent">
            Select all
          </button>
          <button onClick={onDone} className="text-sm font-bold text-accent">
            Done
          </button>
        </div>
      </div>
      {step === 'main' && (
        <div className="grid grid-cols-4 gap-2">
          <Button variant="soft" size="sm" disabled={none} className="px-1! whitespace-nowrap" onClick={() => setStep('move')}>
            Move
          </Button>
          <Button variant="soft" size="sm" disabled={none} className="px-1! whitespace-nowrap" onClick={() => setStep('copy')}>
            Copy
          </Button>
          <Button variant="soft" size="sm" disabled={none} className="px-1! whitespace-nowrap" onClick={onSaveMeal}>
            Save meal
          </Button>
          <Button variant="dangerOutline" size="sm" disabled={none} onClick={onDelete} className="px-1! whitespace-nowrap">
            Delete
          </Button>
        </div>
      )}
      {step === 'move' && (
        <div>
          <p className="mb-2 text-xs text-muted">Move to</p>
          <div className="grid grid-cols-4 gap-2">
            {MEALS.map((m) => (
              <Button
                key={m}
                variant="soft"
                size="sm"
                aria-label={`Move to ${NAMES[m]}`}
                onClick={() => {
                  onMove(m)
                  setStep('main')
                }}
              >
                {NAMES[m]}
              </Button>
            ))}
          </div>
          <button onClick={() => setStep('main')} className="mt-2 text-sm font-bold text-accent">
            Back
          </button>
        </div>
      )}
      {step === 'copy' && (
        <div className="flex items-end gap-2">
          <label className={`${labelClass} min-w-0 flex-1`}>
            Copy to
            <input type="date" value={copyTo} onChange={(e) => setCopyTo(e.target.value)} aria-label="Copy to day" className={`${inputClass} mt-1`} />
          </label>
          <Button
            size="md"
            disabled={!copyTo}
            onClick={() => {
              onCopy(copyTo)
              setStep('main')
            }}
            className="h-control!"
          >
            Copy
          </Button>
          <Button variant="soft" size="md" onClick={() => setStep('main')} className="h-control!">
            Back
          </Button>
        </div>
      )}
    </div>
  )
}

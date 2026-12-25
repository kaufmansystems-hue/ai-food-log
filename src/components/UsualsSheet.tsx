import Sheet from './Sheet.tsx'
import { PlusIcon } from './icons.tsx'
import type { Food } from '../services/db.ts'
import type { Usual } from '../services/usuals.ts'

interface Props {
  usuals: Usual[]
  onLog: (food: Food) => void
  onClose: () => void
}

/** My usuals as a list; one tap logs my usual amount. */
export default function UsualsSheet({ usuals, onLog, onClose }: Props) {
  return (
    <Sheet title="Your usuals" onClose={onClose}>
      {!usuals.length && <p className="py-6 text-center text-sm text-muted">Foods you log will show up here, ready for one tap.</p>}
      <ul className="divide-y divide-line">
        {usuals.map(({ food, grams, calories }) => (
          <li key={food.id}>
            <button onClick={() => onLog(food)} aria-label={`Log ${food.name}`} className="flex w-full items-center gap-3 py-3 text-left">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{food.name}</span>
                <span className="block text-xs text-muted tabular-nums">
                  {calories} kcal · {grams} g
                </span>
              </span>
              <PlusIcon className="size-5 shrink-0 text-brand" />
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

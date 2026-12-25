import { useState } from 'react'
import Sheet from './Sheet.tsx'
import type { AssumedUsual } from '../services/db.ts'
import { assumedWords } from '../services/usualBrands.ts'

interface Props {
  assumed: AssumedUsual
  /** Picks the second choice instead. */
  onSecond?: () => void
  /** Opens a search for something else. */
  onSearch?: () => void
  /** Lets me change the amount. */
  onAmount?: () => void
}

/**
 * "Assumed your usual: Whole wheat bread (Dave's), 2 slices — Change". Shown wherever a vague food was logged as my
 * usual brand, so it's never a silent guess. Change offers the second choice, a search, or a different amount.
 */
export default function AssumedNote({ assumed, onSecond, onSearch, onAmount }: Props) {
  const [open, setOpen] = useState(false)
  const can = !!(onSecond || onSearch || onAmount)
  const choice = 'flex min-h-12 w-full items-center rounded-control border border-line bg-card px-3 text-left text-sm font-bold'
  const run = (f?: () => void) => () => {
    setOpen(false)
    f?.()
  }
  return (
    <span data-testid="assumed-note" className="mt-0.5 block text-xs text-muted">
      {assumedWords(assumed)}
      {can && (
        <>
          {' — '}
          <button onClick={() => setOpen(true)} aria-label={`Change assumed ${assumed.label.toLowerCase()}`} className="font-bold text-brand underline underline-offset-2">
            Change
          </button>
        </>
      )}
      {open && (
        <Sheet title={`Change ${assumed.label.toLowerCase()}`} onClose={() => setOpen(false)}>
          <div className="space-y-2">
            {assumed.second && onSecond && (
              <button onClick={run(onSecond)} className={choice}>
                <span className="flex-1">
                  {assumed.second.food}
                  <span className="block text-xs font-normal text-muted">Your other usual</span>
                </span>
              </button>
            )}
            {onSearch && (
              <button onClick={run(onSearch)} className={choice}>
                Search for something else
              </button>
            )}
            {onAmount && (
              <button onClick={run(onAmount)} className={choice}>
                Change the amount
              </button>
            )}
          </div>
        </Sheet>
      )}
    </span>
  )
}

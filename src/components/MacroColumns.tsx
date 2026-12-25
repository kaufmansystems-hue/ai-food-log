import type { Macros } from '../services/db.ts'
import { round1 } from '../services/nutrition.ts'

const columns = 'hidden w-80 shrink-0 grid-cols-4 text-right tabular-nums desk:grid'

/** Calories, protein, carbs and fat as columns in a wide list. Shows on a computer only. */
export function MacroCells({ macros }: { macros: Macros }) {
  return (
    <span className={`${columns} text-sm`}>
      <span className="font-bold">{Math.round(macros.calories)}</span>
      <span>{round1(macros.protein)} g</span>
      <span>{round1(macros.carbs)} g</span>
      <span>{round1(macros.fat)} g</span>
    </span>
  )
}

/** The labels above those columns. `basis` says what the numbers are for; `className` lines them up with the row's buttons. */
export function MacroHeading({ basis, className = '' }: { basis: string; className?: string }) {
  return (
    <div aria-hidden="true" className={`hidden items-center gap-4 border-b border-line py-2 text-eyebrow font-bold uppercase tracking-wider text-muted desk:flex ${className}`}>
      <span className="min-w-0 flex-1">{basis}</span>
      <span className={columns}>
        <span>Calories</span>
        <span>Protein</span>
        <span>Carbs</span>
        <span>Fat</span>
      </span>
    </div>
  )
}

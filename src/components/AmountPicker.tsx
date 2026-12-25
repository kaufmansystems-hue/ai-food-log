import { useState } from 'react'
import { Button, LinkButton, inputClass, labelClass } from './ui.tsx'
import type { ServingSize } from '../services/db.ts'
import { sizeText } from '../services/sizes.ts'

const r1 = (n: number): number => Math.round(n * 10) / 10

interface Props {
  /** the amount in grams, as typed */
  grams: string
  onGrams: (grams: string) => void
  sizes: ServingSize[]
  /** the size picked, or '' for grams */
  unit: string
  onUnit: (unit: string) => void
  /** chips for when the food has no sizes */
  servingGrams?: number
  /** add a size to the food, such as "1 bowl" = 250 g */
  onAddSize?: (size: ServingSize) => void
  autoFocus?: boolean
}

/** An amount in grams or in one of the food's own sizes. Grams are always what's stored. */
export default function AmountPicker({ grams, onGrams, sizes, unit, onUnit, servingGrams, onAddSize, autoFocus }: Props) {
  const size = sizes.find((s) => s.label === unit)
  const g = Number(grams) || 0
  const [count, setCount] = useState(() => (size && g > 0 ? String(Math.round((g / size.grams) * 100) / 100) : '1'))
  const [adding, setAdding] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const [newGrams, setNewGrams] = useState('')

  const useSize = (s: ServingSize | undefined, n = 1) => {
    onUnit(s?.label ?? '')
    if (s) {
      setCount(String(n))
      onGrams(String(r1(n * s.grams)))
    }
  }

  const chips = sizes.length
    ? sizes.map((s) => ({ key: s.label, label: sizeText(s), pick: () => useSize(s) }))
    : servingGrams
      ? [0.5, 1, 2].map((n) => ({ key: `s${n}`, label: `${n === 0.5 ? '½' : n} serving${n > 1 ? 's' : ''}`, pick: () => { onUnit(''); onGrams(String(r1(servingGrams * n))) } }))
      : [50, 100, 150, 200].map((n) => ({ key: `g${n}`, label: `${n} g`, pick: () => { onUnit(''); onGrams(String(n)) } }))

  return (
    <div className="mb-4">
      <div className="mb-3 flex items-center gap-2">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          value={size ? count : grams}
          autoFocus={autoFocus}
          aria-label={size ? `How many: ${size.label}` : 'Amount in grams'}
          onChange={(e) => {
            if (!size) return onGrams(e.target.value)
            setCount(e.target.value)
            onGrams(String(r1((Number(e.target.value) || 0) * size.grams)))
          }}
          className={`${inputClass} w-24! shrink-0`}
        />
        {sizes.length ? (
          <select
            aria-label="Unit"
            value={unit}
            onChange={(e) => useSize(sizes.find((s) => s.label === e.target.value), 1)}
            className={`${inputClass} min-w-0 flex-1`}
          >
            <option value="">grams</option>
            {sizes.map((s) => (
              <option key={s.label} value={s.label}>
                × {sizeText(s)}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-muted">grams</span>
        )}
      </div>
      {size && <p className="-mt-1 mb-3 text-sm text-muted tabular-nums">= {g} g</p>}
      <div className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <button key={c.key} type="button" onClick={c.pick} className="rounded-full bg-soft px-4 py-2 text-sm font-bold text-brand">
            {c.label}
          </button>
        ))}
      </div>
      {onAddSize &&
        (adding ? (
          <div className="mt-3 grid grid-cols-[1fr_6rem_auto] items-end gap-2">
            <label className={labelClass}>
              Size name
              <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="1 bowl" maxLength={40} className={`${inputClass} mt-1`} />
            </label>
            <label className={labelClass}>
              Grams
              <input type="number" inputMode="decimal" min="0" value={newGrams} onChange={(e) => setNewGrams(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <Button
              size="md"
              disabled={!newLabel.trim() || !(Number(newGrams) > 0)}
              onClick={() => {
                const s = { label: newLabel.trim(), grams: r1(Number(newGrams)) }
                onAddSize(s)
                setAdding(false)
                setNewLabel('')
                setNewGrams('')
                useSize(s)
              }}
              className="h-control!"
            >
              Add
            </Button>
          </div>
        ) : (
          <LinkButton onClick={() => setAdding(true)} className="mt-3">
            + Add a size
          </LinkButton>
        ))}
    </div>
  )
}

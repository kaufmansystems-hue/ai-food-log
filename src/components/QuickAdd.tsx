import { useState } from 'react'
import Sheet from './Sheet.tsx'
import NameSearch from './NameSearch.tsx'
import { Button, inputClass, labelClass } from './ui.tsx'
import type { Food } from '../services/db.ts'
import { usualGrams } from '../services/myFoods.ts'
import { scale } from '../services/nutrition.ts'
import type { QuickAddValues } from '../services/quickAdd.ts'

interface Props {
  initialName: string
  onSubmit: (v: QuickAddValues) => void
  onClose: () => void
}

const parse = (s: string): number | undefined => (s.trim() === '' || !(Number(s) >= 0) ? undefined : Number(s))

/** Type just calories and protein (name, carbs and fat are optional) and log. */
export default function QuickAdd({ initialName, onSubmit, onClose }: Props) {
  const [name, setName] = useState(initialName)
  const [cal, setCal] = useState('')
  const [pro, setPro] = useState('')
  const [carb, setCarb] = useState('')
  const [fat, setFat] = useState('')
  const calories = parse(cal)
  const protein = parse(pro)
  const ok = calories !== undefined && protein !== undefined

  /** There is no amount box here, so the numbers are for the food's usual serving. */
  const pick = (food: Food) => {
    const m = scale(food.per100g, usualGrams(food))
    setName(food.name)
    setCal(String(m.calories))
    setPro(String(m.protein))
    setCarb(String(m.carbs))
    setFat(String(m.fat))
  }

  return (
    <Sheet title="Quick add" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (ok) onSubmit({ name, calories, protein, carbs: parse(carb), fat: parse(fat) })
        }}
      >
        <div className="mb-3">
          <NameSearch label="Name (optional)" value={name} onChange={setName} onPick={pick} maxLength={60} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Calories" value={cal} onChange={setCal} autoFocus />
          <Field label="Protein (g)" value={pro} onChange={setPro} />
          <Field label="Carbs (g) optional" value={carb} onChange={setCarb} />
          <Field label="Fat (g) optional" value={fat} onChange={setFat} />
        </div>
        <Button type="submit" disabled={!ok} className="mt-5">
          Log it
        </Button>
      </form>
    </Sheet>
  )
}

function Field({ label, value, onChange, autoFocus }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className={labelClass}>
      {label}
      <input
        type="number"
        inputMode="decimal"
        min="0"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} mt-1`}
      />
    </label>
  )
}

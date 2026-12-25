import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import Sheet from './Sheet.tsx'
import NameSearch from './NameSearch.tsx'
import { Button } from './ui.tsx'
import WhenPicker, { type When } from './WhenPicker.tsx'
import { db, type Food, type Per100g, type ServingSize } from '../services/db.ts'
import type { EntryEdit } from '../services/entries.ts'
import { foodLabel } from '../services/foods.ts'
import { addSize, rememberUnit, usualGrams } from '../services/myFoods.ts'
import { sizesOf } from '../services/sizes.ts'
import AmountPicker from './AmountPicker.tsx'
import { FitsLine } from './Coach.tsx'
import { scale } from '../services/nutrition.ts'

interface Props {
  title: string
  subtitle?: string
  /** Shows a Name box starting with this text, for changing what an entry is. */
  name?: string
  per100g: Per100g
  initialGrams: number
  /** Typical serving; drives the quick-pick chips. */
  servingGrams?: number
  /** Named amounts of the food, such as "2 scoops" = 32.4 g. */
  sizes?: ServingSize[]
  /** The saved food being logged, so a new size can be added to it and the unit remembered. */
  food?: Food
  initialWhen: When
  confirmLabel: string
  estimate?: boolean
  suspect?: boolean
  onConfirm: (grams: number, when: When, edit?: EntryEdit) => void
  /** Shows a button to take this food out of the diary. */
  onRemove?: () => void
  /** For a recipe: change its ingredients for this time before logging. */
  onChangeFirst?: () => void
  onClose: () => void
}

export default function FoodSheet({
  title,
  subtitle,
  name: initialName,
  per100g,
  initialGrams,
  servingGrams,
  sizes,
  food,
  initialWhen,
  confirmLabel,
  estimate,
  suspect,
  onConfirm,
  onRemove,
  onChangeFirst,
  onClose,
}: Props) {
  const [grams, setGrams] = useState(String(initialGrams))
  const [extraSizes, setExtraSizes] = useState<ServingSize[]>([])
  const [when, setWhen] = useState(initialWhen)
  const [name, setName] = useState(initialName ?? '')
  const [picked, setPicked] = useState<Food>()
  /** The numbers of the food I last picked. They stay if I then change its name. */
  const [pickedNumbers, setPickedNumbers] = useState<Per100g>()
  const g = Number(grams) || 0
  const m = scale(pickedNumbers ?? per100g, g)
  const hasName = initialName !== undefined
  const named = name.trim()
  const serving = picked ? picked.defaultServingGrams : servingGrams && servingGrams > 0 ? servingGrams : undefined

  const pick = (food: Food) => {
    setPicked(food)
    setPickedNumbers(food.per100g)
    setName(foodLabel(food))
    if (g <= 0) setGrams(String(usualGrams(food)))
  }

  const changeName = (value: string) => {
    setName(value)
    setPicked(undefined)
  }

  const base = picked ?? food
  // Sizes fetched after the food was opened show up as they arrive.
  const fresh = useLiveQuery(() => (food?.id && !picked ? db.foods.get(food.id) : undefined), [food?.id, picked])
  const ownSizes = picked ? picked.servings : (fresh?.servings ?? sizes)
  const allSizes = [...sizesOf({ name: base?.name ?? named ?? title, servings: [...(ownSizes ?? []), ...extraSizes] })]
  const [unit, setUnit] = useState(() => (food?.usualUnit && allSizes.some((s) => s.label === food.usualUnit) ? food.usualUnit : ''))
  const confirm = () => {
    if (food?.id && !picked) void rememberUnit(food.id, unit)
    onConfirm(g, when, hasName ? { name: named, food: picked, ...(pickedNumbers && { macros: m }) } : undefined)
  }

  return (
    <Sheet title={title} onClose={onClose} onEnter={g <= 0 || (hasName && !named) ? undefined : confirm}>
      {subtitle && <p className="-mt-2 mb-3 text-sm text-muted">{subtitle}</p>}
      {hasName && (
        <div className="mb-4">
          <NameSearch value={name} onChange={changeName} onPick={pick} />
        </div>
      )}
      {!!(picked ?? food)?.checkLabel?.length && (
        <p className="mb-3 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
          Not known yet: {(picked ?? food)!.checkLabel!.join(', ')}. They count as 0 until you add them from the label (My Foods, then Edit).
        </p>
      )}
      {estimate && !pickedNumbers && <p className="mb-3 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">Estimate — check the amounts.</p>}
      {(picked ? picked.suspect : suspect) && (
        <p className="mb-3 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
          Calories don't match the macros for this food. Double-check the label.
        </p>
      )}
      <div className="mb-4 grid grid-cols-4 gap-2 text-center">
        <Stat label="kcal" value={m.calories} />
        <Stat label="protein" value={m.protein} />
        <Stat label="carbs" value={m.carbs} />
        <Stat label="fat" value={m.fat} />
      </div>
      <AmountPicker
        grams={grams}
        onGrams={setGrams}
        sizes={allSizes}
        unit={unit}
        onUnit={setUnit}
        servingGrams={serving}
        autoFocus
        onAddSize={
          food?.id && !picked
            ? (size) => {
                setExtraSizes((list) => [...list, size])
                void addSize(food.id!, size)
              }
            : undefined
        }
      />
      <FitsLine food={picked ?? food} />
      <div className="mb-5">
        <WhenPicker value={when} onChange={setWhen} />
      </div>
      <Button disabled={g <= 0 || (hasName && !named)} onClick={confirm}>
        {confirmLabel}
      </Button>
      {onChangeFirst && (
        <Button variant="soft" onClick={onChangeFirst} className="mt-3">
          Change ingredients for this time
        </Button>
      )}
      {onRemove && (
        <Button variant="dangerOutline" onClick={onRemove} className="mt-3">
          Remove this food
        </Button>
      )}
    </Sheet>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-control border border-line bg-page py-3">
      <div className="text-stat font-extrabold tabular-nums">{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  )
}

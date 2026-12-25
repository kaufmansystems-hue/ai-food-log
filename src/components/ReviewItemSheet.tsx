import { amountWords } from '../services/usualBrands.ts'
import { exactGrams } from '../services/amounts.ts'
import { sizeText, sizesOf } from '../services/sizes.ts'
import { useState } from 'react'
import Sheet from './Sheet.tsx'
import NameSearch from './NameSearch.tsx'
import { Button, inputClass, labelClass } from './ui.tsx'
import { withGrams, type ReviewItem } from '../services/review.ts'
import type { Food, Macros, Per100g } from '../services/db.ts'
import { foodLabel } from '../services/foods.ts'
import { usualGrams } from '../services/myFoods.ts'
import { scale } from '../services/nutrition.ts'

interface Props {
  item: ReviewItem
  isNew: boolean
  /** What this is called, for places where it is not simply a food. */
  noun?: string
  onSave: (item: ReviewItem) => void
  onRemove: () => void
  onClose: () => void
}

const FIELDS = [
  { key: 'calories', label: 'Calories' },
  { key: 'protein', label: 'Protein (g)' },
  { key: 'carbs', label: 'Carbs (g)' },
  { key: 'fat', label: 'Fat (g)' },
] as const

type Numbers = Record<keyof Macros, string>

const asText = (m: Macros): Numbers => ({
  calories: String(m.calories),
  protein: String(m.protein),
  carbs: String(m.carbs),
  fat: String(m.fat),
})

const BLANK: Numbers = { calories: '', protein: '', carbs: '', fat: '' }

const num = (s: string): number => {
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Change anything about one food. Changing the amount rescales its numbers. */
export default function ReviewItemSheet({ item, isNew, noun = 'food', onSave, onRemove, onClose }: Props) {
  const [name, setName] = useState(item.name)
  const [grams, setGrams] = useState(item.grams > 0 ? String(item.grams) : '')
  const [numbers, setNumbers] = useState<Numbers>(isNew ? BLANK : asText(item.macros))
  /** A new line starts at a default amount, which is not one I chose. */
  const [amountChosen, setAmountChosen] = useState(!isNew)
  const [picked, setPicked] = useState<Food>()
  /** The numbers of the food I last picked. They stay if I then change its name. */
  const [pickedNumbers, setPickedNumbers] = useState<Per100g>()

  const g = num(grams)
  const sizes = sizesOf({ name: picked?.name ?? item.food?.name ?? name, servings: picked?.servings ?? item.food?.servings })
  const valid = name.trim().length > 0 && g > 0

  const changeGrams = (value: string) => {
    setGrams(value)
    setAmountChosen(true)
    if (num(value) <= 0) return
    if (pickedNumbers) setNumbers(asText(scale(pickedNumbers, num(value))))
    else if (!isNew && item.grams > 0) setNumbers(asText(withGrams(item, num(value)).macros))
  }

  const pick = (food: Food) => {
    // A calorie or protein amount I typed stays exact: the grams follow the new food's numbers.
    const typed = item.typed && grams === String(item.grams) ? exactGrams(item.typed, food.per100g, food)?.grams : undefined
    const amount = typed ?? (amountChosen && g > 0 ? g : usualGrams(food))
    setPicked(food)
    setPickedNumbers(food.per100g)
    setName(foodLabel(food))
    setGrams(String(amount))
    setNumbers(asText(scale(food.per100g, amount)))
  }

  const changeName = (value: string) => {
    setName(value)
    setPicked(undefined)
  }

  const save = () => {
    const macros: Macros = {
      calories: num(numbers.calories),
      protein: num(numbers.protein),
      carbs: num(numbers.carbs),
      fat: num(numbers.fat),
    }
    const scaled = g === item.grams ? item.macros : withGrams(item, g).macros
    const typedOwnNumbers = FIELDS.some(({ key }) => macros[key] !== scaled[key])
    // A food I renamed by hand is no longer that known food.
    const food = pickedNumbers ? picked : name.trim() === item.name ? item.food : undefined
    // Keep my typed amount unless I changed the grams by hand.
    const keepTyped = item.typed && (g === item.grams || (picked && item.typed && exactGrams(item.typed, picked.per100g, picked)?.grams === g))
    onSave({ ...item, name: name.trim(), grams: g, macros, food, edited: true, estimate: !pickedNumbers && item.estimate && !typedOwnNumbers, typed: keepTyped ? item.typed : undefined, size: keepTyped ? item.size : undefined, assumed: item.assumed && food?.id && food.id === item.food?.id ? { ...item.assumed, amount: amountWords(food, g) } : undefined })
  }

  return (
    <Sheet title={isNew ? `Add ${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}` : `Edit ${noun}`} onClose={onClose} onEnter={valid ? save : undefined}>
      <div className="space-y-3">
        <NameSearch value={name} onChange={changeName} onPick={pick} autoFocus={isNew} />
        <label className={labelClass}>
          Amount (g)
          <input type="number" inputMode="decimal" min="0" value={grams} onChange={(e) => changeGrams(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        {sizes.length > 0 && (
          <div className="flex flex-wrap gap-2" aria-label="Sizes">
            {sizes.map((s) => (
              <button key={s.label} type="button" onClick={() => changeGrams(String(s.grams))} className="rounded-full bg-soft px-3 py-1.5 text-xs font-bold text-brand">
                {sizeText(s)}
              </button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {FIELDS.map(({ key, label }) => (
            <label key={key} className={labelClass}>
              {label}
              <input
                type="number"
                inputMode="decimal"
                min="0"
                value={numbers[key]}
                onChange={(e) => setNumbers({ ...numbers, [key]: e.target.value })}
                className={`${inputClass} mt-1`}
              />
            </label>
          ))}
        </div>
      </div>
      <Button disabled={!valid} onClick={save} className="mt-5">
        {isNew ? `Add ${noun}` : 'Save changes'}
      </Button>
      {!isNew && (
        <Button variant="dangerOutline" onClick={onRemove} className="mt-3">
          Remove this {noun}
        </Button>
      )}
    </Sheet>
  )
}

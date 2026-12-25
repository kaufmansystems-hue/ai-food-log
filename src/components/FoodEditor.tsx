import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import Sheet from './Sheet.tsx'
import NameSearch from './NameSearch.tsx'
import { Button, inputClass, labelClass } from './ui.tsx'
import { shared, type Food, type FoodSource, type Per100g } from '../services/db.ts'
import { usualGrams } from '../services/myFoods.ts'
import { isSuspect, per100gFromServing, round1 } from '../services/nutrition.ts'

interface Props {
  title: string
  initial?: Partial<Food>
  source: FoodSource
  barcode?: string
  /** Show fiber / sugar / sodium inputs. */
  extras?: boolean
  saveLabel?: string
  /** When given (editing an existing food), shows a Delete button with a confirm step. */
  onDelete?: () => void
  onSave: (food: Food) => void
  onClose: () => void
}

const num = (s: string): number => Number(s) || 0
const optNum = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s) || 0)

/** Edit a food using per-serving values (as printed on a label); stored per 100 g. */
export default function FoodEditor({ title, initial, source, barcode, extras, saveLabel = 'Save', onDelete, onSave, onClose }: Props) {
  const serving = initial?.defaultServingGrams ?? 100
  const k = serving / 100
  const p = initial?.per100g
  const [confirming, setConfirming] = useState(false)
  const [name, setName] = useState(initial?.name ?? '')
  const [brand, setBrand] = useState(initial?.brand ?? '')
  const [sg, setSg] = useState(String(serving))
  const [cal, setCal] = useState(p ? String(Math.round(p.calories * k)) : '')
  const [pro, setPro] = useState(p ? String(round1(p.protein * k)) : '')
  const [carb, setCarb] = useState(p ? String(round1(p.carbs * k)) : '')
  const [fat, setFat] = useState(p ? String(round1(p.fat * k)) : '')
  const [fiber, setFiber] = useState(p?.fiber != null ? String(round1(p.fiber * k)) : '')
  const [sugar, setSugar] = useState(p?.sugar != null ? String(round1(p.sugar * k)) : '')
  const [sodium, setSodium] = useState(p?.sodium != null ? String(Math.round(p.sodium * k)) : '')
  /** Vitamins and minerals per 100 g, kept as they are: they aren't typed here. */
  const [micros, setMicros] = useState(p?.micros)
  /** A new food starts at a default serving, which is not one I chose. */
  const [servingChosen, setServingChosen] = useState(initial?.defaultServingGrams != null)
  /** The numbers of the food I picked, until I type my own. */
  const [picked, setPicked] = useState<Per100g>()

  const servingG = num(sg)

  const fillNumbers = (n: Per100g, grams: number) => {
    const f = grams / 100
    const tenths = (v?: number): string => (v == null ? '' : String(round1(v * f)))
    setCal(String(Math.round(n.calories * f)))
    setPro(tenths(n.protein))
    setCarb(tenths(n.carbs))
    setFat(tenths(n.fat))
    setFiber(tenths(n.fiber))
    setSugar(tenths(n.sugar))
    setSodium(n.sodium == null ? '' : String(Math.round(n.sodium * f)))
  }

  const pick = (food: Food) => {
    const grams = servingChosen && servingG > 0 ? servingG : usualGrams(food)
    setName(food.name)
    setBrand(food.brand ?? '')
    setSg(String(grams))
    setPicked(food.per100g)
    setMicros(food.per100g.micros)
    fillNumbers(food.per100g, grams)
  }

  const changeServing = (value: string) => {
    setSg(value)
    setServingChosen(true)
    if (picked && num(value) > 0) fillNumbers(picked, num(value))
  }

  /** Typing a number by hand means it is mine, so a new serving no longer resets it. */
  const typed = (set: (value: string) => void) => (value: string) => {
    set(value)
    setPicked(undefined)
  }

  const valid = name.trim() !== '' && servingG > 0

  const save = () => {
    const per100g: Per100g = per100gFromServing(servingG, {
      calories: num(cal),
      protein: num(pro),
      carbs: num(carb),
      fat: num(fat),
      fiber: optNum(fiber),
      sugar: optNum(sugar),
      sodium: optNum(sodium),
    })
    if (micros) per100g.micros = micros
    const p = initial?.per100g
    // Typing the numbers in from the label makes them exact, so the flag goes.
    const retyped = !!p && (['calories', 'protein', 'carbs', 'fat'] as const).some((k) => Math.abs(per100g[k] - p[k]) > 0.05)
    onSave({
      ...initial,
      checkLabel: retyped ? undefined : initial?.checkLabel,
      name: name.trim(),
      brand: brand.trim() || undefined,
      barcode: barcode ?? initial?.barcode,
      per100g,
      defaultServingGrams: servingG,
      usualGrams: servingG === initial?.defaultServingGrams ? initial?.usualGrams : undefined,
      source,
      suspect: isSuspect(per100g),
    })
  }

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="space-y-3">
        <ChangedBy food={initial} />
        {initial?.imported && <p className="text-xs text-muted">Imported from Cronometer{initial.servings?.length ? `. Serving: ${initial.servings.map((s) => `${s.label} = ${s.grams} g`).join(', ')}` : ''}.</p>}
        {initial?.checkLabel?.length ? (
          <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
            Only approximate: {initial.checkLabel.join(', ')}. Check them against the label and correct them here, or scan the label.
          </p>
        ) : null}
        <NameSearch value={name} onChange={setName} onPick={pick} />
        <Text label="Brand (optional)" value={brand} onChange={setBrand} />
        <div className="grid grid-cols-2 gap-3">
          <Num label="Serving (g)" value={sg} onChange={changeServing} />
          <Num label="Calories / serving" value={cal} onChange={typed(setCal)} />
          <Num label="Protein (g)" value={pro} onChange={typed(setPro)} />
          <Num label="Carbs (g)" value={carb} onChange={typed(setCarb)} />
          <Num label="Fat (g)" value={fat} onChange={typed(setFat)} />
          {extras && <Num label="Fiber (g)" value={fiber} onChange={typed(setFiber)} />}
          {extras && <Num label="Sugar (g)" value={sugar} onChange={typed(setSugar)} />}
          {extras && <Num label="Sodium (mg)" value={sodium} onChange={typed(setSodium)} />}
        </div>
      </div>
      <Button disabled={!valid} onClick={save} className="mt-5">
        {saveLabel}
      </Button>
      {onDelete &&
        (confirming ? (
          <div className="mt-4 rounded-card bg-danger-soft p-4 text-pink-ink">
            <p className="mb-3 text-sm text-danger">
              Delete "{initial?.name}"? Meals you already logged with it will stay.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="danger" onClick={onDelete}>
                Yes, delete
              </Button>
              <Button variant="soft" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="dangerOutline" onClick={() => setConfirming(true)} className="mt-3">
            Delete this food
          </Button>
        ))}
    </Sheet>
  )
}

/** Foods belong to the whole family, so say who last changed this one. */
export function ChangedBy({ food }: { food?: { updatedBy?: string; updatedAt?: number } }) {
  const person = useLiveQuery(async () => (await shared.device.get('main'))?.people?.find((p) => p.id === food?.updatedBy), [food?.updatedBy])
  if (!person || !food?.updatedAt) return null
  const day = new Date(food.updatedAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
  return <p className="text-xs text-muted">Changed by {person.name} on {day}</p>
}

function Text({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className={labelClass}>
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} mt-1`} />
    </label>
  )
}

function Num({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className={labelClass}>
      {label}
      <input
        type="number"
        inputMode="decimal"
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} mt-1`}
      />
    </label>
  )
}

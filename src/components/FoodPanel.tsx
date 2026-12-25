import FoodTags from './FoodTags.tsx'
import { originOf } from './Autocomplete.tsx'
import { Button, Card } from './ui.tsx'
import type { Food } from '../services/db.ts'
import { usualGrams } from '../services/myFoods.ts'
import { extrasFor, scale } from '../services/nutrition.ts'
import { MICRO, microsFor, showMicro } from '../services/micros.ts'
import { sizeLine } from '../services/sizes.ts'

/** On a computer, My Foods shows the food you picked beside the list: its numbers for your usual amount, and Log and Edit. */
export default function FoodPanel({ food, onLog, onEdit }: { food: Food | undefined; onLog: (food: Food) => void; onEdit: (food: Food) => void }) {
  if (!food)
    return (
      <Card className="flex min-h-60 items-center justify-center p-6">
        <p className="text-sm text-muted">Pick a food on the left to see it here.</p>
      </Card>
    )
  const grams = usualGrams(food)
  const m = scale(food.per100g, grams)
  const extras = extrasFor(food.per100g, grams)
  const { calories, protein, carbs, fat } = food.per100g
  const micros = microsFor(food, grams)
  const extraRows = [
    { label: 'Fiber', value: extras.fiber, unit: 'g' },
    { label: 'Sugar', value: extras.sugar, unit: 'g' },
    { label: 'Sodium', value: extras.sodium, unit: 'mg' },
  ].filter((r) => r.value !== undefined)
  const boxes = [
    { label: 'Calories', value: String(m.calories) },
    { label: 'Protein', value: `${m.protein} g` },
    { label: 'Carbs', value: `${m.carbs} g` },
    { label: 'Fat', value: `${m.fat} g` },
  ]

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold tracking-tight">{food.name}</h2>
          <p className="mt-1 text-sm text-muted">
            {food.brand ? `${food.brand} · ` : ''}
            {originOf(food)}
            {food.barcode ? ` · barcode ${food.barcode}` : ''}
          </p>
          <FoodTags food={food} block />
        </div>
        <Button variant="outline" size="md" onClick={() => onEdit(food)} aria-label={`Edit ${food.name} on the right`}>
          Edit
        </Button>
        <Button size="md" onClick={() => onLog(food)} aria-label={`Log ${food.name}`}>
          Log this
        </Button>
      </div>

      <p className="text-sm">
        For your usual amount, <span className="font-bold tabular-nums">{grams} g</span>
        {sizeLine(food) && <span className="text-muted"> · {sizeLine(food)}</span>}
      </p>

      <div className="grid grid-cols-4 rounded-card border border-line">
        {boxes.map((b, i) => (
          <div key={b.label} className={`p-4 ${i < 3 ? 'border-r border-line' : ''}`}>
            <p className="text-xs text-muted">{b.label}</p>
            <p className="mt-0.5 text-2xl font-bold tabular-nums">{b.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-6 text-sm">
        <div>
          <p className="mb-1.5 font-bold">Per 100 g</p>
          <ul className="divide-y divide-line">
            <li className="flex justify-between py-2"><p>Calories</p><span className="tabular-nums">{calories}</span></li>
            <li className="flex justify-between py-2"><p>Protein</p><span className="tabular-nums">{protein} g</span></li>
            <li className="flex justify-between py-2"><p>Carbs</p><span className="tabular-nums">{carbs} g</span></li>
            <li className="flex justify-between py-2"><p>Fat</p><span className="tabular-nums">{fat} g</span></li>
          </ul>
        </div>
        {extraRows.length > 0 && (
          <div>
            <p className="mb-1.5 font-bold">More nutrients <span className="font-normal text-muted">for {grams} g</span></p>
            <ul className="divide-y divide-line">
              {extraRows.map((r) => (
                <li key={r.label} className="flex justify-between py-2">
                  <p>{r.label}</p>
                  <span className="tabular-nums">
                    {r.value} {r.unit}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {micros.length > 0 && (
        <div className="text-sm">
          <p className="mb-1.5 font-bold">Vitamins and minerals <span className="font-normal text-muted">for {grams} g</span></p>
          <ul className="grid grid-cols-2 gap-x-6">
            {micros.map(({ key: k, amount: v, guess }) => (
              <li key={k} className="flex justify-between border-t border-line py-2">
                <p>{MICRO[k].label}</p>
                <span className="tabular-nums">{guess ? '~' : ''}{showMicro(k, v)}</span>
              </li>
            ))}
          </ul>
          {micros.some((m) => m.guess) && <p className="mt-1 text-xs text-muted">~ is an AI estimate.</p>}
        </div>
      )}
    </Card>
  )
}

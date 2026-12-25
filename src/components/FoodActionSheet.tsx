import FoodSheet from './FoodSheet.tsx'
import FoodEditor from './FoodEditor.tsx'
import RecipeEditScreen from './RecipeEditScreen.tsx'
import RecipeLogSheet from './RecipeLogSheet.tsx'
import { useState } from 'react'
import type { Food } from '../services/db.ts'
import { deleteFood, logFood, saveFood } from '../services/foods.ts'
import { usualGrams } from '../services/myFoods.ts'
import { mealForNow, nowTime } from '../services/mealTimes.ts'
import { syncRecipeFood } from '../services/recipes.ts'
import { todayStr } from '../services/dates.ts'

export type FoodAction = { kind: 'log'; food: Food } | { kind: 'edit'; food?: Food; name?: string } | null

interface Props {
  action: FoodAction
  onClose: () => void
  onMessage: (message: string, undo?: () => Promise<void>) => void
}

/** The log, add, edit and delete panels shared by Search and My Foods. */
export default function FoodActionSheet({ action, onClose, onMessage }: Props) {
  const [changing, setChanging] = useState<Food | null>(null)
  if (changing)
    return (
      <RecipeLogSheet
        food={changing}
        date={todayStr()}
        onLogged={onMessage}
        onClose={() => {
          setChanging(null)
          onClose()
        }}
      />
    )
  if (action?.kind === 'log') {
    const { food } = action
    return (
      <FoodSheet
        title={food.name}
        subtitle={food.brand}
        per100g={food.per100g}
        initialGrams={usualGrams(food)}
        servingGrams={food.defaultServingGrams}
        sizes={food.servings}
        food={food}
        initialWhen={{ date: todayStr(), time: nowTime(), meal: mealForNow() }}
        suspect={food.suspect}
        confirmLabel="Log"
        onConfirm={(g, when) => {
          void logFood(food, g, when.date, when.meal, { time: when.time })
          onClose()
          onMessage(`Logged ${food.name}`)
        }}
        onChangeFirst={food.source === 'recipe' && food.id ? () => setChanging(food) : undefined}
        onClose={onClose}
      />
    )
  }
  if (action?.kind === 'edit' && action.food?.source === 'recipe' && action.food.id) {
    const { food } = action
    return (
      <RecipeEditScreen
        food={food}
        onDelete={() => {
          void deleteFood(food)
          onClose()
          onMessage(`Deleted ${food.name}`)
        }}
        onClose={onClose}
        onMessage={onMessage}
      />
    )
  }
  if (action?.kind === 'edit') {
    const { food, name } = action
    return (
      <FoodEditor
        title={food ? 'Edit food' : 'New food'}
        initial={food ?? (name ? { name } : undefined)}
        source={food?.source ?? 'user'}
        extras
        onDelete={
          food
            ? () => {
                void deleteFood(food)
                onClose()
                onMessage(`Deleted ${food.name}`)
              }
            : undefined
        }
        onSave={(edited) => {
          // An edited food stays in My Foods even if it came from a search.
          void saveFood({ ...edited, lastUsedAt: edited.lastUsedAt ?? (edited.id ? Date.now() : undefined) }).then(syncRecipeFood)
          onClose()
        }}
        onClose={onClose}
      />
    )
  }
  return null
}

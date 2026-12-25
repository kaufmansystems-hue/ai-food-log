import type { Food } from '../services/db.ts'

/** Small tags after a food's name in a list: recipes, and drafts whose numbers aren't complete yet. */
export default function FoodTags({ food, block }: { food: Food; block?: boolean }) {
  if (food.source !== 'recipe' && !food.checkLabel?.length) return null
  const pill = 'ml-1.5 inline-block rounded px-1.5 py-0.5 align-middle text-[10px] font-bold leading-none'
  if (block)
    return (
      <span className="-ml-1.5 block">
        <FoodTags food={food} />
      </span>
    )
  return (
    <>
      {food.source === 'recipe' && !food.draft && <span className={`${pill} bg-soft text-brand`}>Recipe</span>}
      {food.source === 'recipe' && food.draft && <span className={`${pill} bg-warn-soft text-warn`}>Draft – numbers incomplete</span>}
      {!!food.checkLabel?.length && <span className={`${pill} bg-warn-soft text-warn`}>Check label</span>}
    </>
  )
}

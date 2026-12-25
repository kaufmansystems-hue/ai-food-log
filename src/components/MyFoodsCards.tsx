import type { ReactNode } from 'react'
import { Button, Card } from './ui.tsx'
import { BoltIcon, BookIcon, ChevronRightIcon, ListIcon, PlusIcon, StarIcon } from './icons.tsx'

function SectionCard({
  icon,
  title,
  detail,
  names,
  onOpen,
  children,
}: {
  icon: ReactNode
  title: string
  detail: string
  names: string[]
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <Card className="p-card">
      <button onClick={onOpen} aria-label={`Open ${title}`} className="flex w-full items-center gap-3 text-left">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-control border border-edge bg-card text-ink">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-extrabold">{title}</span>
          <span className="block text-xs text-muted">{detail}</span>
        </span>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-control border border-edge bg-card text-ink">
          <ChevronRightIcon className="size-4" />
        </span>
      </button>
      <p className="mt-2 truncate text-xs text-muted">{names.length ? `${names.length} saved · ${names.slice(0, 3).join(', ')}` : 'Nothing saved yet'}</p>
      <div className="mt-3 flex flex-wrap gap-2">{children}</div>
    </Card>
  )
}

const add = (label: string, onClick: () => void) => (
  <Button variant="soft" size="md" onClick={onClick}>
    <PlusIcon className="size-4 shrink-0" />
    {label}
  </Button>
)

interface Props {
  meals: string[]
  recipes: string[]
  foods: string[]
  repeats: string[]
  onOpen: (pill: 'meals' | 'recipes' | 'foods' | 'repeats') => void
  onCreateMeal: () => void
  onCreateRecipe: () => void
  onImportRecipe: () => void
  onCreateFood: () => void
  onSetUpRepeat: () => void
}

/** The four sections of My Foods, each showing what is really saved. */
export default function MyFoodsCards({ meals, recipes, foods, repeats, onOpen, onCreateMeal, onCreateRecipe, onImportRecipe, onCreateFood, onSetUpRepeat }: Props) {
  return (
    <div className="space-y-3 desk:grid desk:grid-cols-2 desk:gap-4 desk:space-y-0">
      <SectionCard icon={<ListIcon />} title="My Meals" detail="Combine foods into one-tap meals." names={meals} onOpen={() => onOpen('meals')}>
        {add('Create meal', onCreateMeal)}
      </SectionCard>
      <SectionCard icon={<BookIcon />} title="My Recipes" detail="Build recipes or import from a website." names={recipes} onOpen={() => onOpen('recipes')}>
        {add('Create recipe', onCreateRecipe)}
        <Button variant="outline" size="md" onClick={onImportRecipe}>
          Import recipe
        </Button>
      </SectionCard>
      <SectionCard icon={<BoltIcon />} title="My Foods" detail="Add products and custom nutrition." names={foods} onOpen={() => onOpen('foods')}>
        {add('Create food', onCreateFood)}
      </SectionCard>
      <SectionCard icon={<StarIcon />} title="Repeat Items" detail="Your regular foods, ready to log." names={repeats} onOpen={() => onOpen('repeats')}>
        {add('Set up repeat', onSetUpRepeat)}
      </SectionCard>
    </div>
  )
}

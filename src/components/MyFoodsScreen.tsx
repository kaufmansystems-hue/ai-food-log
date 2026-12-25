import { useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import FoodActionSheet, { type FoodAction } from './FoodActionSheet.tsx'
import FoodPicker from './FoodPicker.tsx'
import FoodPanel from './FoodPanel.tsx'
import FoodRow from './FoodRow.tsx'
import { MacroCells, MacroHeading } from './MacroColumns.tsx'
import MealEditor from './MealEditor.tsx'
import MealLogSheet from './MealLogSheet.tsx'
import MyFoodsCards from './MyFoodsCards.tsx'
import RecipeEditor from './RecipeEditor.tsx'
import RecipeSheet from './RecipeSheet.tsx'
import { Toast, useToast } from './Toast.tsx'
import { Button, Card, LinkButton, ScreenHeader, inputClass } from './ui.tsx'
import { ChevronRightIcon, SearchIcon, StarIcon } from './icons.tsx'
import UsualBrandsScreen from './UsualBrandsScreen.tsx'
import { db, type Food, type SavedMeal } from '../services/db.ts'
import { logFood } from '../services/foods.ts'
import { logSavedMeal } from '../services/meals.ts'
import { myFoods, toggleFavorite, usualGrams } from '../services/myFoods.ts'
import { mealForNow, scale, sumMacros } from '../services/nutrition.ts'
import { loggedWords, logUsual, usuals, type Usual } from '../services/usuals.ts'
import { todayStr } from '../services/dates.ts'
import { useRoomy } from '../services/desktop.ts'

const PILLS = [
  { id: 'all', label: 'All' },
  { id: 'meals', label: 'Meals' },
  { id: 'recipes', label: 'Recipes' },
  { id: 'foods', label: 'Foods' },
  { id: 'repeats', label: 'Repeats' },
] as const
type Pill = (typeof PILLS)[number]['id']

type Panel = { kind: 'meal'; meal?: SavedMeal } | { kind: 'changeMeal'; meal: SavedMeal } | { kind: 'newRecipe' } | { kind: 'importRecipe' } | { kind: 'pick' } | null

function Group({ title, empty, heading, children }: { title: string; empty?: boolean; heading: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-eyebrow font-bold uppercase tracking-wider text-muted">{title}</h2>
      {empty ? (
        <p className="py-3 text-sm text-muted">Nothing here yet.</p>
      ) : (
        <Card className="px-card">
          {heading}
          <ul className="divide-y divide-line">{children}</ul>
        </Card>
      )}
    </section>
  )
}

export default function MyFoodsScreen() {
  const [pill, setPill] = useState<Pill>('all')
  const [query, setQuery] = useState('')
  const [action, setAction] = useState<FoodAction>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  /** On a wide computer window: the food open beside the list. */
  const desktop = useRoomy()
  const [openId, setOpenId] = useState<string | null>(null)
  const { toast, say, hide } = useToast()
  const [brands, setBrands] = useState(false)

  const meals = useLiveQuery(() => db.meals.orderBy('name').toArray()) ?? []
  const mine = useLiveQuery(() => myFoods(5000)) ?? []
  const repeats = useLiveQuery(() => usuals(100)) ?? []

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = (name: string, brand = '') => words.every((w) => `${name} ${brand}`.toLowerCase().includes(w))
  const allRecipes = mine.filter((f) => f.source === 'recipe')
  const allFoods = mine.filter((f) => f.source !== 'recipe')
  const shownMeals = meals.filter((m) => found(m.name))
  const shownRecipes = allRecipes.filter((f) => found(f.name, f.brand))
  const shownFoods = allFoods.filter((f) => found(f.name, f.brand))
  const shownRepeats = repeats.filter(({ food }) => found(food.name, food.brand))

  const showCards = pill === 'all' && !words.length
  const openFood = mine.find((f) => f.id === openId) ?? (pill === 'recipes' ? shownRecipes[0] : shownFoods[0] ?? shownRecipes[0])
  const show = (id: Pill) => pill === id || (pill === 'all' && id !== 'repeats')
  const nothingFound = words.length > 0 && ![show('meals') && shownMeals, show('recipes') && shownRecipes, show('foods') && shownFoods, show('repeats') && shownRepeats].some((l) => l && l.length)

  const foodRows = (foods: Food[]) =>
    foods.map((f) => (
      <FoodRow
        key={f.id}
        food={f}
        open={desktop && f.id === openFood?.id}
        onLog={() => (desktop ? setOpenId(f.id ?? null) : setAction({ kind: 'log', food: f }))}
        onEdit={() => setAction({ kind: 'edit', food: f })}
      />
    ))

  const logMeal = async (meal: SavedMeal) => {
    say(`Logged ${meal.name}`, await logSavedMeal(meal, todayStr()))
  }

  const logRepeat = async ({ food }: Usual) => {
    const r = await logUsual(food, todayStr(), mealForNow())
    say(loggedWords(r), r)
  }

  const undo = (run: () => Promise<void>) => {
    hide()
    run().catch(() => say("Couldn't undo that"))
  }

  return (
    <div>
      <ScreenHeader
        eyebrow="Fuel Log"
        title="My Foods."
        subtitle="Everything you make and eat again."
        right={
          <button onClick={() => searchBox.current?.focus()} aria-label="Find in My Foods" className="flex size-10 shrink-0 items-center justify-center rounded-control border border-edge bg-card text-ink">
            <SearchIcon />
          </button>
        }
      />
      <div className={`px-page pt-4 desk:pt-6 ${desktop ? 'grid grid-cols-[minmax(0,1fr)_26rem] items-start gap-6' : ''}`}>
      <div className="space-y-4">
        <input
          ref={searchBox}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find your foods, meals, recipes…"
          aria-label="Find your foods, meals, recipes"
          autoComplete="off"
          className={inputClass}
        />
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {PILLS.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setPill(id)}
              aria-pressed={pill === id}
              className={`shrink-0 rounded-full border px-2.5 py-2 text-sm font-bold ${pill === id ? 'border-accent-soft bg-accent-soft text-accent' : 'border-edge bg-card text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button onClick={() => setBrands(true)} className="flex w-full items-center justify-between rounded-card border border-line bg-card px-card py-3 text-left">
          <span>
            <span className="block font-bold">Your usual brands</span>
            <span className="block text-xs text-muted">What "bread" or "yogurt" means when you don't say which</span>
          </span>
          <ChevronRightIcon className="size-5 text-muted" />
        </button>

        {showCards ? (
          <MyFoodsCards
            meals={meals.map((m) => m.name)}
            recipes={allRecipes.map((f) => f.name)}
            foods={allFoods.map((f) => f.name)}
            repeats={repeats.map(({ food }) => food.name)}
            onOpen={setPill}
            onCreateMeal={() => setPanel({ kind: 'meal' })}
            onCreateRecipe={() => setPanel({ kind: 'newRecipe' })}
            onImportRecipe={() => setPanel({ kind: 'importRecipe' })}
            onCreateFood={() => setAction({ kind: 'edit' })}
            onSetUpRepeat={() => setPanel({ kind: 'pick' })}
          />
        ) : (
          <>
            {nothingFound && <p className="py-6 text-center text-sm text-muted">No matches.</p>}
            {show('meals') && (shownMeals.length > 0 || !words.length) && (
              <Group title="Meals" empty={!shownMeals.length} heading={<MacroHeading basis="Whole meal" className="pr-51" />}>
                {shownMeals.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{m.name}</span>
                      <span className="block text-xs text-muted desk:hidden">
                        {m.items.length} item{m.items.length === 1 ? '' : 's'} · {sumMacros(m.items).calories} kcal
                      </span>
                      <span className="hidden text-xs text-muted desk:block">
                        {m.items.length} item{m.items.length === 1 ? '' : 's'}
                      </span>
                    </span>
                    <MacroCells macros={sumMacros(m.items)} />
                    <Button variant="soft" size="sm" aria-label={`Log ${m.name}`} onClick={() => void logMeal(m)} className="desk:w-14">
                      Log
                    </Button>
                    <LinkButton aria-label={`Change and log ${m.name}`} onClick={() => setPanel({ kind: 'changeMeal', meal: m })} className="desk:w-16 desk:text-right">
                      Change
                    </LinkButton>
                    <LinkButton aria-label={`Edit ${m.name}`} onClick={() => setPanel({ kind: 'meal', meal: m })} className="desk:w-12 desk:text-right">
                      Edit
                    </LinkButton>
                  </li>
                ))}
              </Group>
            )}
            {show('recipes') && (shownRecipes.length > 0 || !words.length) && (
              <Group title="Recipes" empty={!shownRecipes.length} heading={<MacroHeading basis="Per 100 g" className="pr-14" />}>
                {foodRows(shownRecipes)}
              </Group>
            )}
            {show('foods') && (shownFoods.length > 0 || !words.length) && (
              <Group title="Foods" empty={!shownFoods.length} heading={<MacroHeading basis="Per 100 g" className="pr-14" />}>
                {foodRows(shownFoods)}
              </Group>
            )}
            {show('repeats') && (shownRepeats.length > 0 || !words.length) && (
              <Group title="Repeats" empty={!shownRepeats.length} heading={<MacroHeading basis="Usual amount" className="pr-11" />}>
                {shownRepeats.map((r) => (
                  <li key={r.food.id} className="flex items-center gap-2">
                    <button onClick={() => void logRepeat(r)} aria-label={`Log ${r.food.name}`} className="min-w-0 flex-1 py-3 text-left desk:flex desk:items-center desk:gap-4">
                      <span className="block min-w-0 desk:flex-1">
                        <span className="block truncate font-bold">{r.food.name}</span>
                        <span className="block text-xs text-muted tabular-nums desk:hidden">
                          {r.calories} kcal · {r.grams} g · tap to log
                        </span>
                        <span className="hidden text-xs text-muted tabular-nums desk:block">{r.grams} g</span>
                      </span>
                      <MacroCells macros={scale(r.food.per100g, r.grams)} />
                    </button>
                    <button
                      onClick={() => void toggleFavorite(r.food)}
                      aria-label={r.food.favorite ? `Unpin ${r.food.name}` : `Pin ${r.food.name}`}
                      aria-pressed={!!r.food.favorite}
                      className={`shrink-0 p-2 ${r.food.favorite ? 'text-brand' : 'text-muted'}`}
                    >
                      <StarIcon filled={r.food.favorite} className="size-5" />
                    </button>
                  </li>
                ))}
              </Group>
            )}
          </>
        )}
      </div>
      {desktop && (
        <div className="sticky top-19">
          <FoodPanel food={openFood} onLog={(food) => setAction({ kind: 'log', food })} onEdit={(food) => setAction({ kind: 'edit', food })} />
        </div>
      )}
      </div>

      <FoodActionSheet action={action} onClose={() => setAction(null)} onMessage={say} />
      {panel?.kind === 'meal' && <MealEditor meal={panel.meal} onClose={() => setPanel(null)} onMessage={say} />}
      {panel?.kind === 'changeMeal' && <MealLogSheet meal={panel.meal} date={todayStr()} onLogged={say} onClose={() => setPanel(null)} />}
      {panel?.kind === 'newRecipe' && <RecipeEditor onClose={() => setPanel(null)} onMessage={say} />}
      {panel?.kind === 'importRecipe' && (
        <RecipeSheet
          onSaved={(food, logOne) => {
            setPanel(null)
            if (logOne) void logFood(food, usualGrams(food), todayStr(), mealForNow())
            say(`Saved ${food.name}`)
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === 'pick' && (
        <FoodPicker
          title="Pin a food to repeat"
          onPick={(food) => {
            if (!food.favorite) void toggleFavorite(food)
            setPanel(null)
            say(`${food.name} added to Repeat Items`)
          }}
          onClose={() => setPanel(null)}
        />
      )}
      <Toast toast={toast} onUndo={undo} />
      {brands && <UsualBrandsScreen onClose={() => setBrands(false)} />}
    </div>
  )
}

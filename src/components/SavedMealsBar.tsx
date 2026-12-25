import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import MealEditor from './MealEditor.tsx'
import MealLogSheet from './MealLogSheet.tsx'
import { Button, LinkButton, SectionTitle } from './ui.tsx'
import { db, type SavedMeal } from '../services/db.ts'
import { deleteSavedMeal, logSavedMeal } from '../services/meals.ts'
import { sumMacros } from '../services/nutrition.ts'

interface Props {
  date: string
  onLogged: (meal: SavedMeal, undo: () => Promise<void>) => void
  onMessage: (message: string, undo?: () => Promise<void>) => void
}

const kcal = (m: SavedMeal): number => sumMacros(m.items).calories

/** One-tap row of saved meals, plus a sheet to log, edit or delete them. */
export default function SavedMealsBar({ date, onLogged, onMessage }: Props) {
  const meals = useLiveQuery(() => db.meals.orderBy('name').toArray()) ?? []
  const [managing, setManaging] = useState(false)
  const [editing, setEditing] = useState<SavedMeal | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [changing, setChanging] = useState<SavedMeal | null>(null)

  const log = async (m: SavedMeal) => onLogged(m, await logSavedMeal(m, date))

  if (!meals.length) return null
  return (
    <div>
      <section aria-label="Saved meals">
        <SectionTitle action={<LinkButton onClick={() => setManaging(true)}>Manage</LinkButton>}>Your meals</SectionTitle>
        <div className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
        {meals.map((m) => (
          <button key={m.id} onClick={() => void log(m)} className="max-w-48 shrink-0 truncate rounded-full bg-soft px-4 py-2 text-sm font-bold text-brand">
            {m.name}
            <span className="font-normal"> {kcal(m)}</span>
          </button>
        ))}
        </div>
      </section>

      {managing && (
        <Sheet title="Saved meals" onClose={() => setManaging(false)}>
          <ul className="divide-y divide-line">
            {meals.map((m) => (
              <li key={m.id} className="py-3">
                <div className="flex items-baseline justify-between">
                  <span className="min-w-0 truncate font-medium">{m.name}</span>
                  <span className="ml-2 shrink-0 text-xs text-muted">
                    {m.items.length} item{m.items.length === 1 ? '' : 's'} · {kcal(m)} kcal
                  </span>
                </div>
                {deleting === m.id ? (
                  <div className="mt-2 flex items-center gap-2">
                    <span className="flex-1 text-sm text-danger">Delete this meal? Logged entries stay.</span>
                    <Button
                      variant="danger"
                      size="md"
                      onClick={() => {
                        void deleteSavedMeal(m.id!)
                        setDeleting(null)
                        if (meals.length === 1) setManaging(false)
                      }}
                    >
                      Yes, delete
                    </Button>
                    <Button variant="soft" size="md" onClick={() => setDeleting(null)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <div className="mt-2 grid grid-cols-2 gap-2 text-sm desk:grid-cols-4">
                    <Button
                      size="md"
                      onClick={() => {
                        void log(m)
                        setManaging(false)
                      }}
                    >
                      Log
                    </Button>
                    <Button variant="soft" size="md" aria-label={`Change and log ${m.name}`} onClick={() => setChanging(m)}>
                      Change & log
                    </Button>
                    <Button variant="soft" size="md" aria-label={`Edit ${m.name}`} onClick={() => setEditing(m)}>
                      Edit
                    </Button>
                    <Button variant="dangerOutline" size="md" onClick={() => setDeleting(m.id!)}>
                      Delete
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {changing && (
        <MealLogSheet
          meal={changing}
          date={date}
          onLogged={onMessage}
          onClose={() => {
            setChanging(null)
            setManaging(false)
          }}
        />
      )}
      {editing && (
        <MealEditor
          meal={editing}
          onClose={() => {
            setEditing(null)
            setManaging(false)
          }}
          onMessage={onMessage}
        />
      )}
    </div>
  )
}

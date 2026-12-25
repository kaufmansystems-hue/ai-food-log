import { sizeChoices, typedText } from '../services/amounts.ts'
import { sizeCount } from '../services/sizes.ts'
import type { ServingSize } from '../services/db.ts'
import LoadingWords from './LoadingWords.tsx'
import { useEffect, useRef, useState } from 'react'
import { Button, Card, DeskScrim, deskWindow } from './ui.tsx'
import { ArrowLeftIcon, PencilIcon, PlusIcon } from './icons.tsx'
import ReviewItemSheet from './ReviewItemSheet.tsx'
import WhenPicker, { type When } from './WhenPicker.tsx'
import { blankReviewItem, logReviewItems, withFood, withGrams, type ReviewItem } from '../services/review.ts'
import AssumedNote from './AssumedNote.tsx'
import { foodById } from '../services/myFoods.ts'
import { mealForNow, nowTime } from '../services/mealTimes.ts'
import { isDesktop } from '../services/desktop.ts'
import { useBackButton } from '../services/native.ts'
import { sumMacros } from '../services/nutrition.ts'

interface Props {
  /** null while the AI is still answering */
  items: ReviewItem[] | null
  /** More foods are still on their way. */
  reading: boolean
  /** a meal photo, shown small at the top */
  photoUrl?: string | null
  /** The AI stopped partway through. */
  cutShort: boolean
  onItemsChange: (items: ReviewItem[]) => void
  date: string
  onBack: () => void
  onLogged: (count: number, date: string) => void
}

type Editing = { item: ReviewItem; isNew: boolean } | null

/** Small, medium or large in one tap, for a size I typed. */
function SizeSwitch({ item, onPick }: { item: ReviewItem; onPick: (size: ServingSize) => void }) {
  const choices = sizeChoices({ name: item.food?.name ?? item.aiName, servings: item.food?.servings }, item.size)
  if (!choices.length) return null
  return (
    <div role="group" aria-label={`Size of ${item.name}`} className="-mt-1 flex flex-wrap gap-1.5 pb-3">
      {choices.map((s) => (
        <button key={s.label} type="button" aria-pressed={s.label === item.size?.label} onClick={() => onPick(s)} className={`rounded-full px-2.5 py-1 text-xs font-bold ${s.label === item.size?.label ? 'bg-brand text-card' : 'bg-soft text-brand'}`}>
          {s.label.replace(/^1 /, '')} · {s.grams} g
        </button>
      ))}
    </div>
  )
}

/** The same food in another size: grams and numbers follow. */
function switchSize(item: ReviewItem, size: ServingSize): ReviewItem {
  const count = item.typed && item.size ? item.typed.amount / sizeCount(item.size.label) : 1
  const grams = Math.round(count * size.grams * 10) / 10
  return { ...withGrams(item, grams), size, typed: item.typed && { amount: Math.round(count * sizeCount(size.label) * 100) / 100, unit: item.typed.unit }, edited: true }
}

function Tag({ item }: { item: ReviewItem }) {
  if (item.estimate) return <span className="rounded bg-warn-soft px-1.5 py-0.5 text-[11px] font-bold text-warn">AI estimate</span>
  return <span>{item.food ? 'Known food' : 'Your numbers'}</span>
}

/** Nothing here is saved until "Log all foods" is pressed. */
export default function ReviewScreen({ items, reading, photoUrl, cutShort, onItemsChange, date, onBack, onLogged }: Props) {
  const [editing, setEditing] = useState<Editing>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [when, setWhen] = useState<When>(() => ({ date, time: nowTime(), meal: mealForNow() }))
  /** Set at once, so taps landing before the next redraw cannot log twice. */
  const logging = useRef(false)
  useBackButton(onBack)

  const list = items ?? []
  const anyEstimate = list.some((i) => i.estimate)
  const total = sumMacros(list.map((i) => i.macros))
  const canLog = list.length > 0 && list.every((i) => i.grams > 0) && !saving && !reading

  const logAll = async () => {
    if (!canLog || logging.current) return
    logging.current = true
    setSaving(true)
    setError('')
    try {
      await logReviewItems(list, when)
      onLogged(list.length, when.date)
    } catch {
      setError("Couldn't save that. Your list is still here, so try again.")
      logging.current = false
      setSaving(false)
    }
  }

  // Enter logs on a computer, unless it is pressing something else. Holding the key from the box before cannot log.
  const pressEnter = useRef(logAll)
  pressEnter.current = logAll
  const editingNow = useRef(editing)
  editingNow.current = editing
  useEffect(() => {
    if (!isDesktop()) return
    // Leave the box behind, or Enter would send the same words again.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || editingNow.current) return
      if (!(e.target as Element).closest?.('input, textarea, select, button, a')) void pressEnter.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const saveItem = (item: ReviewItem) => {
    onItemsChange(editing?.isNew ? [...list, item] : list.map((i) => (i.key === item.key ? item : i)))
    setEditing(null)
  }

  return (
    <>
      <DeskScrim className="z-45" />
      <div
        className={`fixed inset-0 z-45 mx-auto md:max-w-app overflow-y-auto bg-page px-page text-ink ${deskWindow}`}
        style={{ paddingTop: 'calc(1rem + env(safe-area-inset-top))', paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}
      >
        <header className="relative flex h-10 items-center justify-center">
          <button onClick={onBack} aria-label="Back" className="absolute left-0 flex size-10 items-center justify-center rounded-control border border-edge bg-card text-ink">
            <ArrowLeftIcon />
          </button>
          <p className="font-bold">Check and log</p>
        </header>
        <div className="mt-4 flex items-center gap-3">
          {photoUrl && <img src={photoUrl} alt="Your meal photo" className="size-16 shrink-0 rounded-control object-cover" />}
          <h1 className="text-hero font-extrabold tracking-tight">Does this look right?</h1>
        </div>
        {photoUrl && items && <p className="mt-1 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">From your photo, so every food is an estimate. Check the amounts.</p>}

        {!items ? (
          <LoadingWords label={photoUrl ? 'Looking at your photo' : 'Reading what you ate'} className="mt-6" />
        ) : (
          <>
            <p className="mt-1 text-sm text-muted">Tap any food to correct it.</p>
            {list.length > 0 ? (
              <Card className="mt-4 px-card">
                <ul className="divide-y divide-line">
                  {list.map((item) => (
                    <li key={item.key}>
                      <button onClick={() => setEditing({ item, isNew: false })} className="flex w-full items-center gap-3 py-3 text-left">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold">{item.name}</span>
                          <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                            <span className={item.grams > 0 ? '' : 'font-bold text-danger'}>
                              {item.grams <= 0 ? 'Add an amount' : item.typed ? typedText(item.typed, item.grams, item.size) : `${item.grams} g`}
                            </span>
                            {item.typed && <span className="rounded bg-soft px-1.5 py-0.5 text-[11px] font-bold text-brand">Your amount</span>}
                            <Tag item={item} />
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5 rounded-control border border-line px-3 py-2 text-sm font-bold tabular-nums">
                          {item.macros.calories} kcal
                          <PencilIcon className="size-3.5 text-muted" />
                        </span>
                      </button>
                      {item.assumed && (
                        <span className="-mt-2 block pb-2">
                          <AssumedNote
                            assumed={item.assumed}
                            onSecond={async () => {
                              const food = item.assumed?.second && (await foodById(item.assumed.second.foodId))
                              if (food) onItemsChange(list.map((i) => (i.key === item.key ? { ...withFood(i, food), edited: true } : i)))
                            }}
                            onSearch={() => setEditing({ item, isNew: false })}
                            onAmount={() => setEditing({ item, isNew: false })}
                          />
                        </span>
                      )}
                      <SizeSwitch item={item} onPick={(size) => onItemsChange(list.map((i) => (i.key === item.key ? switchSize(i, size) : i)))} />
                    </li>
                  ))}
                </ul>
              </Card>
            ) : (
              !reading && <p className="mt-6 text-muted">No foods left. Add one, or go back.</p>
            )}
            {reading && <LoadingWords label="Finding the rest" variant="inline" className="mt-3" />}
            {cutShort && <p className="mt-3 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">The AI stopped early, so a food may be missing. Add it below if so.</p>}

            {list.length > 0 && (
              <Card className="mt-3 p-card">
                <div className="flex items-center justify-between font-bold">
                  <span>{anyEstimate ? 'Estimated total' : 'Total'}</span>
                  <span className="tabular-nums">{Math.round(total.calories)} kcal</span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-3">
                  {(['protein', 'carbs', 'fat'] as const).map((key) => (
                    <div key={key}>
                      <p className="text-xs capitalize text-muted">{key}</p>
                      <p className="text-title font-extrabold tabular-nums">{Math.round(total[key])}g</p>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {list.length > 0 && (
              <Card className="mt-3 p-card">
                <WhenPicker value={when} onChange={setWhen} />
              </Card>
            )}

            {anyEstimate && (
              <p className="mt-3 rounded-control bg-warn-soft px-4 py-3 text-sm text-warn">
                Estimates are not verified nutrition facts. Edit any guessed portions before logging.
              </p>
            )}
            {error && <p className="mt-3 rounded-control bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}

            <Button disabled={!canLog} onClick={() => void logAll()} className="mt-4">
              {saving ? 'Logging…' : '✓ Log all foods'}
            </Button>
            <Button variant="outline" onClick={() => setEditing({ item: blankReviewItem(), isNew: true })} className="mt-2">
              <PlusIcon className="size-4" />
              Add another food
            </Button>
        </>
      )}

      {editing && (
        <ReviewItemSheet
          item={editing.item}
          isNew={editing.isNew}
          onSave={saveItem}
          onRemove={() => {
            onItemsChange(list.filter((i) => i.key !== editing.item.key))
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
    </>
  )
}

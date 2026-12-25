import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import HealthToday from './HealthToday.tsx'
import TodaySummary from './TodaySummary.tsx'
import LogScreen from './LogScreen.tsx'
import WeekStrip from './WeekStrip.tsx'
import ChatScreen from './ChatScreen.tsx'
import MenuSheet, { MenuButton, type MenuItem } from './MenuSheet.tsx'
import AccountButton from './AccountButton.tsx'
import Sheet from './Sheet.tsx'
import { openCoach } from '../services/coachNav.ts'
import { openNutrients } from '../services/micros.ts'
import { openScreen } from '../services/screens.ts'
import UsualsManage from './UsualsManage.tsx'
import UsualsGrid from './UsualsGrid.tsx'
import EntryList from './EntryList.tsx'
import ReviewScreen from './ReviewScreen.tsx'
import UsualBrandsCard from './UsualBrandsCard.tsx'
import UpdateBanner from './UpdateBanner.tsx'
import BarcodeScanner from './BarcodeScanner.tsx'
import FoodSheet from './FoodSheet.tsx'
import FoodEditor from './FoodEditor.tsx'
import FoodPicker from './FoodPicker.tsx'
import RecipeLogSheet from './RecipeLogSheet.tsx'
import Autocomplete from './Autocomplete.tsx'
import LabelScan from './LabelScan.tsx'
import RecipeSheet from './RecipeSheet.tsx'
import SavedMealsBar from './SavedMealsBar.tsx'
import NameSheet from './NameSheet.tsx'
import ProblemSheet from './ProblemSheet.tsx'
import QuickAdd from './QuickAdd.tsx'
import SyncBadge from './SyncBadge.tsx'
import BarcodeTrouble from './BarcodeTrouble.tsx'
import MoreNutrients from './MoreNutrients.tsx'
import { NutrientsToday } from './NutrientsScreen.tsx'
import SelectionBar from './SelectionBar.tsx'
import { FastingCard, FatShareLine, TimesYouAte } from './FastingToday.tsx'
import { CoachTargetLine, CoachToday, useCoachToday, LogWeightSheet } from './Coach.tsx'
import { ClientsSwitch, CoachSetLine, CoachedRow, PlannedMeals } from './HealthCoach.tsx'
import { BigButton, Button, LinkButton, MainAction, ScreenHeader, SectionTitle, inputClass, labelClass } from './ui.tsx'
import { useDesktop } from '../services/desktop.ts'
import { CalculateIcon, CalendarIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon, ListIcon, PillIcon, PlusIcon, SaveMealIcon, ScaleIcon, SearchIcon, SelectIcon, SwapIcon } from './icons.tsx'
import { Toast, WaitToast, useToast } from './Toast.tsx'
import { useFoodSearch } from './useFoodSearch.ts'
import { useReview } from './useReview.ts'
import { useHealthToday } from '../services/health.ts'
import { getSettings, saveSettings, DEFAULT_SETTINGS, MEALS, type Entry, type Food, type Meal } from '../services/db.ts'
import { saveMeal } from '../services/meals.ts'
import { quickAdd } from '../services/quickAdd.ts'
import { copyEntries, copyYesterday, deleteEntries, deleteEntry, entriesForDate, moveEntries, restoreEntry, updateEntry } from '../services/entries.ts'
import { cacheFood, logFood, lookupBarcode } from '../services/foods.ts'
import { toggleFavorite, usualGrams } from '../services/myFoods.ts'
import { findRecipeFood, parseServingQuery } from '../services/recipes.ts'
import { MAX_LOG_TEXT } from '../services/review.ts'
import { clearStalePending } from '../services/textLog.ts'
import { loggedWords, logUsual } from '../services/usuals.ts'
import { hideSuggestion, logShortcut, showSuggestion, suggestions as habitSuggestions, type Shortcut } from '../services/habits.ts'
import { dayHeading, formatLongDate, shiftDate, todayStr } from '../services/dates.ts'
import { mealForNow, nowTime, timeForMeal, timeOfEntry } from '../services/mealTimes.ts'
import { per100gOf, sumMacros } from '../services/nutrition.ts'
import type { Problem } from '../services/problems.ts'
import { fastingSettings } from '../services/fastingRules.ts'

type Open =
  | { kind: 'edit'; entry: Entry }
  | { kind: 'food'; food: Food; meal?: Meal }
  | { kind: 'pickFor'; meal: Meal }
  | { kind: 'changeRecipe'; food: Food }
  | { kind: 'barcodeTrouble'; code: string }
  | { kind: 'new'; name: string }
  | { kind: 'scanner' }
  | { kind: 'label'; barcode?: string }
  | { kind: 'recipe' }
  | { kind: 'saveMeal'; meal: Meal; items: Entry[] }
  | { kind: 'quick'; name: string }
  | { kind: 'menu' }
  | { kind: 'day' }
  | { kind: 'weight' }
  | { kind: 'pickMeal' }
  | { kind: 'usuals' }
  | { kind: 'manage' }
  | { kind: 'problem'; problem: Problem; text: string; retry: () => void }
  | null

const MEAL_NAMES: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' }

const dayButton = 'flex size-12 items-center justify-center rounded-full text-ink'

interface Props {
  /** The Log screen is open on top of Today. */
  logOpen: boolean
  onBackFromLog: () => void
  onLog: () => void
  /** Log food was opened with a tap, so the cursor may go straight into its box. */
  typeNow: boolean
  /** Something was logged, so show it on Today. */
  onLogged: () => void
  onOpenSearch: () => void
  onOpenSettings: () => void
  onOpenFasting: () => void
  /** Words from Search to have the AI estimate, through the usual check. */
  describe?: string | null
  onDescribed?: () => void
}

export default function TodayScreen({ logOpen, typeNow, onLog, onBackFromLog, onLogged, onOpenSearch, onOpenSettings, onOpenFasting, describe, onDescribed }: Props) {
  const [date, setDate] = useState(todayStr())
  const [sheet, setSheet] = useState<Open>(null)
  const [query, setQuery] = useState('')
  const photoInput = useRef<HTMLInputElement>(null)
  const found = useFoodSearch(query)
  const { toast, say, hide } = useToast()
  const [waitingFor, setWaitingFor] = useState<string | null>(null)
  /** Foods ticked on Today, to change several at once; null when not selecting. */
  const [selected, setSelected] = useState<Set<string> | null>(null)

  /** More ways to log, opened from Log food. */
  const [waysOpen, setWaysOpen] = useState(false)
  useEffect(() => {
    if (!logOpen) setWaysOpen(false)
  }, [logOpen])

  const entries = useLiveQuery(() => entriesForDate(date), [date]) ?? []
  const settings = useLiveQuery(getSettings) ?? DEFAULT_SETTINGS
  const desktop = useDesktop()
  /** While the coach is on, today's targets come from the week's budget. */
  const coachDay = useCoachToday(settings)
  const health = useHealthToday(date === todayStr())
  const burnedCounted = health?.countBurned && health.burned ? Math.round(health.burned) : 0
  const habits = useLiveQuery(() => habitSuggestions(20))
  const usualsList = habits?.foods ?? []
  const totals = sumMacros(entries)
  const picked = selected ? entries.filter((e) => selected.has(e.id!)) : []
  const today = todayStr()
  const fasting = fastingSettings(settings)

  const review = useReview((text, problem, photo) => {
    setSheet({ kind: 'problem', problem, text, retry: () => void (photo ? review.startPhoto(photo) : review.start(text)) })
  })

  useEffect(() => {
    void clearStalePending()
  }, [])

  // "Describe it and let AI estimate" from Search opens the usual "Does this look right?" check.
  useEffect(() => {
    if (!describe) return
    onDescribed?.()
    void review.start(describe)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [describe])

  // Ticked foods belong to the day they were ticked on.
  useEffect(() => setSelected(null), [date])

  const logQuick = (food: Food, servings?: number) => {
    if (servings === undefined) void logFood(food, usualGrams(food), date, mealForNow())
    else void logFood(food, food.defaultServingGrams * servings, date, mealForNow(), {}, false)
    onLogged()
  }

  const logOneTap = async (food: Food) => {
    const undoLog = await logUsual(food, date, mealForNow())
    say(loggedWords(undoLog), undoLog)
    setSheet(null)
    onLogged()
  }

  const logShortcutTap = async (shortcut: Shortcut) => {
    say(`Logged ${shortcut.name}`, await logShortcut(shortcut, date))
    onLogged()
  }

  const hideShortcut = async (shortcut: Shortcut) => {
    await hideSuggestion(shortcut.key)
    say(`Removed ${shortcut.name}`, () => showSuggestion(shortcut.key))
  }

  const removeEntry = async (entry: Entry) => {
    await deleteEntry(entry.id!)
    say(`Removed ${entry.name}`, () => restoreEntry(entry))
  }

  const undo = (run: () => Promise<void>) => {
    hide()
    run().catch(() => say("Couldn't undo that"))
  }

  const submitText = async (text: string) => {
    if (text.length > MAX_LOG_TEXT) {
      say(`That's too long. Keep it under ${MAX_LOG_TEXT} characters.`)
      return
    }
    setQuery('')
    const q = parseServingQuery(text)
    const recipe = q && (await findRecipeFood(q.term))
    if (recipe && q) {
      logQuick(recipe, q.servings)
      say(`Logged ${q.servings} serving${q.servings === 1 ? '' : 's'} of ${recipe.name}`)
      return
    }
    void review.start(text)
  }

  /** A meal photo opens the same check as typed food: nothing is saved until Log all foods. */
  const submitPhoto = (file: File) => void review.startPhoto(file)

  const lookup = async (code: string) => {
    setSheet(null)
    hide()
    setWaitingFor('Looking up the barcode')
    try {
      const food = await lookupBarcode(code)
      if (food) setSheet({ kind: 'food', food })
      else setSheet({ kind: 'label', barcode: code })
    } catch {
      setSheet({ kind: 'barcodeTrouble', code })
    } finally {
      setWaitingFor(null)
    }
  }

  const copy = async () => {
    const n = await copyYesterday(date)
    say(n ? `Copied ${n} entries` : 'Nothing to copy from yesterday')
  }

  const foodSuggestions = (
    <Autocomplete
      search={found}
      onPick={async (picked) => {
        const servings = parseServingQuery(query)?.servings ?? 1
        // A food-database result is saved only now, because it was picked.
        const food = picked.id ? picked : await cacheFood(picked)
        setQuery('')
        if (food.source === 'recipe') {
          logQuick(food, servings)
          say(`Logged ${servings} serving${servings === 1 ? '' : 's'} of ${food.name}`)
        } else setSheet({ kind: 'food', food })
      }}
    />
  )

  /** The calories and macros: one card on the phone, four number boxes across the top on a computer. */
  const summary = (layout: 'card' | 'row') => {
    const coach = date === today && coachDay?.budget ? coachDay : null
    const base = coach ? coach.targets : settings
    return (
      <TodaySummary
        layout={layout}
        totals={totals}
        targets={burnedCounted ? { ...base, calories: base.calories + burnedCounted } : base}
        view={settings.summaryView ?? 'remaining'}
        onView={(summaryView) => void saveSettings({ summaryView })}
        coachLine={coach ? <CoachTargetLine budget={coach.budget!} today={today} target={coach.targets.calories} /> : settings.healthCoach?.targets ? <CoachSetLine coach={settings.healthCoach} className="mt-3" /> : undefined}
      />
    )
  }

  const showEaten = settings.summaryView === 'eaten'
  const canSelect = entries.some((e) => !e.pending)
  const menu: (MenuItem | false)[] = [
    { label: 'Find a food', icon: <SearchIcon />, onPick: onOpenSearch },
    { label: 'My foods, meals and recipes', icon: <ListIcon />, onPick: () => openScreen('foods') },
    { label: 'Copy yesterday', icon: <CopyIcon />, onPick: () => void copy() },
    canSelect && { label: 'Select foods', icon: <SelectIcon />, onPick: () => setSelected(new Set()) },
    canSelect && { label: 'Save as a meal', icon: <SaveMealIcon />, onPick: () => setSheet({ kind: 'pickMeal' }) },
    { label: 'Go to a day', icon: <CalendarIcon />, onPick: () => setSheet({ kind: 'day' }) },
    settings.calories > 0 && { label: 'How much can I have?', icon: <CalculateIcon />, onPick: () => openCoach({ solver: null }) },
    { label: 'Log weight', icon: <ScaleIcon />, onPick: () => setSheet({ kind: 'weight' }) },
    { label: 'Vitamins and pills', icon: <PillIcon />, onPick: openNutrients },
    { label: showEaten ? "Show what's left" : 'Show eaten, not left', icon: <SwapIcon />, onPick: () => void saveSettings({ summaryView: showEaten ? 'remaining' : 'eaten' }) },
  ]

  /** The quieter things about the day, under its food. */
  const more = (
    <div className="space-y-2 empty:hidden">
      {date === today && (desktop || !fasting.mode) && <FastingCard s={fasting} onOpen={onOpenFasting} />}
      {date === today && settings.fatFastMode && <FatShareLine entries={entries} />}
      {fasting.mode && <TimesYouAte entries={entries} s={fasting} today={date === today} />}
      {date === today && !settings.coach?.on && <CoachedRow />}
      <MoreNutrients entries={entries} settings={settings} />
      <NutrientsToday entries={entries} settings={settings} date={date} />
      {health && <HealthToday health={health} />}
    </div>
  )
  /** One-tap foods and saved meals: in More ways to log on the phone, beside the day's food on a computer. */
  const usuals = (
    <div className="space-y-6">
      <UsualsGrid
        usuals={usualsList}
        onLog={(f) => void logOneTap(f)}
        onStar={(f) => void toggleFavorite(f)}
        timedFor={habits?.timed ? habits.slot : undefined}
        shortcuts={habits?.shortcuts ?? []}
        onShortcut={(s) => void logShortcutTap(s)}
        onHide={(s) => void hideShortcut(s)}
        onManage={() => setSheet({ kind: 'manage' })}
      />
      <SavedMealsBar
        date={date}
        onLogged={(m, undoLog) => {
          say(`Logged ${m.name}`, undoLog)
          onLogged()
        }}
        onMessage={say}
      />
    </div>
  )

  return (
    <div>
      <ScreenHeader
        title={dayHeading(date)}
        subtitle={date === today ? <SyncBadge quiet /> : formatLongDate(date)}
        right={
          <div className="flex shrink-0 items-center">
            {date !== today && <LinkButton onClick={() => setDate(today)} className="px-2">Today</LinkButton>}
            {desktop && (
              <>
                <button aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))} className={dayButton}>
                  <ChevronLeftIcon />
                </button>
                <button aria-label="Next day" onClick={() => setDate(shiftDate(date, 1))} className={dayButton}>
                  <ChevronRightIcon />
                </button>
              </>
            )}
            <MenuButton onClick={() => setSheet({ kind: 'menu' })} />
            <AccountButton />
          </div>
        }
      />
      {!desktop && <WeekStrip date={date} onPick={setDate} />}

      <div className="px-page pb-2 empty:hidden desk:max-w-sm">
        <ClientsSwitch />
      </div>
      {desktop && <div className="px-page pt-2">{summary('row')}</div>}
      <div className="px-page desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] desk:items-start desk:gap-6 desk:pt-6">
        <div className="space-y-4">
          {/* Fasting mode: Today leads with the fast. */}
          {!desktop && date === today && fasting.mode && <FastingCard s={fasting} onOpen={onOpenFasting} />}
          {!desktop && summary('card')}
          <div className="space-y-2 empty:hidden">
            <UpdateBanner />
            {date === today && <UsualBrandsCard onMessage={say} />}
            {date === today && <CoachToday settings={settings} />}
            <PlannedMeals date={date} say={say} />
          </div>
          <section>
            <SectionTitle action={selected && <LinkButton onClick={() => setSelected(null)}>Done</LinkButton>}>{date === today ? 'Eaten today' : 'Eaten'}</SectionTitle>
            <EntryList
              entries={entries}
              onEdit={(entry) => setSheet({ kind: 'edit', entry })}
              onDelete={(e) => void removeEntry(e)}
              onSaveMeal={(meal, items) => setSheet({ kind: 'saveMeal', meal, items })}
              onAddFood={(meal) => setSheet({ kind: 'pickFor', meal })}
              selected={selected ?? undefined}
              onToggle={(e) =>
                setSelected((s) => {
                  const next = new Set(s)
                  if (next.has(e.id!)) next.delete(e.id!)
                  else next.add(e.id!)
                  return next
                })
              }
            />
          </section>
          {!desktop && more}
        </div>
        {desktop && (
          <div className="space-y-6">
            {usuals}
            {more}
          </div>
        )}
      </div>

      {!desktop && !logOpen && !selected && (
        <MainAction>
          <BigButton onClick={onLog}>
            <PlusIcon />
            Log food
          </BigButton>
        </MainAction>
      )}

      {logOpen && date === today && !waysOpen && (
        <ChatScreen
          onClose={onBackFromLog}
          focusOnOpen={typeNow}
          onUsuals={() => setSheet({ kind: 'usuals' })}
          onSearch={onOpenSearch}
          onRecipe={() => setSheet({ kind: 'recipe' })}
          onQuickAdd={() => setSheet({ kind: 'quick', name: '' })}
          onWays={() => setWaysOpen(true)}
        />
      )}
      {logOpen && (date !== today || waysOpen) && (
        <LogScreen
          text={query}
          onTextChange={setQuery}
          otherDay={date === today ? undefined : formatLongDate(date)}
          suggestions={foodSuggestions}
          onBack={() => (waysOpen ? setWaysOpen(false) : onBackFromLog())}
          onSubmit={(t) => void submitText(t)}
          onPhoto={() => photoInput.current?.click()}
          onScan={() => setSheet({ kind: 'scanner' })}
          onScanFood={(food) => setSheet({ kind: 'food', food })}
          onLabel={() => setSheet({ kind: 'label' })}
          onRecipe={() => setSheet({ kind: 'recipe' })}
          onSearch={onOpenSearch}
          onQuickAdd={() => {
            setSheet({ kind: 'quick', name: query.trim() })
            setQuery('')
          }}
          usuals={usuals}
        />
      )}

      {review.open && (
        <ReviewScreen
          items={review.items}
          reading={review.reading}
          photoUrl={review.photoUrl}
          cutShort={review.cutShort}
          onItemsChange={review.setItems}
          date={date}
          onBack={() => {
            setQuery(review.text)
            review.close()
          }}
          onLogged={(count, loggedDate) => {
            review.close()
            setDate(loggedDate)
            say(`Logged ${count} food${count === 1 ? '' : 's'}`)
            onLogged()
          }}
        />
      )}

      {/* Room at the end, so the bar never covers the last food. */}
      {selected && <div className="h-32" />}
      {selected && (
        <SelectionBar
          count={picked.length}
          date={date}
          onSelectAll={() => setSelected(new Set(entries.filter((e) => !e.pending).map((e) => e.id!)))}
          onDone={() => setSelected(null)}
          onMove={(meal) => {
            void moveEntries(picked, meal)
            say(`Moved ${picked.length === 1 ? '1 food' : `${picked.length} foods`}`, async () => {
              for (const e of picked) await moveEntries([e], e.meal)
            })
            setSelected(null)
          }}
          onCopy={(to) => {
            void copyEntries(picked, to).then((ids) => say(`Copied ${picked.length === 1 ? '1 food' : `${picked.length} foods`} to ${formatLongDate(to)}`, () => deleteEntries(ids.map((id) => ({ id }) as Entry)).then(() => undefined)))
            setSelected(null)
          }}
          onDelete={() => {
            void deleteEntries(picked).then((restore) => say(`Deleted ${picked.length === 1 ? '1 food' : `${picked.length} foods`}`, restore))
            setSelected(null)
          }}
          onSaveMeal={() => {
            setSheet({ kind: 'saveMeal', meal: picked[0].meal, items: picked })
            setSelected(null)
          }}
        />
      )}
      <Toast toast={toast} onUndo={undo} />
      {!toast && <WaitToast label={waitingFor} />}

      {sheet?.kind === 'problem' && (
        <ProblemSheet
          problem={sheet.problem}
          onByHand={() => setSheet({ kind: 'new', name: sheet.text })}
          onRetry={() => {
            setSheet(null)
            sheet.retry()
          }}
          onSettings={() => {
            setSheet(null)
            onOpenSettings()
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'menu' && <MenuSheet items={menu} onClose={() => setSheet((now) => (now?.kind === 'menu' ? null : now))} />}
      {sheet?.kind === 'weight' && <LogWeightSheet onClose={() => setSheet(null)} say={say} />}
      {sheet?.kind === 'day' && (
        <Sheet title="Go to a day" onClose={() => setSheet(null)}>
          <label className={labelClass}>
            Day
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
          <Button onClick={() => setSheet(null)} className="mt-4">
            Show this day
          </Button>
        </Sheet>
      )}
      {sheet?.kind === 'pickMeal' && (
        <Sheet title="Save which meal?" onClose={() => setSheet(null)}>
          <div className="space-y-2">
            {MEALS.map((meal) => {
              const items = entries.filter((e) => e.meal === meal && !e.pending)
              if (!items.length) return null
              return (
                <Button key={meal} variant="soft" onClick={() => setSheet({ kind: 'saveMeal', meal, items })}>
                  {MEAL_NAMES[meal]}, {items.length} {items.length === 1 ? 'food' : 'foods'}
                </Button>
              )
            })}
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'edit' && (
        <FoodSheet
          title="Edit entry"
          name={sheet.entry.name}
          per100g={per100gOf(sheet.entry, sheet.entry.grams)}
          initialGrams={sheet.entry.grams}
          initialWhen={{ date: sheet.entry.date, time: timeOfEntry(sheet.entry), meal: sheet.entry.meal }}
          confirmLabel="Save"
          estimate={sheet.entry.estimate}
          onConfirm={(g, when, edit) => {
            void updateEntry(sheet.entry, g, when, edit)
            setSheet(null)
            if (when.date !== sheet.entry.date) say(`Moved to ${formatLongDate(when.date)}`)
          }}
          onRemove={() => {
            setSheet(null)
            void removeEntry(sheet.entry)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'barcodeTrouble' && <BarcodeTrouble onRetry={() => void lookup(sheet.code)} onLabel={() => setSheet({ kind: 'label', barcode: sheet.code })} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'changeRecipe' && <RecipeLogSheet food={sheet.food} date={date} onLogged={say} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'pickFor' && (
        <FoodPicker title={`Add to ${MEAL_NAMES[sheet.meal]}`} onPick={(food) => setSheet({ kind: 'food', food, meal: sheet.meal })} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === 'food' && (
        <FoodSheet
          title={sheet.food.name}
          subtitle={sheet.food.brand}
          per100g={sheet.food.per100g}
          initialGrams={usualGrams(sheet.food)}
          servingGrams={sheet.food.defaultServingGrams}
          sizes={sheet.food.servings}
          food={sheet.food}
          initialWhen={sheet.meal ? { date, time: timeForMeal(sheet.meal, date, today), meal: sheet.meal } : { date, time: nowTime(), meal: mealForNow() }}
          suspect={sheet.food.suspect}
          confirmLabel="Log"
          onConfirm={(g, when) => {
            void logFood(sheet.food, g, when.date, when.meal, { time: when.time })
            setSheet(null)
            setDate(when.date)
            onLogged()
          }}
          onChangeFirst={sheet.food.source === 'recipe' && sheet.food.id ? () => setSheet({ kind: 'changeRecipe', food: sheet.food }) : undefined}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'new' && (
        <FoodEditor
          title="New food"
          initial={{ name: sheet.name }}
          source="user"
          saveLabel="Save & log"
          onSave={(food) => {
            logQuick(food)
            setSheet(null)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'quick' && (
        <QuickAdd
          initialName={sheet.name}
          onSubmit={(v) => {
            setSheet(null)
            void quickAdd(v, date, mealForNow()).then((f) => say(`Logged ${f.name}`))
            onLogged()
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'saveMeal' && (
        <NameSheet
          title="Save as meal"
          initial={sheet.meal[0].toUpperCase() + sheet.meal.slice(1)}
          confirmLabel="Save meal"
          onSubmit={(name) => {
            void saveMeal(name, sheet.meal, sheet.items)
            setSheet(null)
            say(`Saved meal "${name}"`)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'scanner' && <BarcodeScanner onDetected={(c) => void lookup(c)} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'label' && (
        <LabelScan
          barcode={sheet.barcode}
          onSaved={(food) => {
            setSheet({ kind: 'food', food })
            say(`Saved ${food.name}`)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'recipe' && (
        <RecipeSheet
          onSaved={(food, logOne) => {
            setSheet(null)
            if (logOne) logQuick(food)
            say(`Saved ${food.name}`)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'manage' && <UsualsManage onClose={() => setSheet(null)} />}
      {sheet?.kind === 'usuals' && (
        <Sheet title="One tap to log" onClose={() => setSheet(null)}>
          {usuals}
        </Sheet>
      )}
      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) submitPhoto(file)
        }}
      />
    </div>
  )
}

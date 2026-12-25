import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import BackupCard from './BackupCard.tsx'
import BackupsCard from './BackupsCard.tsx'
import FamilyCard from './FamilyCard.tsx'
import FastingSettings from './FastingSettings.tsx'
import IdeasCard from './IdeasCard.tsx'
import { CoachCard } from './Coach.tsx'
import HealthCoachCard, { CoachSetLine } from './HealthCoach.tsx'
import HealthCard from './HealthCard.tsx'
import ImportScreen from './ImportScreen.tsx'
import UsualBrandsScreen from './UsualBrandsScreen.tsx'
import UpdateCard from './UpdateCard.tsx'
import { Button, Card, LinkButton, ScreenHeader, inputClass, labelClass } from './ui.tsx'
import { DEFAULT_MEAL_ENDS, DEFAULT_MEAL_STARTS, MAIN_MEALS, mealTimeProblems, type MealStarts } from '../services/mealTimes.ts'
import { getSettings, saveSettings, DEFAULT_SETTINGS, shared, type Settings } from '../services/db.ts'

const TARGETS = [
  { key: 'calories', label: 'Calories (kcal)' },
  { key: 'protein', label: 'Protein (g)' },
  { key: 'carbs', label: 'Carbs (g)' },
  { key: 'fat', label: 'Fat (g)' },
] as const

const EXTRA_TARGETS = [
  { key: 'fiberTarget', label: 'Fiber (g)' },
  { key: 'sugarTarget', label: 'Sugar (g)' },
  { key: 'sodiumTarget', label: 'Sodium (mg)' },
] as const

export default function SettingsScreen() {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS)
  const [importing, setImporting] = useState(false)
  const [brands, setBrands] = useState<'learn' | 'list' | null>(null)
  const [brandsNote, setBrandsNote] = useState('')

  useEffect(() => {
    void getSettings().then(setS)
  }, [])

  const learning = s.learning !== false
  const starts: MealStarts = { ...DEFAULT_MEAL_STARTS, ...s.mealStarts }
  const ends: MealStarts = { ...DEFAULT_MEAL_ENDS, ...s.mealEnds }

  const update = (patch: Partial<Settings>) => {
    setS((prev) => ({ ...prev, ...patch }))
    void saveSettings(patch)
  }

  // My coach may set new macros, or stop, while this screen is open.
  const coachNow = useLiveQuery(async () => JSON.stringify((await shared.device.get('main'))?.healthCoach ?? null), [])
  useEffect(() => {
    if (coachNow !== undefined) void getSettings().then(setS)
  }, [coachNow])

  /** Set by my health coach, so I can see them but not change them here. */
  const coached = !!s.healthCoach?.targets

  return (
    <div>
      <ScreenHeader eyebrow="Fuel Log" title="Settings." subtitle="Your family, daily targets and AI connection." />
      <div className="space-y-3 px-page pt-4 desk:max-w-3xl desk:pt-6">
      <FamilyCard />
      <IdeasCard />
      <Card className="space-y-3 p-card">
        <h2 className="text-title font-extrabold tracking-tight">Daily targets</h2>
        <div className="grid grid-cols-2 gap-3">
          {TARGETS.map(({ key, label }) => (
            <label key={key} className={labelClass}>
              {label}
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={s[key]}
                disabled={coached}
                onChange={(e) => update({ [key]: Number(e.target.value) || 0 })}
                className={`${inputClass} mt-1 disabled:bg-soft`}
              />
            </label>
          ))}
        </div>
        {coached && <CoachSetLine coach={s.healthCoach!} />}
      </Card>
      <HealthCoachCard onChanged={() => void getSettings().then(setS)} />
      {!coached && <CoachCard settings={s} />}
      <Card className="space-y-3 p-card">
        <h2 className="text-title font-extrabold tracking-tight">More nutrients</h2>
        <p className="text-sm text-muted">Optional daily targets, shown on Today under "More nutrients". Leave one empty for no target.</p>
        <div className="grid grid-cols-3 gap-3">
          {EXTRA_TARGETS.map(({ key, label }) => (
            <label key={key} className={labelClass}>
              {label}
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={s[key] ?? ''}
                placeholder="Off"
                onChange={(e) => update({ [key]: Number(e.target.value) > 0 ? Number(e.target.value) : undefined })}
                className={`${inputClass} mt-1`}
              />
            </label>
          ))}
        </div>
      </Card>
      <Card className="space-y-3 p-card">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-title font-extrabold tracking-tight">Meal times</h2>
          {(s.mealStarts || s.mealEnds) && <LinkButton onClick={() => update({ mealStarts: undefined, mealEnds: undefined })}>Use defaults</LinkButton>}
        </div>
        <div className="space-y-3">
          {MAIN_MEALS.map((meal) => {
            const name = meal[0].toUpperCase() + meal.slice(1)
            return (
              <div key={meal} className="grid grid-cols-2 gap-3">
                <label className={labelClass}>
                  {name} starts
                  <input type="time" value={starts[meal]} onChange={(e) => e.target.value && update({ mealStarts: { ...starts, [meal]: e.target.value } })} className={`${inputClass} mt-1`} />
                </label>
                <label className={labelClass}>
                  {name} ends
                  <input type="time" value={ends[meal]} onChange={(e) => e.target.value && update({ mealEnds: { ...ends, [meal]: e.target.value } })} className={`${inputClass} mt-1`} />
                </label>
              </div>
            )
          })}
        </div>
        <p className="text-sm text-muted">New food goes under the meal for its time. Times outside your meals count as snacks. These times are your own.</p>
        {mealTimeProblems(starts, ends).map((problem) => (
          <p key={problem} className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
            {problem}
          </p>
        ))}
      </Card>
      <FastingSettings />
      <Card className="p-card">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-title font-extrabold tracking-tight">Learn my habits</h2>
          <button
            role="switch"
            aria-checked={learning}
            aria-label="Learn my habits"
            onClick={() => update({ learning: !learning })}
            className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 ${learning ? 'justify-end bg-accent' : 'justify-start bg-edge'}`}
          >
            <span className="size-6 rounded-full bg-card shadow-card" />
          </button>
        </div>
        <p className="mt-1 text-sm text-muted">
          {learning
            ? 'Learns your usual amounts and suggests foods by time of day, using only what is saved on this phone.'
            : 'Off. Your saved amounts and pins stay, but nothing new is learned or suggested.'}
        </p>
      </Card>
      <Card className="space-y-3 p-card">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-title font-extrabold tracking-tight">Usual brands</h2>
          <button
            role="switch"
            aria-checked={!s.usualBrandsOff}
            aria-label="Use my usual brands"
            onClick={() => update({ usualBrandsOff: !s.usualBrandsOff })}
            className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 ${!s.usualBrandsOff ? 'justify-end bg-accent' : 'justify-start bg-edge'}`}
          >
            <span className="size-6 rounded-full bg-card shadow-card" />
          </button>
        </div>
        <p className="text-sm text-muted">
          {s.usualBrandsOff
            ? 'Off. General foods like "bread" are looked up as you say them.'
            : `When you just say "bread" or "yogurt", Fuel Log assumes the one you usually have, and always shows it did. ${s.usualBrands?.length ? `${s.usualBrands.length} saved.` : 'None saved yet.'}`}
        </p>
        {brandsNote && <p className="text-sm font-medium text-brand">{brandsNote}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <Button size="md" onClick={() => setBrands('learn')}>
            Learn my usual brands
          </Button>
          <LinkButton onClick={() => setBrands('list')}>Your usual brands</LinkButton>
        </div>
      </Card>
      <Card className="space-y-3 p-card">
        <h2 className="text-title font-extrabold tracking-tight">AI worker</h2>
        <label className={labelClass}>
          Worker URL
          <input
            value={s.workerUrl ?? ''}
            placeholder={import.meta.env.VITE_WORKER_URL || 'http://localhost:8787'}
            onChange={(e) => update({ workerUrl: e.target.value.trim() })}
            className={`${inputClass} mt-1`}
          />
        </label>
        <label className={labelClass}>
          Shared secret (APP_SECRET)
          <input
            type="password"
            value={s.appSecret ?? ''}
            onChange={(e) => update({ appSecret: e.target.value })}
            className={`${inputClass} mt-1`}
          />
        </label>
      </Card>
      <HealthCard />
      <BackupsCard />
      <BackupCard onImport={() => setImporting(true)} />
      <UpdateCard />
      </div>
      {importing && <ImportScreen onClose={() => setImporting(false)} />}
      {brands && (
        <UsualBrandsScreen
          learn={brands === 'learn'}
          onClose={(note) => {
            setBrands(null)
            setBrandsNote(note ?? '')
            void getSettings().then(setS)
          }}
        />
      )}
    </div>
  )
}

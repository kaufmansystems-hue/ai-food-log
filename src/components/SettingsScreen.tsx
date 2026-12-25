import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import BackupCard, { longDate } from './BackupCard.tsx'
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
import Sheet from './Sheet.tsx'
import SyncBadge from './SyncBadge.tsx'
import { Switch } from './FastRing.tsx'
import { Button, Card, LinkButton, Round, ScreenHeader, TopBar, inputClass, labelClass, type Tone } from './ui.tsx'
import { BackupIcon, BagIcon, BoltIcon, BulbIcon, CheckIcon, ChevronRightIcon, ClockIcon, CoachIcon, DoctorIcon, DownloadIcon, FamilyIcon, FlagIcon, HeartIcon, HomeIcon, SparkleIcon, TimeIcon, UpdateIcon } from './icons.tsx'
import { TroubleDot, useBackupTrouble } from '../services/backupHealth.tsx'
import { fastingSettings, planLabel } from '../services/fastingRules.ts'
import { isApp, useBackButton } from '../services/native.ts'
import { appVersion } from '../services/updates.ts'
import { formatTime, DEFAULT_MEAL_ENDS, DEFAULT_MEAL_STARTS, MAIN_MEALS, mealTimeProblems, type MealStarts } from '../services/mealTimes.ts'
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

/** The pages inside Settings. Each opens on top, with a back arrow. */
export type SettingsPage = 'family' | 'coach' | 'ideas' | 'targets' | 'weekly' | 'meals' | 'brands' | 'fasting' | 'health' | 'backups' | 'data' | 'ai' | 'version'

const TITLES: Record<SettingsPage, string> = {
  family: 'Family',
  coach: 'Health coach',
  ideas: 'Ideas',
  targets: 'Daily targets',
  weekly: 'Weekly coach',
  meals: 'Meal times',
  brands: 'Usual brands',
  fasting: 'Fasting',
  health: 'Health Connect',
  backups: 'Backups',
  data: 'Your data',
  ai: 'AI connection',
  version: 'App version',
}

const GOALS = { lose: 'Losing', gain: 'Gaining', maintain: 'Staying the same', reverse: 'Eating more again' } as Record<string, string>
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** One setting: a round picture, its name, how it's set now, and an arrow or a switch. */
function Row({ tone, icon, title, detail, onClick, right }: { tone: Tone; icon: ReactNode; title: string; detail: ReactNode; onClick?: () => void; right?: ReactNode }) {
  const inside = (
    <>
      <Round tone={tone}>{icon}</Round>
      <span className="min-w-0 flex-1">
        <span className="block text-name font-medium">{title}</span>
        <span className="block text-sm text-muted">{detail}</span>
      </span>
      {right ?? <ChevronRightIcon className="size-6 shrink-0 text-muted" />}
    </>
  )
  const look = 'flex min-h-18 w-full items-center gap-3 px-4 py-2.5 text-left'
  return <li>{onClick ? <button onClick={onClick} aria-label={title} className={look}>{inside}</button> : <div className={look}>{inside}</div>}</li>
}

const Group = ({ children }: { children: ReactNode }) => (
  <Card className="py-1.5">
    <ul>{children}</ul>
  </Card>
)

/** One setting's own page. The phone's Back button returns to the list. */
function Page({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  useBackButton(onBack)
  useEffect(() => void document.querySelector('main')?.scrollTo(0, 0), [])
  return (
    <div className="desk:max-w-3xl">
      <TopBar title={title} onBack={onBack} backLabel="Back to Settings" />
      <div className="space-y-4 px-page pt-1">{children}</div>
    </div>
  )
}

/** Everything set once. Each row says how it's set now, and opens its own page. */
export default function SettingsScreen({ onBack, page, onPage }: { onBack: () => void; page: SettingsPage | null; onPage: (page: SettingsPage | null) => void }) {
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

  const device = useLiveQuery(async () => (await shared.device.get('main')) ?? null)
  const trouble = useBackupTrouble()
  const [choosing, setChoosing] = useState(false)
  const fasting = fastingSettings(s)
  const firstOwner = !!device?.token && device.family?.id === 'legacy' && !!device.family.isOwner
  const onLog = s.uiMode === 'chat'

  const pages: Record<SettingsPage, ReactNode> = {
    family: <FamilyCard />,
    coach: <HealthCoachCard onChanged={() => void getSettings().then(setS)} />,
    ideas: <IdeasCard />,
    targets: (
      <>
          <Card className="space-y-3 p-card">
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
      </>
    ),
    weekly: <CoachCard settings={s} />,
    meals: (
          <Card className="space-y-3 p-card">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-muted">When you usually eat</p>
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
    ),
    brands: (
          <Card className="space-y-3 p-card">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium">Use my usual brands</p>
              <Switch on={!s.usualBrandsOff} label="Use my usual brands" onChange={() => update({ usualBrandsOff: !s.usualBrandsOff })} />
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
    ),
    fasting: <FastingSettings />,
    health: <HealthCard />,
    backups: <BackupsCard />,
    data: <BackupCard onImport={() => setImporting(true)} />,
    ai: (
          <Card className="space-y-3 p-card">
            <label className={labelClass}>
              Address
              <input
                value={s.workerUrl ?? ''}
                placeholder={import.meta.env.VITE_WORKER_URL || 'http://localhost:8787'}
                onChange={(e) => update({ workerUrl: e.target.value.trim() })}
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className={labelClass}>
              App password
              <input
                type="password"
                value={s.appSecret ?? ''}
                onChange={(e) => update({ appSecret: e.target.value })}
                className={`${inputClass} mt-1`}
              />
            </label>
          </Card>
    ),
    version: <UpdateCard />,
  }

  return (
    <div>
      {page ? (
        <Page key={page} title={TITLES[page]} onBack={() => onPage(null)}>
          {pages[page]}
        </Page>
      ) : (
        <div className="desk:max-w-3xl">
          <ScreenHeader title="Settings" subtitle={<SyncBadge />} onBack={onBack} />
          <div className="space-y-4 px-page pt-1">
            <Group>
              <Row tone="purple" icon={<FamilyIcon filled />} title="Family" detail={device?.family?.name ?? (device?.token ? 'Not in a family' : 'Not signed in')} onClick={() => onPage('family')} />
              {device?.token && <Row tone="pink" icon={<DoctorIcon />} title="Health coach" detail={device.healthCoach ? `${device.healthCoach.name} is your coach` : device.clients ? `You coach ${device.clients}` : 'None'} onClick={() => onPage('coach')} />}
              {firstOwner && <Row tone="yellow" icon={<BulbIcon filled />} title="Ideas" detail="Sent in by visitors" onClick={() => onPage('ideas')} />}
            </Group>
            <Group>
              <Row tone="blue" icon={<FlagIcon filled />} title="Daily targets" detail={`${s.calories.toLocaleString()} calories, ${s.protein} g protein`} onClick={() => onPage('targets')} />
              {!coached && <Row tone="green" icon={<CoachIcon />} title="Weekly coach" detail={s.coach?.on ? `${GOALS[s.coach.goal] ?? 'On'}, check-in on ${DAYS[s.coach.checkInDay]}` : 'Off'} onClick={() => onPage('weekly')} />}
              <Row tone="yellow" icon={<TimeIcon />} title="Meal times" detail={MAIN_MEALS.map((m, i) => `${i ? m : m[0].toUpperCase() + m.slice(1)} ${formatTime(starts[m])}`).join(', ')} onClick={() => onPage('meals')} />
              <Row tone="teal" icon={<ClockIcon />} title="Fasting" detail={fasting.mode ? fasting.plan === 'none' ? 'On, no weekly plan' : `On, ${planLabel(fasting.plan)}` : 'Off'} onClick={() => onPage('fasting')} />
              <Row tone="purple" icon={<BagIcon filled />} title="Usual brands" detail={s.usualBrandsOff ? 'Off' : s.usualBrands?.length ? `On, ${s.usualBrands.length} saved` : 'On, none saved yet'} onClick={() => onPage('brands')} />
              <Row tone="green" icon={<BoltIcon />} title="Learn my habits" detail={learning ? 'Learns your usual amounts and foods, on this device' : 'Off. What it learned is kept'} right={<Switch on={learning} label="Learn my habits" onChange={() => update({ learning: !learning })} />} />
            </Group>
            <Group>
              <Row tone="blue" icon={<HomeIcon />} title="Open the app on" detail={onLog ? 'Log food' : 'Today'} onClick={() => setChoosing(true)} />
              {isApp() && <Row tone="pink" icon={<HeartIcon filled />} title="Health Connect" detail={device?.health ? 'Connected' : 'Not connected'} onClick={() => onPage('health')} />}
              {device?.token && <Row tone="teal" icon={<BackupIcon />} title="Backups" detail={trouble ? <><TroubleDot className="mr-1.5" />Needs a look</> : 'Every night'} onClick={() => onPage('backups')} />}
              <Row tone="yellow" icon={<DownloadIcon />} title="Your data" detail={s.lastBackupAt ? `Last copy ${longDate(s.lastBackupAt)}` : 'No copy downloaded yet'} onClick={() => onPage('data')} />
              <Row tone="purple" icon={<SparkleIcon />} title="AI connection" detail={s.workerUrl ? 'Your own address' : 'The usual one'} onClick={() => onPage('ai')} />
              <Row tone="blue" icon={<UpdateIcon />} title="App version" detail={appVersion} onClick={() => onPage('version')} />
            </Group>
          </div>
        </div>
      )}
      {choosing && (
        <Sheet title="Open the app on" onClose={() => setChoosing(false)}>
          <ul role="radiogroup" aria-label="Open the app on">
            {(
              [
                ['classic', 'Today', 'Your day so far'],
                ['chat', 'Log food', 'Ready to type or talk'],
              ] as const
            ).map(([mode, name, detail]) => {
              const on = onLog === (mode === 'chat')
              return (
                <li key={mode}>
                  <button
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      update({ uiMode: mode })
                      setChoosing(false)
                    }}
                    className="flex min-h-16 w-full items-center justify-between gap-3 text-left"
                  >
                    <span>
                      <span className="block text-name font-medium">{name}</span>
                      <span className="block text-sm text-muted">{detail}</span>
                    </span>
                    {on && <CheckIcon className="size-6 shrink-0 text-accent" />}
                  </button>
                </li>
              )
            })}
          </ul>
        </Sheet>
      )}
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

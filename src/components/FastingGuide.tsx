/*
 * The Fasting tab's Plans and Guide: ready-made plans with a week grid, and the guide pages
 * (Start here, Prepare, Electrolytes, Break your fast, Fat fasting, Eating). The words live in services/fastingGuide.ts.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Capacitor } from '@capacitor/core'
import Sheet from './Sheet.tsx'
import { Chip, Switch } from './FastRing.tsx'
import { DotSwatch } from './FoodDot.tsx'
import { Button, Card, LinkButton, inputClass } from './ui.tsx'
import { ChevronRightIcon, SearchIcon } from './icons.tsx'
import { db, saveSettings, type Fast, type Feeling, type Food, type Settings } from '../services/db.ts'
import { todayStr } from '../services/dates.ts'
import { searchFoods, searchSaved } from '../services/foods.ts'
import { drinksOn, logNamedMeal, prepTicks, tapDrink, togglePrep, usePlanFromNextWeek } from '../services/fasting.ts'
import {
  CREAM_TBSP_LIMIT,
  ELECTROLYTE_BUTTONS,
  FAT_TARGET,
  FEELINGS,
  GUIDE_PLANS,
  LONGER_FASTS,
  SALT_NOTE,
  brothDrink,
  creamToday,
  fatShare,
  weekStartOf,
  saltNoteFor,
  weekGrid,
  type FastingSettings,
  type PlanTag,
} from '../services/fastingRules.ts'
import {
  BREAK,
  DURING,
  EATING,
  FAT,
  FINE_TO_DRINK,
  GUIDE_FOOTER,
  GUIDE_ROWS,
  GUIDE_SEARCH_HINT,
  GUIDE_TIP,
  PLATE,
  PREPARE,
  START,
  searchGuide,
  type GuidePageId,
} from '../services/fastingGuide.ts'

type Say = (message: string, undo?: () => Promise<void>) => void

/** Where a guide page or plan can send me. */
export type GuideGo =
  | { to: 'now' }
  | { to: 'plans' }
  | { to: 'guide' }
  | { to: 'page'; page: GuidePageId }
  | { to: 'planner'; weekStart: string; hours?: number[] }
  | { to: 'search'; text: string }

// ---------- The top of the Fasting tab ----------

export type Section = 'now' | 'plans' | 'guide'

/** "Fasting", my plan, and the Now · Plans · Guide switch. */
export function FastingTop({ section, plan, onSection }: { section: Section; plan: string; onSection: (s: Section) => void }) {
  const tabs: [Section, string][] = [
    ['now', 'Now'],
    ['plans', 'Plans'],
    ['guide', 'Guide'],
  ]
  return (
    <div className="space-y-3 px-page pt-6 desk:max-w-6xl">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-hero font-extrabold tracking-tight">Fasting</h1>
        <span className="truncate text-sm text-muted">Plan: {plan}</span>
      </div>
      <div role="tablist" aria-label="Fasting sections" className="grid grid-cols-3 gap-1 rounded-xl bg-line p-1 desk:max-w-md">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={section === id}
            onClick={() => onSection(id)}
            className={`rounded-[9px] py-2.5 text-sm ${section === id ? 'bg-card font-bold text-ink shadow-card' : 'font-medium text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------- Now: how do you feel, and electrolytes ----------

/** The feeling buttons on Now. Headache, cramps, dizzy or tired show the salt note. */
export function FeelingsCard({ picked, onPick, onElectrolytes, onSave }: { picked: Feeling[]; onPick: (f: Feeling[]) => void; onElectrolytes: () => void; onSave: () => void }) {
  const shown: Feeling[] = ['great', 'headache', 'cramps', 'tired', 'dizzy', 'focused', 'cold', 'irritable']
  return (
    <Card className="space-y-3 px-4 py-3.5">
      <h2 className="font-extrabold">How do you feel?</h2>
      <div role="group" aria-label="Feelings" className="flex flex-wrap gap-2">
        {shown.map((id) => {
          const f = FEELINGS.find((x) => x.id === id)!
          const on = picked.includes(id)
          return (
            <button
              key={id}
              aria-pressed={on}
              onClick={() => onPick(on ? picked.filter((x) => x !== id) : [...picked, id])}
              className={`rounded-full border px-3.5 py-2 text-sm ${on ? 'border-brand bg-soft font-bold' : 'border-line bg-card'}`}
            >
              {f.label}
            </button>
          )
        })}
      </div>
      {saltNoteFor(picked) && <SaltNote onElectrolytes={onElectrolytes} />}
      <LinkButton onClick={onSave}>{picked.length ? 'Add hunger and save ›' : 'Check in with hunger level ›'}</LinkButton>
    </Card>
  )
}

/** The soft green salt note, with a link to Electrolytes. */
export function SaltNote({ onElectrolytes }: { onElectrolytes: () => void }) {
  return (
    <div role="note" className="flex items-center justify-between gap-3 rounded-xl bg-soft px-3.5 py-3">
      <span className="text-sm leading-snug">{SALT_NOTE}</span>
      <button onClick={onElectrolytes} className="shrink-0 text-sm font-bold whitespace-nowrap text-accent">
        Electrolytes ›
      </button>
    </div>
  )
}

/** Broth, pickle juice, salt and magnesium, one tap each, with today's counts. None of them end a fast. */
export function ElectrolytesCard({ s, say, only, title = 'Electrolytes today' }: { s: FastingSettings; say: Say; only?: string[]; title?: string | null }) {
  const today = todayStr()
  const counts = useLiveQuery(() => drinksOn(today), [today]) ?? {}
  const buttons = ELECTROLYTE_BUTTONS.filter((b) => !only || only.includes(b.label)).map((b) => ({ ...b, drink: b.label === 'Broth' ? brothDrink(s.drinks) : b.drink }))
  return (
    <div className="space-y-2.5">
      {title && (
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-extrabold">{title}</h2>
          <span className="text-xs text-muted">Tap to log</span>
        </div>
      )}
      <div className={`grid gap-2 ${buttons.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`} aria-label="Electrolytes today">
        {buttons.map((b) => (
          <button
            key={b.label}
            aria-label={`Electrolytes: log ${b.label}`}
            onClick={() => void tapDrink(b.drink).then((back) => say(`${b.label} ×${(counts[b.drink] ?? 0) + 1}`, back))}
            className="flex min-w-0 flex-col items-center gap-0.5 rounded-xl border border-line bg-page px-1 py-2.5"
          >
            <span className="text-lg leading-tight font-extrabold text-brand tabular-nums" data-count={b.label}>
              {counts[b.drink] ?? 0}
            </span>
            <span className="max-w-full truncate text-xs text-muted">{b.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function ElectrolytesNowCard({ s, say }: { s: FastingSettings; say: Say }) {
  return (
    <Card className="space-y-2.5 px-4 py-3.5">
      <ElectrolytesCard s={s} say={say} />
      <p className="text-sm text-muted">{FINE_TO_DRINK}</p>
    </Card>
  )
}

// ---------- Plans ----------

const FILTERS: ('All' | PlanTag)[] = ['All', 'Starter', 'Intermittent', 'Extended']

function WeekGrid({ pattern, label }: { pattern: string; label: string }) {
  return (
    <div role="img" aria-label={`${label}: week grid`} className="grid grid-cols-7 gap-1.5">
      {weekGrid(pattern).map((d, i) => (
        <div key={i} className="flex flex-col items-center gap-1">
          <span className="text-[11px] font-bold text-muted">{d.label}</span>
          {d.meals.map((meal, j) => (
            <span key={j} data-meal={meal ? 'e' : 'f'} className={`h-2 w-full rounded-full ${meal ? 'bg-accent' : 'bg-soft'}`} />
          ))}
        </div>
      ))}
    </div>
  )
}

/** Ready-made plans with a week grid each, and the longer fasts. */
export function PlansView({ s, say, go }: { s: FastingSettings; say: Say; go: (g: GuideGo) => void }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All')
  const shown = GUIDE_PLANS.filter((p) => filter === 'All' || p.tag === filter)
  const use = async (id: (typeof GUIDE_PLANS)[number]['id'], name: string) => {
    const weekStart = await usePlanFromNextWeek(id)
    say(`${name}: starts next Sunday`)
    go({ to: 'planner', weekStart })
  }
  return (
    <div className="space-y-3 px-page pt-4 desk:max-w-6xl">
      <div role="group" aria-label="Show plans" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Chip key={f} active={filter === f} onClick={() => setFilter(f)}>
            {f}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-5 rounded-full bg-accent" /> Meal
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-5 rounded-full bg-soft" /> Fasting
        </span>
        <span>Each day: breakfast · lunch · dinner</span>
      </div>
      <ul aria-label="Plans" className="space-y-3 desk:grid desk:grid-cols-2 desk:gap-4 desk:space-y-0">
        {shown.map((p) => {
          const current = s.plan === p.id
          return (
            <li key={p.id}>
              <Card className={`space-y-3 p-4 ${current ? 'border-accent!' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-extrabold">{p.name}</h2>
                    <p className="text-sm text-muted">{p.how}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-soft px-2.5 py-1 text-[11px] font-bold text-brand">{p.tag}</span>
                </div>
                <WeekGrid pattern={p.pattern} label={p.name} />
                {current ? (
                  <p className="text-center text-sm font-bold text-brand">Your plan this week ✓</p>
                ) : (
                  <Button size="md" variant="soft" className="w-full" aria-label={`Use this plan: ${p.name}`} onClick={() => void use(p.id, p.name)}>
                    Use this plan
                  </Button>
                )}
              </Card>
            </li>
          )
        })}
      </ul>
      {(filter === 'All' || filter === 'Extended') && (
        <Card className="space-y-2.5 p-4">
          <h2 className="font-extrabold">Longer fasts</h2>
          <p className="text-sm text-muted">Each opens the same week view, set to the right start and end.</p>
          <div role="group" aria-label="Longer fasts" className="flex flex-wrap gap-2">
            {LONGER_FASTS.map((l) => (
              <Chip key={l.label} onClick={() => go({ to: 'planner', weekStart: weekStartOf(todayStr()), hours: l.hours })}>
                {l.label}
              </Chip>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

// ---------- The Guide list ----------

export function GuideList({ settings, go }: { settings: Settings; go: (g: GuideGo) => void }) {
  const [query, setQuery] = useState('')
  const hits = searchGuide(query)
  const fat = settings.fatFastMode === true
  return (
    <div className="space-y-3 px-page pt-4 desk:max-w-2xl">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (hits[0]) go({ to: 'page', page: hits[0].id })
        }}
        className="relative"
      >
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={GUIDE_SEARCH_HINT} aria-label="Search the guide" className={`${inputClass} pl-10!`} />
      </form>
      {query.trim().length >= 2 && (
        <Card className="px-4 py-1">
          {hits.length ? (
            <ul aria-label="Guide search results" className="divide-y divide-line">
              {hits.map((h) => (
                <li key={h.id}>
                  <button onClick={() => go({ to: 'page', page: h.id })} className="w-full py-3 text-left">
                    <span className="block text-sm font-bold">{h.title}</span>
                    <span className="block truncate text-xs text-muted">{h.snippet}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-3 text-sm text-muted">Nothing in the guide matches that.</p>
          )}
        </Card>
      )}
      <ModeCard fat={fat} />
      <Card className="px-4 py-1">
        <ul aria-label="Guide pages" className="divide-y divide-line">
          {GUIDE_ROWS.map((r) => (
            <li key={r.id}>
              <button onClick={() => go({ to: 'page', page: r.id })} className="flex w-full items-center justify-between gap-3 py-3.5 text-left">
                <span className="min-w-0">
                  <span className="block font-bold">{r.title}</span>
                  <span className="block text-sm text-muted">{r.detail}</span>
                </span>
                <ChevronRightIcon className="size-5 shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="bg-soft! px-4 py-3.5">
        <p className="text-xs font-bold tracking-wider text-brand uppercase">Tip of the day</p>
        <p className="mt-1 text-sm">{GUIDE_TIP}</p>
      </Card>
      <p className="pt-2 pb-2 text-center text-xs text-muted">{GUIDE_FOOTER}</p>
    </div>
  )
}

/** "Mode: Normal days", with a button to switch. */
function ModeCard({ fat }: { fat: boolean }) {
  return (
    <Card className="flex items-center justify-between gap-3 px-4 py-3.5">
      <span className="min-w-0">
        <span className="block font-bold">Mode: {fat ? 'Fat fast' : 'Normal days'}</span>
        <span className="block text-sm text-muted">Food lists and dots follow this</span>
      </span>
      <Button size="sm" variant="outline" aria-label={fat ? 'Switch to Normal days' : 'Switch to Fat fast'} onClick={() => void saveSettings({ fatFastMode: !fat })}>
        {fat ? 'Normal days' : 'Fat fast'}
      </Button>
    </Card>
  )
}

// ---------- Guide pages ----------

function Page({ eyebrow, title, intro, onBack, children }: { eyebrow?: string; title: string; intro: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="space-y-3 px-page pt-5 desk:max-w-2xl">
      <LinkButton onClick={onBack} aria-label="Back to the guide">
        ‹ Guide
      </LinkButton>
      <div>
        {eyebrow && <p className="text-eyebrow font-bold tracking-wider text-muted uppercase">{eyebrow}</p>}
        <h1 className="text-hero font-extrabold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-muted">{intro}</p>
      </div>
      {children}
    </div>
  )
}

export function StartHerePage({ s, say, go }: { s: FastingSettings; say: Say; go: (g: GuideGo) => void }) {
  return (
    <Page title={START.title} intro={START.intro} onBack={() => go({ to: 'guide' })}>
      <Card className="px-4 py-1">
        <ol className="divide-y divide-line">
          {START.steps.map((st, i) => (
            <li key={st.title} className="flex gap-3 py-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-extrabold text-card">{i + 1}</span>
              <span>
                <span className="block font-bold">{st.title}</span>
                <span className="block text-sm text-muted">{st.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="font-extrabold">{START.drinksTitle}</h2>
        <ul className="flex flex-wrap gap-2">
          {START.drinks.map((d) => (
            <li key={d} className="rounded-full bg-page px-3 py-1.5 text-sm">
              {d}
            </li>
          ))}
        </ul>
      </Card>
      <Card className="bg-soft! p-4">
        <h2 className="font-extrabold">{START.hunger.title}</h2>
        <p className="text-sm">{START.hunger.text}</p>
      </Card>
      <Card className="space-y-1 p-4">
        <h2 className="font-extrabold">{START.next.title}</h2>
        <p className="text-sm text-muted">{START.next.text}</p>
        <LinkButton onClick={() => go({ to: 'plans' })}>{START.plansLink}</LinkButton>
      </Card>
      {s.plan === '12:12' ? (
        <p className="text-center text-sm font-bold text-brand">The 12:12 starter is your plan ✓</p>
      ) : (
        <Button
          onClick={() =>
            void usePlanFromNextWeek('12:12').then((weekStart) => {
              say('12:12 starter: starts next Sunday')
              go({ to: 'planner', weekStart })
            })
          }
        >
          {START.starter}
        </Button>
      )}
    </Page>
  )
}

/** Reminders need notifications, which only a newer app file has. */
const canRemind = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications')

export function PreparePage({ go }: { go: (g: GuideGo) => void }) {
  const ticks = useLiveQuery(() => prepTicks(), []) ?? []
  return (
    <Page title={PREPARE.title} intro={PREPARE.intro} onBack={() => go({ to: 'guide' })}>
      <Card className="px-4 py-1">
        <ul aria-label="Prepare checklist" className="divide-y divide-line">
          {PREPARE.items.map((it) => {
            const on = ticks.includes(it.id)
            return (
              <li key={it.id}>
                <button role="checkbox" aria-checked={on} aria-label={it.title} onClick={() => void togglePrep(it.id)} className="flex w-full items-center gap-3 py-3 text-left">
                  <Tick on={on} />
                  <span className="min-w-0">
                    <span className={`block font-bold ${on ? 'text-muted line-through' : ''}`}>{it.title}</span>
                    <span className="block text-sm text-muted">{it.text}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </Card>
      <p className="text-sm text-muted">
        {ticks.length} of {PREPARE.items.length} ready
      </p>
      <Card className="px-4 py-1">
        <button onClick={() => go({ to: 'page', page: 'break' })} className="flex w-full items-center justify-between py-3.5 text-left font-bold">
          {PREPARE.breakLink}
          <ChevronRightIcon className="size-5 text-muted" />
        </button>
      </Card>
      {canRemind() ? <Button variant="soft">{PREPARE.remind}</Button> : <p className="text-center text-xs text-muted">{PREPARE.remindLater}</p>}
    </Page>
  )
}

function Tick({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-md border-2 text-sm font-extrabold ${on ? 'border-accent bg-accent text-card' : 'border-edge bg-card'}`}>
      {on ? '✓' : ''}
    </span>
  )
}

export function ElectrolytesPage({ s, say, go }: { s: FastingSettings; say: Say; go: (g: GuideGo) => void }) {
  return (
    <Page eyebrow={DURING.eyebrow} title={DURING.title} intro={DURING.intro} onBack={() => go({ to: 'guide' })}>
      <Card className="space-y-2.5 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-extrabold">{DURING.sodium.title}</h2>
          <span className="text-xs font-bold text-brand">{DURING.sodium.tag}</span>
        </div>
        <p className="text-sm text-muted">{DURING.sodium.text}</p>
        <ElectrolytesCard s={s} say={say} only={['Broth', 'Pickle juice', 'Salt pinch']} title={null} />
        <p className="text-xs text-muted">{DURING.sodium.note}</p>
      </Card>
      <Card className="space-y-1.5 p-4">
        <h2 className="font-extrabold">{DURING.magnesium.title}</h2>
        <p className="text-sm font-bold">{DURING.magnesium.kind}</p>
        <p className="text-sm text-muted">{DURING.magnesium.notOxide}</p>
        <p className="text-sm text-muted">{DURING.magnesium.soak}</p>
        <Button size="md" variant="soft" className="mt-1 w-full" onClick={() => void tapDrink('Magnesium').then((back) => say('Logged magnesium', back))}>
          {DURING.magnesium.button}
        </Button>
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="font-extrabold">{DURING.potassium.title}</h2>
        <p className="text-sm text-muted">{DURING.potassium.text}</p>
        <div role="group" aria-label="Foods with potassium" className="flex flex-wrap gap-2">
          {DURING.potassium.foods.map((f) => (
            <Chip key={f} onClick={() => go({ to: 'search', text: f })}>
              {f}
            </Chip>
          ))}
        </div>
      </Card>
      <Button variant="outline" onClick={() => go({ to: 'now' })}>
        {DURING.back}
      </Button>
    </Page>
  )
}

// ---------- Break your fast ----------

/** The 5 steps as ticks, what to leave out, and ending the fast with the meal logged as "Break-fast". */
export function BreakSteps({ fast, say, onEnd, onLogged }: { fast?: Fast; say: Say; onEnd?: () => Promise<void>; onLogged?: () => void }) {
  const [ticked, setTicked] = useState<string[]>([])
  const [building, setBuilding] = useState(false)
  const running = fast && fast.end === undefined
  const items = BREAK.steps.filter((st) => ticked.includes(st.id)).flatMap((st) => st.foods.map((f) => ({ ...f, step: st.title })))
  return (
    <>
      <Card className="px-4 py-1">
        <ol aria-label="Break-fast steps" className="divide-y divide-line">
          {BREAK.steps.map((st, i) => {
            const on = ticked.includes(st.id)
            return (
              <li key={st.id}>
                <button
                  role="checkbox"
                  aria-checked={on}
                  aria-label={`Step ${i + 1}: ${st.title}`}
                  onClick={() => setTicked(on ? ticked.filter((x) => x !== st.id) : [...ticked, st.id])}
                  className="flex w-full items-center gap-3 py-3 text-left"
                >
                  <Tick on={on} />
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold tracking-wider text-muted uppercase">Step {i + 1}</span>
                    <span className="block font-bold">{st.title}</span>
                    {st.text && <span className="block text-sm text-muted">{st.text}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="font-extrabold">{BREAK.leaveOutTitle}</h2>
        <ul aria-label="Leave out" className="flex flex-wrap gap-2">
          {BREAK.leaveOut.map((x) => (
            <li key={x} className="rounded-full bg-danger-soft px-3 py-1.5 text-sm font-bold text-danger">
              {x}
            </li>
          ))}
        </ul>
      </Card>
      <p className="text-sm text-muted">{BREAK.logNote}</p>
      <Button
        onClick={async () => {
          if (running && onEnd) await onEnd()
          if (items.length) setBuilding(true)
          else if (!running) say('Tick the steps you ate first')
        }}
      >
        {running ? BREAK.endAndLog : 'Log this meal'}
      </Button>
      {building && (
        <MealBuilder
          title="Log your break-fast"
          group={BREAK.mealName}
          items={items}
          onClose={() => setBuilding(false)}
          onLogged={(n, back) => {
            setBuilding(false)
            setTicked([])
            say(`Logged ${n} food${n === 1 ? '' : 's'} as ${BREAK.mealName}`, back)
            onLogged?.()
          }}
        />
      )}
    </>
  )
}

// ---------- Fat fasting ----------

export function FatFastPage({ settings, go }: { settings: Settings; go: (g: GuideGo) => void }) {
  const fat = settings.fatFastMode === true
  const today = todayStr()
  const entries = useLiveQuery(() => db.entries.where('date').equals(today).toArray(), [today]) ?? []
  const share = fatShare(entries)
  const cream = creamToday(entries)
  const creamWords = `${cream.about && cream.count ? 'about ' : ''}${cream.tbsp} of ${CREAM_TBSP_LIMIT} tbsp`
  return (
    <Page title={FAT.title} intro={FAT.intro} onBack={() => go({ to: 'guide' })}>
      <Card className={`flex items-center justify-between gap-3 px-4 py-3.5 ${fat ? 'bg-brand! text-card' : ''}`}>
        <span className="min-w-0">
          <span className="block font-bold">{fat ? FAT.on : FAT.off}</span>
          <span className={`block text-sm ${fat ? 'text-soft' : 'text-muted'}`}>{fat ? FAT.onDetail : FAT.offDetail}</span>
        </span>
        <Button size="sm" variant={fat ? 'soft' : 'outline'} aria-label={fat ? 'Turn off Fat fast mode' : 'Turn on Fat fast mode'} onClick={() => void saveSettings({ fatFastMode: !fat })}>
          {fat ? 'Turn off' : 'Turn on'}
        </Button>
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="font-extrabold">{FAT.shareTitle}</h2>
        <p aria-label="Calories from fat today" className="text-display font-extrabold tracking-tight tabular-nums">
          {share === null ? '—' : `${share}%`}
        </p>
        <div className="relative h-3 rounded-full bg-page" aria-hidden="true">
          <span className="absolute inset-y-0 rounded-full bg-soft" style={{ left: `${FAT_TARGET.from}%`, width: `${FAT_TARGET.to - FAT_TARGET.from}%` }} />
          {share !== null && <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${share}%` }} />}
        </div>
        <div className="flex justify-between text-xs text-muted">
          <span>0%</span>
          <span>
            Target {FAT_TARGET.from}–{FAT_TARGET.to}%
          </span>
          <span>100%</span>
        </div>
      </Card>
      <Card className="flex items-center justify-between gap-3 p-4">
        <span className="min-w-0">
          <span className="block font-extrabold">{FAT.creamTitle}</span>
          <span className="block text-sm text-muted">{FAT.creamNote}</span>
        </span>
        <span aria-label="Cream today" className={`shrink-0 text-right font-extrabold tabular-nums ${cream.tbsp > CREAM_TBSP_LIMIT ? 'text-danger' : ''}`}>
          {creamWords}
        </span>
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="font-extrabold">{FAT.rulesTitle}</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {FAT.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Card>
      <p className="text-xs text-muted">{FAT.footnote}</p>
    </Page>
  )
}

// ---------- Eating ----------

export function EatingPage({ settings, say, go }: { settings: Settings; say: Say; go: (g: GuideGo) => void }) {
  const fat = settings.fatFastMode === true
  const dots = settings.foodDots === true
  const list = fat ? EATING.fat : EATING.normal
  const [plate, setPlate] = useState(false)
  return (
    <Page title={EATING.title} intro="What to eat on eating days, and how to fill a plate." onBack={() => go({ to: 'guide' })}>
      <div role="tablist" aria-label="Eating mode" className="grid grid-cols-2 gap-1 rounded-xl bg-line p-1">
        {[
          [false, 'Normal days'],
          [true, 'Fat fast'],
        ].map(([v, label]) => (
          <button
            key={String(v)}
            role="tab"
            aria-selected={fat === v}
            onClick={() => void saveSettings({ fatFastMode: v as boolean })}
            className={`rounded-[9px] py-2.5 text-sm ${fat === v ? 'bg-card font-bold shadow-card' : 'font-medium text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <Card className="space-y-3 p-4">
        <h2 className="font-extrabold">{EATING.plateTitle}</h2>
        <div className="flex items-center gap-4">
          <svg viewBox="0 0 100 100" className="size-24 shrink-0" role="img" aria-label="A plate: half vegetables, half protein and fat">
            <circle cx="50" cy="50" r="48" fill="var(--color-page)" stroke="var(--color-line)" strokeWidth="2" />
            <path d="M50 8 A42 42 0 0 0 50 92 Z" fill="var(--color-accent)" opacity="0.8" />
            <path d="M50 8 A42 42 0 0 1 50 92 Z" fill="var(--color-chart-carbs)" opacity="0.55" />
          </svg>
          <ul className="space-y-1.5 text-sm">
            <li className="flex items-center gap-2">
              <span className="size-3 shrink-0 rounded-full bg-brand" /> {EATING.plateVeg}
            </li>
            <li className="flex items-center gap-2">
              <span className="size-3 shrink-0 rounded-full bg-chart-carbs opacity-70" /> {EATING.plateProtein}
            </li>
          </ul>
        </div>
        <Button size="md" className="w-full" onClick={() => setPlate(true)}>
          {EATING.plateButton}
        </Button>
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="font-extrabold">{list.title}</h2>
        <ul aria-label={list.title} className="space-y-3">
          {list.groups.map((g) => (
            <li key={g.name} data-group={g.kind}>
              <p className="flex items-center gap-2 font-bold">
                <DotSwatch kind={g.kind} /> {g.name}
              </p>
              <p className="text-sm text-muted">{g.foods}</p>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">{list.footnote}</p>
      </Card>
      <Card className="flex items-center justify-between gap-3 px-4 py-3.5">
        <span className="min-w-0">
          <span className="block font-bold">{EATING.dotsTitle}</span>
          <span className="block text-sm text-muted">{EATING.dotsDetail}</span>
        </span>
        <Switch on={dots} label={EATING.dotsTitle} onChange={(on) => void saveSettings({ foodDots: on })} />
      </Card>
      {plate && <PlateSheet say={say} onClose={() => setPlate(false)} />}
    </Page>
  )
}

/** "Plate": pick a vegetable and a protein, then log them as one meal. */
function PlateSheet({ say, onClose }: { say: Say; onClose: () => void }) {
  const [veg, setVeg] = useState<string | null>(null)
  const [protein, setProtein] = useState<string | null>(null)
  const [next, setNext] = useState(false)
  if (next && veg && protein)
    return (
      <MealBuilder
        title="Log this plate"
        group={PLATE.mealName}
        items={[
          { search: veg, grams: PLATE.vegGrams, step: 'Vegetable' },
          { search: protein, grams: PLATE.proteinGrams, step: 'Protein' },
        ]}
        onClose={onClose}
        onLogged={(n, back) => {
          say(`Logged your plate (${n} food${n === 1 ? '' : 's'})`, back)
          onClose()
        }}
      />
    )
  return (
    <Sheet title="Build your plate" onClose={onClose}>
      <p className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">Half: a vegetable</p>
      <div role="group" aria-label="Vegetable" className="flex flex-wrap gap-2">
        {PLATE.vegetables.map((v) => (
          <Chip key={v} active={veg === v} onClick={() => setVeg(v)}>
            {v}
          </Chip>
        ))}
      </div>
      <p className="mt-4 mb-2 text-xs font-bold tracking-wider text-muted uppercase">Half: a protein</p>
      <div role="group" aria-label="Protein" className="flex flex-wrap gap-2">
        {PLATE.proteins.map((v) => (
          <Chip key={v} active={protein === v} onClick={() => setProtein(v)}>
            {v}
          </Chip>
        ))}
      </div>
      <Button className="mt-4" disabled={!veg || !protein} onClick={() => setNext(true)}>
        Next: check the amounts
      </Button>
    </Sheet>
  )
}

// ---------- Logging a named meal from real foods ----------

interface BuildItem {
  search: string
  grams: number
  step: string
}

/**
 * Each item becomes a real food from search, with an amount I can change, then they are logged together under one name.
 * Nothing is logged until I tap Log.
 */
export function MealBuilder({ title, group, items, onClose, onLogged }: { title: string; group: string; items: BuildItem[]; onClose: () => void; onLogged: (count: number, undo: () => Promise<void>) => void }) {
  const [rows, setRows] = useState(() => items.map((it, i) => ({ key: i, ...it, term: it.search, food: null as Food | null, amount: String(it.grams), skip: false })))
  const [saving, setSaving] = useState(false)
  const change = (key: number, patch: Partial<(typeof rows)[number]>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const ready = rows.filter((r) => !r.skip && r.food && Number(r.amount) > 0)
  const log = async () => {
    setSaving(true)
    try {
      const back = await logNamedMeal(
        ready.map((r) => ({ food: r.food!, grams: Number(r.amount) })),
        group,
      )
      onLogged(ready.length, back)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Sheet title={title} onClose={onClose}>
      <p className="-mt-3 mb-3 text-sm text-muted">Pick the food you had and check each amount. They go in your diary as one meal: "{group}".</p>
      <ul aria-label="Foods to log" className="space-y-3">
        {rows.map((r) => (
          <BuildRow key={r.key} row={r} onChange={(patch) => change(r.key, patch)} />
        ))}
      </ul>
      <Button className="mt-4" disabled={!ready.length || saving} onClick={() => void log()}>
        Log {ready.length} food{ready.length === 1 ? '' : 's'} as {group}
      </Button>
    </Sheet>
  )
}

function BuildRow({ row, onChange }: { row: BuildItem & { term: string; food: Food | null; amount: string; skip: boolean }; onChange: (p: Partial<{ term: string; food: Food | null; amount: string; skip: boolean }>) => void }) {
  const [found, setFound] = useState<Food[] | null>(null)
  const [typing, setTyping] = useState(row.term)
  useEffect(() => {
    let gone = false
    setFound(null)
    void (async () => {
      const mine = await searchSaved(row.term, 4).catch(() => [] as Food[])
      if (gone) return
      if (mine.length) setFound(mine)
      const all = await searchFoods(row.term).catch(() => mine)
      if (gone) return
      const list = (all.length ? all : mine).slice(0, 4)
      setFound(list)
    })()
    return () => void (gone = true)
  }, [row.term])
  useEffect(() => {
    if (found?.length && (!row.food || !found.some((f) => f.name === row.food!.name))) onChange({ food: found[0] })
    // Only when new results arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found])
  return (
    <li className={`rounded-control border border-line p-3 ${row.skip ? 'opacity-50' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold tracking-wider text-muted uppercase">{row.step}</span>
        <LinkButton onClick={() => onChange({ skip: !row.skip })}>{row.skip ? 'Add back' : 'Leave out'}</LinkButton>
      </div>
      {!row.skip && (
        <>
          <form
            className="mt-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (typing.trim().length >= 2) onChange({ term: typing.trim(), food: null })
            }}
          >
            <input value={typing} onChange={(e) => setTyping(e.target.value)} onBlur={() => typing.trim().length >= 2 && typing.trim() !== row.term && onChange({ term: typing.trim(), food: null })} aria-label={`Search for ${row.search}`} className={inputClass} />
          </form>
          {found === null ? (
            <p className="mt-2 text-sm text-muted">Looking for {row.term}…</p>
          ) : found.length ? (
            <div role="radiogroup" aria-label={`Food for ${row.search}`} className="mt-2 space-y-1">
              {found.map((f, i) => {
                const on = row.food === f || (!!row.food && row.food.name === f.name && row.food.id === f.id)
                return (
                  <button key={f.id ?? `${f.name}-${i}`} role="radio" aria-checked={on} onClick={() => onChange({ food: f })} className={`flex w-full items-center justify-between gap-2 rounded-control px-3 py-2 text-left text-sm ${on ? 'bg-soft font-bold' : 'bg-page'}`}>
                    <span className="min-w-0 truncate">
                      {f.name}
                      {f.brand && <span className="font-normal text-muted"> · {f.brand}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-muted">{f.per100g.calories} kcal/100g</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">Nothing found for "{row.term}". Try other words, or leave it out.</p>
          )}
          <label className="mt-2 flex items-center gap-2 text-sm">
            <span className="text-muted">Amount</span>
            <input type="number" inputMode="decimal" min="1" value={row.amount} onChange={(e) => onChange({ amount: e.target.value })} aria-label={`Grams of ${row.search}`} className={`${inputClass} w-24!`} />
            <span className="text-muted">g</span>
          </label>
        </>
      )}
    </li>
  )
}


import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Sheet from './Sheet.tsx'
import { Switch } from './FastRing.tsx'
import { Button, Card, inputClass, labelClass } from './ui.tsx'
import { ChevronRightIcon } from './icons.tsx'
import { DEFAULT_SETTINGS, getSettings, saveSettings, type PlanKind } from '../services/db.ts'
import { setPlan } from '../services/fasting.ts'
import { PLANS, fastingSettings, planLabel, windowLabel } from '../services/fastingRules.ts'

type Open = 'plan' | 'window' | 'checkins' | 'salt' | 'goal' | null

function Row({ title, detail, children }: { title: string; detail?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="font-bold">{title}</p>
        {detail && <p className="text-sm text-muted">{detail}</p>}
      </div>
      {children}
    </div>
  )
}

function Pick({ value, label, onClick }: { value: string; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={`${label}: ${value}`} className="flex shrink-0 items-center gap-1 text-sm font-bold text-accent">
      {value}
      <ChevronRightIcon className="size-4" />
    </button>
  )
}

function Choices<T extends string | number>({ title, value, options, onPick, onClose }: { title: string; value: T; options: { id: T; label: string }[]; onPick: (v: T) => void; onClose: () => void }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <ul className="divide-y divide-line" role="radiogroup" aria-label={title}>
        {options.map((o) => (
          <li key={String(o.id)}>
            <button
              role="radio"
              aria-checked={o.id === value}
              onClick={() => {
                onPick(o.id)
                onClose()
              }}
              className="flex w-full items-center justify-between py-3 text-left font-bold"
            >
              {o.label}
              {o.id === value && <span className="text-brand">✓</span>}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

const hours = (n: number) => (n ? `Every ${n} h` : 'Off')

/** Fasting in Settings: Fasting mode, the plan, the eating window, drinks and tips. All my own, and synced. */
export default function FastingSettings() {
  const settings = useLiveQuery(getSettings) ?? DEFAULT_SETTINGS
  const s = fastingSettings(settings)
  const [open, setOpen] = useState<Open>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [from, setFrom] = useState(s.from)
  const [to, setTo] = useState(s.to)

  return (
    <Card className="px-card pt-card pb-2">
      <h2 className="text-title font-extrabold tracking-tight">Fasting</h2>
      <div className="divide-y divide-line">
        <Row title="Fasting mode" detail="Today leads with your fast and how often you eat. Calories move below.">
          <Switch on={s.mode} label="Fasting mode" onChange={(on) => void saveSettings({ fastingMode: on })} />
        </Row>
        <Row title="Weekly plan">
          <Pick value={planLabel(s.plan)} label="Weekly plan" onClick={() => setOpen('plan')} />
        </Row>
        <Row title="Usual eating window">
          <Pick
            value={windowLabel(s.from, s.to)}
            label="Usual eating window"
            onClick={() => {
              setFrom(s.from)
              setTo(s.to)
              setOpen('window')
            }}
          />
        </Row>
        <Row title="Start and end automatically" detail="Your last food starts a fast. Your next food ends it.">
          <Switch on={s.auto} label="Start and end automatically" onChange={(on) => void saveSettings({ fastAuto: on })} />
        </Row>
        <div className="py-3">
          <p className="font-bold">Fasting drinks</p>
          <p className="text-sm text-muted">Logging these won't end a fast.</p>
          <ul className="mt-2 flex flex-wrap gap-2" aria-label="Fasting drinks">
            {s.drinks.map((d) => (
              <li key={d} className="flex items-center gap-1 rounded-full bg-soft py-1 pr-1 pl-3 text-sm font-bold text-brand">
                {d}
                <button aria-label={`Remove ${d}`} onClick={() => void saveSettings({ fastDrinks: s.drinks.filter((x) => x !== d) })} className="flex size-6 items-center justify-center rounded-full text-base leading-none">
                  ×
                </button>
              </li>
            ))}
            {adding === null && (
              <li>
                <button onClick={() => setAdding('')} className="rounded-full border border-line px-3 py-1 text-sm font-bold text-brand">
                  + Add
                </button>
              </li>
            )}
          </ul>
          {adding !== null && (
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                const name = adding.trim()
                if (name && !s.drinks.some((d) => d.toLowerCase() === name.toLowerCase())) void saveSettings({ fastDrinks: [...s.drinks, name] })
                setAdding(null)
              }}
            >
              <input autoFocus value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Electrolytes" aria-label="New fasting drink" className={inputClass} />
              <Button type="submit" size="md" className="h-auto!">
                Add
              </Button>
            </form>
          )}
        </div>
        <Row title="A little cream in coffee" detail="Up to 1 tbsp doesn't end a fast.">
          <Switch on={s.cream} label="A little cream in coffee" onChange={(on) => void saveSettings({ creamInCoffee: on })} />
        </Row>
        <Row title="Hunger check-ins" detail="A gentle nudge during a fast, while the app is open.">
          <Pick value={hours(s.checkInHours)} label="Hunger check-ins" onClick={() => setOpen('checkins')} />
        </Row>
        <Row title="Salt and water tips">
          <Pick value={s.saltHours ? `After ${s.saltHours} h` : 'Off'} label="Salt and water tips" onClick={() => setOpen('salt')} />
        </Row>
        <Row title="Times to eat a day">
          <Pick value={s.eatTimesGoal ? `${s.eatTimesGoal} or fewer` : 'No goal'} label="Times to eat a day" onClick={() => setOpen('goal')} />
        </Row>
        <Row title="Reminders" detail="Fast starting, fast done. Coming with the next app update.">
          <span className="shrink-0 rounded-full bg-page px-2.5 py-1 text-xs font-bold text-muted">Soon</span>
        </Row>
      </div>

      {open === 'plan' && <Choices<PlanKind> title="Weekly plan" value={s.plan} options={[...PLANS, { id: 'none', label: 'No plan' }]} onPick={(p) => void setPlan(p)} onClose={() => setOpen(null)} />}
      {open === 'checkins' && <Choices<number> title="Hunger check-ins" value={s.checkInHours} options={[0, 2, 3, 4, 6].map((n) => ({ id: n, label: hours(n) }))} onPick={(n) => void saveSettings({ checkInHours: n })} onClose={() => setOpen(null)} />}
      {open === 'salt' && <Choices<number> title="Salt and water tips" value={s.saltHours} options={[0, 12, 16, 20, 24].map((n) => ({ id: n, label: n ? `After ${n} h` : 'Off' }))} onPick={(n) => void saveSettings({ saltTipHours: n })} onClose={() => setOpen(null)} />}
      {open === 'goal' && <Choices<number> title="Times to eat a day" value={s.eatTimesGoal} options={[0, 1, 2, 3, 4, 5].map((n) => ({ id: n, label: n ? `${n} or fewer` : 'No goal' }))} onPick={(n) => void saveSettings({ eatTimesGoal: n })} onClose={() => setOpen(null)} />}
      {open === 'window' && (
        <Sheet title="Usual eating window" onClose={() => setOpen(null)}>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              From
              <input type="time" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <label className={labelClass}>
              To
              <input type="time" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
          </div>
          <p className="mt-2 text-sm text-muted">Used by 16:8 style fasts, and to start a fast once eating is over for the day.</p>
          <Button
            className="mt-3"
            disabled={from === to}
            onClick={() => {
              void saveSettings({ eatFrom: from, eatTo: to })
              setOpen(null)
            }}
          >
            Save
          </Button>
        </Sheet>
      )}
    </Card>
  )
}

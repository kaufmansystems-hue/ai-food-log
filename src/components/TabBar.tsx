import type { Screen } from '../services/screens.ts'
import { ChartIcon, ClockIcon, HomeIcon, ListIcon, PlusIcon } from './icons.tsx'

export type Tab = Screen

/** The screens with a tab. Log food is the + in the middle, and opens on top of whichever tab is showing. Everything else opens on top of them, with a back arrow. */
export const MAIN_TABS = [
  { id: 'today', label: 'Today', Icon: HomeIcon },
  { id: 'fasting', label: 'Fasting', Icon: ClockIcon },
  { id: 'progress', label: 'Progress', Icon: ChartIcon },
  { id: 'foods', label: 'My foods', Icon: ListIcon },
] as const

export const isMainTab = (tab: Tab): boolean => MAIN_TABS.some((t) => t.id === tab)

/** The phone's bottom tabs: Today, Fasting, Log, Progress and My foods. On a small square screen only the pictures show. */
export default function TabBar({ active, onChange, onLog }: { active: Tab; onChange: (tab: Tab) => void; onLog: () => void }) {
  const tab = ({ id, label, Icon }: (typeof MAIN_TABS)[number]) => {
    const on = active === id
    return (
      <button key={id} onClick={() => onChange(id)} aria-label={label} aria-current={on ? 'page' : undefined} className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs ${on ? 'font-strong text-ink' : 'font-medium text-muted'}`}>
        <span className={`flex h-8 w-14 items-center justify-center rounded-full ${on ? 'bg-accent-soft text-blue-ink' : ''}`}>
          <Icon filled={on} />
        </span>
        <span className="whitespace-nowrap short:hidden">{label}</span>
      </button>
    )
  }
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 bg-(--g-soft)" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="mx-auto flex h-nav md:max-w-app">
        {MAIN_TABS.slice(0, 2).map(tab)}
        <button onClick={onLog} aria-label="Log food" aria-current={active === 'log' ? 'page' : undefined} className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs ${active === 'log' ? 'font-strong text-ink' : 'font-medium text-muted'}`}>
          <span className="flex size-11 items-center justify-center rounded-full bg-brand text-on-brand">
            <PlusIcon />
          </span>
          <span className="short:hidden">Log</span>
        </button>
        {MAIN_TABS.slice(2).map(tab)}
      </div>
    </nav>
  )
}

import type { Screen } from '../services/screens.ts'
import { ChartIcon, ClockIcon, HomeIcon } from './icons.tsx'

export type Tab = Screen

/** The three screens with a tab. Everything else opens on top of them, with a back arrow. */
export const MAIN_TABS = [
  { id: 'today', label: 'Today', Icon: HomeIcon },
  { id: 'fasting', label: 'Fasting', Icon: ClockIcon },
  { id: 'progress', label: 'Progress', Icon: ChartIcon },
] as const

export const isMainTab = (tab: Tab): boolean => MAIN_TABS.some((t) => t.id === tab)

/** The phone's bottom tabs. On a small square screen only the pictures show. */
export default function TabBar({ active, onChange }: { active: Tab; onChange: (tab: Tab) => void }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 bg-(--g-soft)" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="mx-auto flex h-nav md:max-w-app">
        {MAIN_TABS.map(({ id, label, Icon }) => {
          const on = active === id
          return (
            <button key={id} onClick={() => onChange(id)} aria-label={label} aria-current={on ? 'page' : undefined} className={`flex flex-1 flex-col items-center justify-center gap-1 text-xs ${on ? 'font-strong text-ink' : 'font-medium text-muted'}`}>
              <span className={`flex h-8 w-16 items-center justify-center rounded-full ${on ? 'bg-accent-soft text-blue-ink' : ''}`}>
                <Icon filled={on} />
              </span>
              <span className="short:hidden">{label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}

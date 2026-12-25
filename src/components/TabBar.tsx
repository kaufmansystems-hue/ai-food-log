import type { ReactNode } from 'react'
import { ChartIcon, ClockIcon, HomeIcon, ListIcon, PlusIcon } from './icons.tsx'

export type Tab = 'today' | 'progress' | 'search' | 'log' | 'foods' | 'settings' | 'fasting' | 'coach'

interface Props {
  active: Tab
  onChange: (tab: Tab) => void
  onLog: () => void
}

/** The phone's bottom bar: Today, Fasting, Log, Progress and My Foods. Settings is the gear on Today. */
export default function TabBar({ active, onChange, onLog }: Props) {
  const item = (id: Tab, label: string, icon: ReactNode) => (
    <button
      onClick={() => onChange(id)}
      aria-current={active === id ? 'page' : undefined}
      className={`flex flex-1 flex-col items-center justify-center gap-1 text-xs ${active === id ? 'font-bold text-accent' : 'text-muted'}`}
    >
      {icon}
      {label}
    </button>
  )

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="mx-auto flex h-nav md:max-w-app">
        {item('today', 'Today', <HomeIcon />)}
        {item('fasting', 'Fasting', <ClockIcon />)}
        <button
          onClick={onLog}
          aria-label="Log food"
          aria-current={active === 'log' ? 'page' : undefined}
          className={`flex flex-1 flex-col items-center justify-center gap-1 text-xs ${active === 'log' ? 'font-bold text-ink' : 'text-muted'}`}
        >
          <span className="flex size-9 items-center justify-center rounded-full bg-brand text-card">
            <PlusIcon className="size-5" />
          </span>
          Log
        </button>
        {item('progress', 'Progress', <ChartIcon />)}
        {item('foods', 'My Foods', <ListIcon />)}
      </div>
    </nav>
  )
}

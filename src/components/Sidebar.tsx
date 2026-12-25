import type { ReactNode } from 'react'
import { AppLogo } from './MacroRing.tsx'
import { ChartIcon, ClockIcon, GearIcon, HomeIcon, ListIcon, PlusIcon, SearchIcon } from './icons.tsx'
import type { Tab } from './TabBar.tsx'
import { TroubleDot, useBackupTrouble } from '../services/backupHealth.tsx'

interface Props {
  active: Tab
  onChange: (tab: Tab) => void
  onLog: () => void
}

/** The left panel on a computer, in place of the phone's bottom tabs. */
export default function Sidebar({ active, onChange, onLog }: Props) {
  const backupTrouble = useBackupTrouble()
  const item = (id: Tab, label: string, icon: ReactNode) => (
    <button onClick={() => onChange(id)} aria-current={active === id ? 'page' : undefined} className={`flex h-12 w-full items-center gap-3 rounded-full px-4 text-left text-base ${active === id ? 'bg-accent-soft font-medium text-blue-ink' : 'text-ink hover:bg-(--g-card)'}`}>
      {icon}
      {label}
    </button>
  )

  return (
    <aside className="w-rail shrink-0 overflow-y-auto bg-(--g-soft)">
      <nav aria-label="Main screens" className="p-4">
        <p className="flex h-12 items-center gap-3 px-2 text-xl font-medium text-ink">
          <AppLogo className="size-9" />
          Fuel Log
        </p>
        <button onClick={onLog} aria-current={active === 'log' ? 'page' : undefined} className="my-4 flex h-14 w-full items-center justify-center gap-2 rounded-full bg-brand text-base font-medium text-on-brand">
          <PlusIcon />
          Log food
        </button>
        <div className="space-y-1">
          {item('today', 'Today', <HomeIcon filled={active === 'today'} />)}
          {item('fasting', 'Fasting', <ClockIcon filled={active === 'fasting'} />)}
          {item('progress', 'Progress', <ChartIcon filled={active === 'progress'} />)}
          {item('foods', 'My foods', <ListIcon filled={active === 'foods'} />)}
          {item('search', 'Find a food', <SearchIcon />)}
          {item('settings', 'Settings', <GearIcon filled={active === 'settings'} />)}
          {backupTrouble && active !== 'settings' && (
            <p className="flex items-center gap-2 px-4 pt-2 text-sm text-danger">
              <TroubleDot /> Backups need a look
            </p>
          )}
        </div>
      </nav>
    </aside>
  )
}

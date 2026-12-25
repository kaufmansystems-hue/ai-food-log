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

/** The left panel on a computer, in place of the phone's bottom bar. */
export default function Sidebar({ active, onChange, onLog }: Props) {
  const backupTrouble = useBackupTrouble()
  const item = (id: Tab, label: string, icon: ReactNode, onClick = () => onChange(id)) => (
    <button
      onClick={onClick}
      aria-current={active === id ? 'page' : undefined}
      className={`flex h-10 w-full items-center gap-3 rounded-control px-3 text-left text-sm ${active === id ? 'bg-accent-soft font-bold text-accent' : 'text-ink hover:bg-soft'}`}
    >
      <span className="[&>svg]:size-[18px]">{icon}</span>
      {label}
    </button>
  )

  return (
    <aside className="w-60 shrink-0 overflow-y-auto border-r border-line bg-card">
      <nav aria-label="Main screens" className="p-3">
        <p className="flex h-12 items-center gap-2.5 px-2 text-base font-bold tracking-tight text-ink">
          <AppLogo className="size-8" />
          Fuel Log
        </p>
        <p className="mt-4 mb-1.5 px-3 text-eyebrow font-bold uppercase tracking-wider text-muted">Main screens</p>
        <div className="space-y-1">
          {item('today', 'Today', <HomeIcon />)}
          {item('progress', 'Progress', <ChartIcon />)}
          {item('search', 'Search', <SearchIcon />)}
          {item('log', 'Log', <PlusIcon />, onLog)}
          {item('foods', 'My Foods', <ListIcon />)}
          {item('fasting', 'Fasting', <ClockIcon />)}
          {item('settings', 'Settings', <GearIcon />)}
          {backupTrouble && active !== 'settings' && <p className="flex items-center gap-2 px-3 text-xs text-danger"><TroubleDot /> Backups need a look</p>}
        </div>
      </nav>
    </aside>
  )
}

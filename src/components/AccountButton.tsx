import { useLiveQuery } from 'dexie-react-hooks'
import { myName } from '../services/chat.ts'
import { TroubleDot, useBackupTrouble } from '../services/backupHealth.tsx'
import { GearIcon } from './icons.tsx'
import { openScreen } from '../services/screens.ts'

/** The round button in the top right corner, with my first letter. It opens Settings. A red dot means backups need a look. */
export default function AccountButton() {
  const name = useLiveQuery(() => myName(), [], null)
  const trouble = useBackupTrouble()
  return (
    <button onClick={() => openScreen('settings')} aria-label="Settings" className="ml-1 flex size-11 shrink-0 items-center justify-center rounded-full bg-purple text-name font-medium text-purple-ink desk:hidden">
      {name ? name.trim()[0].toUpperCase() : <GearIcon />}
      {trouble && <TroubleDot className="absolute top-0 right-0 size-3!" />}
    </button>
  )
}

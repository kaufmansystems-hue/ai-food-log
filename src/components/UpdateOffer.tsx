import { useState } from 'react'
import Sheet from './Sheet.tsx'
import { Button } from './ui.tsx'
import { installFullUpdate, type FullUpdate } from '../services/updates.ts'

/** "Update available": what's new, then download and open the installer. */
export default function UpdateOffer({ update, onClose }: { update: FullUpdate; onClose: () => void }) {
  const [percent, setPercent] = useState<number | null>(null)
  const [note, setNote] = useState('')

  const install = async () => {
    setNote('')
    setPercent(0)
    try {
      const needsPermission = await installFullUpdate(update, setPercent)
      setNote(needsPermission ? 'Turn on "Allow from this source", come back here, and tap Update again. Android only asks once.' : 'Tap Install on the next screen. Your food log stays as it is.')
    } catch {
      setNote("The download didn't finish. Your app is still working as before, so try again when you have a good connection.")
    }
    setPercent(null)
  }

  const busy = percent !== null
  return (
    <Sheet title="Update available" onClose={onClose}>
      <p className="font-bold">{update.name}</p>
      {update.notes && <p className="mt-2 whitespace-pre-line text-sm text-ink">{update.notes}</p>}
      <p className="mt-2 text-sm text-muted">Your food log is kept when you update.</p>
      {note && <p className="mt-3 rounded-control bg-soft px-3 py-2 text-sm text-brand">{note}</p>}
      <Button disabled={busy} onClick={() => void install()} className="mt-5">
        {busy ? `Downloading… ${percent}%` : 'Update'}
      </Button>
      <Button variant="soft" disabled={busy} onClick={onClose} className="mt-2">
        Later
      </Button>
    </Sheet>
  )
}

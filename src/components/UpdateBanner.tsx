import { useEffect, useState } from 'react'
import { Button, LinkButton } from './ui.tsx'
import UpdateOffer from './UpdateOffer.tsx'
import { findFullUpdate, type FullUpdate } from '../services/updates.ts'

/** A small note on Today when a new app file is out. In a browser this never shows. */
export default function UpdateBanner() {
  const [update, setUpdate] = useState<FullUpdate | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => void findFullUpdate().then(setUpdate).catch(() => undefined), 4000)
    return () => window.clearTimeout(timer)
  }, [])

  if (!update) return null
  return (
    <div className="flex items-center justify-between gap-3 rounded-control bg-soft px-3 py-2.5">
      <p className="min-w-0 text-sm text-ink">Update available.</p>
      <div className="flex shrink-0 items-center gap-3">
        <LinkButton onClick={() => setUpdate(null)}>Later</LinkButton>
        <Button size="sm" onClick={() => setOpen(true)}>
          See what's new
        </Button>
      </div>
      {open && <UpdateOffer update={update} onClose={() => setOpen(false)} />}
    </div>
  )
}

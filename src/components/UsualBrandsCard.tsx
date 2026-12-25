import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import UsualBrandsScreen from './UsualBrandsScreen.tsx'
import { SparkleIcon } from './icons.tsx'
import { db } from '../services/db.ts'
import { usualBrandsDue, usualBrandsLater } from '../services/usualBrands.ts'

/**
 * The quiet monthly card at the top of Today: "It's been a month. Refresh your usual brands?". Later hides it for
 * about 3 days (after the third Later, until next month). Review learns from the last month and opens the review.
 */
export default function UsualBrandsCard({ onMessage }: { onMessage: (message: string) => void }) {
  // Asked again whenever settings or the diary change, so it hides the moment I review or tap Later.
  const due = useLiveQuery(async () => {
    await db.settings.count()
    return usualBrandsDue()
  })
  const [reviewing, setReviewing] = useState(false)
  return (
    <>
      {due && !reviewing && (
        <section aria-label="Usual brands" className="flex items-center gap-3 rounded-card border border-line bg-card px-card py-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-brand">
            <SparkleIcon className="size-4" />
          </span>
          <p className="min-w-0 flex-1 text-sm">It's been a month. Refresh your usual brands?</p>
          <button onClick={() => void usualBrandsLater()} className="h-9 shrink-0 rounded-control px-2 text-sm font-bold text-muted">
            Later
          </button>
          <button onClick={() => setReviewing(true)} className="h-9 shrink-0 rounded-control bg-brand px-3 text-sm font-bold text-card">
            Review
          </button>
        </section>
      )}
      {reviewing && (
        <UsualBrandsScreen
          learn
          onClose={(message) => {
            setReviewing(false)
            if (message) onMessage(message)
          }}
        />
      )}
    </>
  )
}

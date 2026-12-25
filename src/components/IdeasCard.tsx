import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Card } from './ui.tsx'
import { workerFetch } from '../services/ai.ts'
import { shared } from '../services/db.ts'
import { problemText } from '../services/problems.ts'

interface Idea {
  id: string
  text: string
  /** who sent it, if they were signed in */
  from: string | null
  at: number
}

/** Ideas sent from the landing page. Only the main account (the owner of the family from before Google sign-in) sees this; the Worker checks too. */
export default function IdeasCard() {
  const main = useLiveQuery(async () => {
    const d = await shared.device.get('main')
    // The main account is the owner of the family from before Google sign-in.
    return !!d?.token && d.family?.id === 'legacy' && !!d.family.isOwner
  })
  const [ideas, setIdeas] = useState<Idea[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!main) return
    workerFetch<{ ideas: Idea[] }>('/ideas')
      .then((r) => setIdeas(r.ideas))
      .catch((e) => setError(problemText(e)))
  }, [main])
  if (!main) return null
  return (
    <Card className="space-y-3 p-card">
      <h2 className="text-title font-extrabold tracking-tight">Ideas</h2>
      <p className="text-sm text-muted">Sent from the landing page's "Send my idea". Only you can see these.</p>
      {error && <p className="text-sm text-danger">{error}</p>}
      {ideas?.length === 0 && <p className="text-sm text-muted">No ideas yet.</p>}
      {!!ideas?.length && (
        <ul aria-label="Ideas" className="divide-y divide-line">
          {ideas.map((i) => (
            <li key={i.id} className="py-3">
              <p className="text-sm whitespace-pre-wrap">{i.text}</p>
              <p className="mt-1 text-xs text-muted">
                {i.from ?? 'A visitor'} · {new Date(i.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

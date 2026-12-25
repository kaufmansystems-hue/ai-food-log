import Sheet from './Sheet.tsx'
import { Button } from './ui.tsx'
import type { Problem } from '../services/problems.ts'

interface Props {
  problem: Problem
  onByHand: () => void
  onRetry?: () => void
  onSettings: () => void
  onClose: () => void
}

/** Says what went wrong and what to do. Entering the food by hand is always offered. */
export default function ProblemSheet({ problem, onByHand, onRetry, onSettings, onClose }: Props) {
  return (
    <Sheet title={problem.title} onClose={onClose}>
      <p className="mb-5 text-ink">{problem.detail}</p>
      <div className="space-y-2">
        <Button onClick={onByHand}>Enter by hand</Button>
        {problem.retry && onRetry && (
          <Button variant="soft" onClick={onRetry}>
            Try again
          </Button>
        )}
        {problem.settings && (
          <Button variant="soft" onClick={onSettings}>
            Open Settings
          </Button>
        )}
      </div>
    </Sheet>
  )
}

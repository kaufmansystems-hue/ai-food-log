import Sheet from './Sheet.tsx'
import { Button } from './ui.tsx'

/** The barcode couldn't be checked (slow or no connection), which isn't the same as not found. */
export default function BarcodeTrouble({ onRetry, onLabel, onClose }: { onRetry: () => void; onLabel: () => void; onClose: () => void }) {
  return (
    <Sheet title="Couldn't check right now" onClose={onClose}>
      <p className="text-sm text-muted">The food databases didn't answer in time, because the connection is slow or there isn't one. The product may well be there. Try again in a moment.</p>
      <Button onClick={onRetry} className="mt-4">
        Try again
      </Button>
      <Button variant="soft" onClick={onLabel} className="mt-3">
        Scan the label instead
      </Button>
    </Sheet>
  )
}

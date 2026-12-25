import { useState } from 'react'
import { BarcodeIcon, LabelIcon, PencilIcon, SparkleIcon } from './icons.tsx'
import LoadingWords from './LoadingWords.tsx'

interface Props {
  text: string
  onBarcode: () => void
  onLabel: () => void
  onCreate: () => void
  /** Ask the AI to estimate it. May take a moment; throws a plain message if it can't. */
  onDescribe: () => Promise<void> | void
  /** Inside a dropdown under a box, smaller. */
  compact?: boolean
}

/** Nothing matched what I typed: say so plainly and offer the other ways to add it. */
export default function NoFoodsFound({ text, onBarcode, onLabel, onCreate, onDescribe, compact }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const row = `flex w-full items-center gap-3 rounded-control px-3 text-left font-bold text-accent ${compact ? 'py-2 text-sm' : 'py-2.5'}`
  const describe = async () => {
    setError('')
    setBusy(true)
    try {
      await onDescribe()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't estimate that just now.")
    }
    setBusy(false)
  }
  return (
    <div role="status" aria-label="No foods found" className={compact ? 'p-1' : 'mt-3 rounded-card border border-line bg-card p-2 shadow-card'}>
      <p className={`px-3 font-bold text-ink ${compact ? 'pt-2 pb-1 text-sm' : 'pt-2 pb-2'}`}>No foods found for '{text.trim()}'</p>
      {busy ? (
        <LoadingWords label="Estimating" variant="inline" className="px-3 py-2" />
      ) : (
        <ul onMouseDown={(e) => e.preventDefault()}>
          <li>
            <button type="button" onClick={onBarcode} className={row}>
              <BarcodeIcon className="size-4 shrink-0" />
              Scan a barcode
            </button>
          </li>
          <li>
            <button type="button" onClick={onLabel} className={row}>
              <LabelIcon className="size-4 shrink-0" />
              Scan a label
            </button>
          </li>
          <li>
            <button type="button" onClick={onCreate} className={row}>
              <PencilIcon className="size-4 shrink-0" />
              Create this food
            </button>
          </li>
          <li>
            <button type="button" onClick={() => void describe()} className={row}>
              <SparkleIcon className="size-4 shrink-0" />
              Describe it and let AI estimate
            </button>
          </li>
        </ul>
      )}
      {error && <p className="mx-3 mb-2 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
    </div>
  )
}

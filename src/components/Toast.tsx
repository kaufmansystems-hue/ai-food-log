import LoadingWords from './LoadingWords.tsx'
import { useCallback, useEffect, useRef, useState } from 'react'

type Undo = () => Promise<void>

interface ToastState {
  message: string
  undo?: Undo
}

const PLAIN_MS = 2500
const UNDO_MS = 6000

/** A short message above the bottom bar, optionally with an Undo button. */
export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const hide = useCallback(() => {
    window.clearTimeout(timer.current)
    setToast(null)
  }, [])

  const say = useCallback(
    (message: string, undo?: Undo) => {
      window.clearTimeout(timer.current)
      setToast({ message, undo })
      timer.current = window.setTimeout(hide, undo ? UNDO_MS : PLAIN_MS)
    },
    [hide],
  )

  useEffect(() => () => window.clearTimeout(timer.current), [])

  return { toast, say, hide }
}

export function Toast({ toast, onUndo }: { toast: ToastState | null; onUndo: (undo: Undo) => void }) {
  if (!toast) return null
  const { message, undo } = toast
  return (
    <div
      role="status"
      className="fixed inset-x-4 z-60 mx-auto flex max-w-sm items-center justify-between gap-3 rounded-control border border-line bg-card px-4 py-3 text-sm text-ink shadow-toast desk:bottom-6!"
      style={{ bottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
    >
      <span className="min-w-0 truncate">{message}</span>
      {undo && (
        <button onClick={() => onUndo(undo)} className="shrink-0 font-bold text-accent underline">
          Undo
        </button>
      )}
    </div>
  )
}

/** The loading words where a toast would be, while something with no screen of its own is going on. */
export function WaitToast({ label }: { label: string | null }) {
  if (!label) return null
  return (
    <div
      className="fixed inset-x-4 z-60 mx-auto flex max-w-sm items-center rounded-control border border-line bg-card px-4 py-3 shadow-toast desk:bottom-6!"
      style={{ bottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
    >
      <LoadingWords label={label} variant="inline" className="" />
    </div>
  )
}

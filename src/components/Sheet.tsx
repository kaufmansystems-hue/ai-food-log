import type { ReactNode } from 'react'
import { isDesktop } from '../services/desktop.ts'
import { useBackButton } from '../services/native.ts'
import { CloseIcon } from './icons.tsx'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  /** The Enter key in a box does this on a computer, when the window's main button is ready. */
  onEnter?: () => void
}

/** A panel that slides up from the bottom, or a window in the middle on a computer. */
export default function Sheet({ title, onClose, children, onEnter }: Props) {
  useBackButton(onClose)
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim desk:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="on-sheet slide-up max-h-[92%] w-full overflow-y-auto rounded-t-[1.75rem] bg-raised px-5 pt-3 text-ink md:max-w-app desk:max-h-[85%] desk:max-w-lg! desk:rounded-card desk:p-6!"
        style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.repeat || !onEnter || !isDesktop() || !(e.target instanceof HTMLInputElement)) return
          e.preventDefault()
          onEnter()
        }}
      >
        <div className="mx-auto mb-2 h-1 w-8 rounded-full bg-line desk:hidden" />
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-screen font-medium">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="-mr-2 flex size-12 shrink-0 items-center justify-center rounded-full text-ink">
            <CloseIcon />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

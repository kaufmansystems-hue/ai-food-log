import type { ReactNode } from 'react'
import { isDesktop } from '../services/desktop.ts'
import { useBackButton } from '../services/native.ts'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  /** The Enter key in a box does this on a computer, when the window's main button is ready. */
  onEnter?: () => void
}

export default function Sheet({ title, onClose, children, onEnter }: Props) {
  useBackButton(onClose)
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim desk:items-center" onClick={onClose}>
      <div
        className="max-h-[90%] w-full md:max-w-app overflow-y-auto rounded-t-3xl border-t border-line bg-card p-5 text-ink desk:max-h-[85%] desk:max-w-lg! desk:rounded-card desk:border desk:p-6! desk:shadow-toast"
        style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.repeat || !onEnter || !isDesktop() || !(e.target instanceof HTMLInputElement)) return
          e.preventDefault()
          onEnter()
        }}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line desk:hidden" />
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-title font-extrabold tracking-tight">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-soft text-xl leading-none text-brand"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

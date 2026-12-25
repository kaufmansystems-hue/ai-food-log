import type { ReactNode } from 'react'
import { useBackButton } from '../services/native.ts'
import { DotsIcon } from './icons.tsx'

export interface MenuItem {
  label: string
  icon: ReactNode
  /** How it's set now, or what it does. */
  detail?: string
  onPick: () => void
}

/** The three dots in the top corner. */
export function MenuButton({ onClick, label = 'More options' }: { onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} aria-label={label} aria-haspopup="menu" className="flex size-12 shrink-0 items-center justify-center rounded-full text-ink">
      <DotsIcon />
    </button>
  )
}

/** Less-used actions, in a menu that slides up from the bottom. Each choice runs straight from the tap, so the camera may open. */
export default function MenuSheet({ label = 'More options', items, onClose }: { label?: string; items: (MenuItem | false | undefined)[]; onClose: () => void }) {
  useBackButton(onClose)
  return (
    <div data-menu-outside className="fixed inset-0 z-50 flex items-end justify-center bg-scrim desk:items-center" onClick={onClose}>
      <div
        role="menu"
        aria-label={label}
        className="on-sheet slide-up max-h-[92%] w-full overflow-y-auto rounded-t-[1.75rem] bg-raised px-2 pt-3 text-ink md:max-w-app desk:max-w-sm! desk:rounded-card"
        style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-8 rounded-full bg-line desk:hidden" />
        {items.map(
          (item) =>
            item && (
              <button
                key={item.label}
                role="menuitem"
                aria-label={item.label}
                onClick={() => {
                  onClose()
                  item.onPick()
                }}
                className="flex min-h-14 w-full items-center gap-5 rounded-card px-4 py-2 text-left hover:bg-soft"
              >
                <span className="shrink-0 text-muted">{item.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-name">{item.label}</span>
                  {item.detail && <span className="block text-sm text-muted">{item.detail}</span>}
                </span>
              </button>
            ),
        )}
      </div>
    </div>
  )
}

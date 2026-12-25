import type { ReactNode } from 'react'
import { useBackButton } from '../services/native.ts'
import { openNutrients } from '../services/micros.ts'
import { BarcodeIcon, CameraIcon, ChartIcon, ImageIcon, LabelIcon } from './icons.tsx'

export type MoreChoice = 'barcode' | 'label' | 'camera' | 'photos'

const CHOICES: { id: MoreChoice; title: string; detail: string; icon: ReactNode }[] = [
  { id: 'barcode', title: 'Scan a barcode', detail: 'Find a packaged food', icon: <BarcodeIcon /> },
  { id: 'label', title: 'Scan a label', detail: 'Read the Nutrition Facts', icon: <LabelIcon /> },
  { id: 'camera', title: 'Take a photo', detail: 'Snap your meal', icon: <CameraIcon /> },
  { id: 'photos', title: 'Choose from photos', detail: 'Pick a meal photo you already took', icon: <ImageIcon /> },
]

/**
 * The chat's + button menu: a small panel that slides up from the bottom. Tapping outside it, Back or Escape
 * closes it. The choice runs straight from the tap, so the camera and photo picker are allowed to open.
 */
export default function ChatMoreSheet({ onPick, onClose }: { onPick: (choice: MoreChoice) => void; onClose: () => void }) {
  useBackButton(onClose)
  return (
    <>
      {/* A tap anywhere outside the menu closes it, even outside the chat window on a computer. */}
      <div data-menu-outside className="fixed inset-0 z-50" onClick={onClose} />
      {/* The menu stays inside the chat, so it opens next to the + in the side window on a computer. */}
      <div className="pointer-events-none absolute inset-0 z-50 flex items-end justify-center bg-scrim">
      <div
        role="menu"
        aria-label="More options"
        className="chat-more pointer-events-auto w-full md:max-w-app rounded-t-3xl border-t border-line bg-card px-3 pt-3 text-ink desk:mx-3 desk:mb-6 desk:rounded-card desk:border desk:shadow-toast"
        style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line desk:hidden" />
        {CHOICES.map((c) => (
          <button
            key={c.id}
            role="menuitem"
            aria-label={c.title}
            onClick={() => onPick(c.id)}
            className="flex w-full items-center gap-3 rounded-control px-2 py-2.5 text-left hover:bg-soft"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-soft text-brand">{c.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold">{c.title}</span>
              <span className="block text-xs text-muted">{c.detail}</span>
            </span>
          </button>
        ))}
        <button
          role="menuitem"
          aria-label="Vitamins and minerals"
          onClick={() => {
            onClose()
            openNutrients()
          }}
          className="flex w-full items-center gap-3 rounded-control border-t border-line px-2 py-2.5 text-left hover:bg-soft"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-soft text-brand">
            <ChartIcon />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold">Vitamins & minerals</span>
            <span className="block text-xs text-muted">See what you're low on</span>
          </span>
        </button>
      </div>
      </div>
    </>
  )
}

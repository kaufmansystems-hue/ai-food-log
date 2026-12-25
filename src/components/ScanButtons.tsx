import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import BarcodeScanner from './BarcodeScanner.tsx'
import LabelScan from './LabelScan.tsx'
import BarcodeTrouble from './BarcodeTrouble.tsx'
import { WaitToast } from './Toast.tsx'
import { BarcodeIcon, LabelIcon } from './icons.tsx'
import type { Food } from '../services/db.ts'
import { lookupBarcode } from '../services/foods.ts'

type Mode = { kind: 'barcode' } | { kind: 'label'; barcode?: string } | { kind: 'trouble'; code: string } | null

/** Room to leave at the end of a box for the two buttons. */
export const scanRoom = 'pr-20!'

/** Room at the end of a box for its small buttons: the clear button when there's text, and the two scan buttons. */
export const roomFor = (hasText: boolean, scan = true): string => (scan ? (hasText ? 'pr-29!' : 'pr-20!') : hasText ? 'pr-11!' : '')

const small = 'flex size-8 shrink-0 items-center justify-center rounded-full bg-soft text-brand'

/** A small × that empties a box. It keeps the cursor in the box, so typing can start again at once. */
export function ClearButton({ onClear, label = 'Clear' }: { onClear: () => void; label?: string }) {
  return (
    <button type="button" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={onClear} className={small}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  )
}

/** Just the clear button at the end of a box that has no scan buttons. */
export function ClearOnly({ show, onClear, label }: { show: boolean; onClear: () => void; label?: string }) {
  if (!show) return null
  return (
    <span className="absolute top-1/2 right-1.5 flex -translate-y-1/2">
      <ClearButton onClear={onClear} label={label} />
    </span>
  )
}

/**
 * Scan a barcode or a nutrition label from anywhere. A scanned or newly saved food comes back through onFood,
 * the same way picking a search result does. A barcode that isn't found goes straight to the label scan.
 * `layer` holds the scan screens; put it anywhere in the screen that uses this.
 */
export function useScanner(
  onFood: (food: Food, via: 'barcode' | 'label') => void,
  /** Instead of going straight to the label scan: a barcode that isn't found, and a label that couldn't be read. */
  missed?: { barcode: (code: string) => void; label: (barcode?: string) => void },
): { openBarcode: () => void; openLabel: (barcode?: string) => void; layer: ReactNode } {
  const [mode, setMode] = useState<Mode>(null)
  const [looking, setLooking] = useState(false)

  const scanned = async (code: string) => {
    setMode(null)
    setLooking(true)
    try {
      const food = await lookupBarcode(code)
      if (food) onFood(food, 'barcode')
      else if (missed) missed.barcode(code)
      else setMode({ kind: 'label', barcode: code })
    } catch {
      setMode({ kind: 'trouble', code })
    } finally {
      setLooking(false)
    }
  }

  // On top of the whole page, never inside a box's label.
  const layer = createPortal(
    <>
      {mode?.kind === 'barcode' && <BarcodeScanner onDetected={(c) => void scanned(c)} onClose={() => setMode(null)} />}
      {mode?.kind === 'label' && (
        <LabelScan
          barcode={mode.barcode}
          onSaved={(food) => {
            setMode(null)
            onFood(food, 'label')
          }}
          onClose={(readFailed) => {
            setMode(null)
            if (readFailed) missed?.label(mode.barcode)
          }}
        />
      )}
      {mode?.kind === 'trouble' && <BarcodeTrouble onRetry={() => void scanned(mode.code)} onLabel={() => setMode({ kind: 'label', barcode: mode.code })} onClose={() => setMode(null)} />}
      <WaitToast label={looking ? 'Looking up the barcode' : null} />
    </>,
    document.body,
  )
  return { openBarcode: () => setMode({ kind: 'barcode' }), openLabel: (barcode?: string) => setMode({ kind: 'label', barcode }), layer }
}

/**
 * Two small, quiet buttons that sit inside the end of a food box: scan a barcode, or scan a nutrition label.
 * Closing either leaves everything as it was.
 */
export default function ScanButtons({
  onFood,
  onClear,
  showClear,
  clearLabel,
  className = 'absolute top-1/2 right-1.5 -translate-y-1/2',
}: {
  onFood: (food: Food) => void
  /** Empty the box; the × shows only while there's text. */
  onClear?: () => void
  showClear?: boolean
  clearLabel?: string
  className?: string
}) {
  const { openBarcode, openLabel, layer } = useScanner(onFood)
  return (
    <>
      {/* Pressing these mustn't take the focus from the box, or a list under it would close first. */}
      <span className={`flex items-center gap-1 ${className}`} onMouseDown={(e) => e.preventDefault()}>
        {onClear && showClear && <ClearButton onClear={onClear} label={clearLabel} />}
        <button type="button" aria-label="Scan a barcode" title="Scan a barcode" onClick={openBarcode} className={small}>
          <BarcodeIcon className="size-4" />
        </button>
        <button type="button" aria-label="Scan a nutrition label" title="Scan a nutrition label" onClick={() => openLabel()} className={small}>
          <LabelIcon className="size-4" />
        </button>
      </span>
      {layer}
    </>
  )
}

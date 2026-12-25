import { useState } from 'react'
import Sheet from './Sheet.tsx'
import { Button, inputClass } from './ui.tsx'

interface Props {
  title: string
  initial: string
  confirmLabel: string
  onSubmit: (name: string) => void
  onClose: () => void
}

/** Ask for a single name. */
export default function NameSheet({ title, initial, confirmLabel, onSubmit, onClose }: Props) {
  const [name, setName] = useState(initial)
  const ok = name.trim() !== ''
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (ok) onSubmit(name.trim())
        }}
      >
        <input
          value={name}
          autoFocus
          onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          className={inputClass}
        />
        <Button type="submit" disabled={!ok} className="mt-5">
          {confirmLabel}
        </Button>
      </form>
    </Sheet>
  )
}

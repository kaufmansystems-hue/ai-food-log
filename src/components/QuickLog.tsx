import ScanButtons, { ClearOnly, roomFor } from './ScanButtons.tsx'
import { useRef } from 'react'
import type { Food } from '../services/db.ts'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { Button, Card, LinkButton, inputClass } from './ui.tsx'
import { BarcodeIcon, CameraIcon, DotsIcon, SparkleIcon } from './icons.tsx'
import { SpeakButton, VoiceStatus, useVoice } from './Voice.tsx'

interface Props {
  text: string
  onTextChange: Dispatch<SetStateAction<string>>
  onSubmit: (text: string) => void
  onBarcode: () => void
  onPhoto: () => void
  onMore: () => void
  /** Food suggestions, shown right under the box. */
  suggestions?: ReactNode
  /** A food from the small barcode or label buttons in the box. */
  onScanFood?: (food: Food) => void
}

export default function QuickLog({ text, onTextChange, onSubmit, onBarcode, onPhoto, onMore, suggestions, onScanFood }: Props) {
  const box = useRef<HTMLInputElement>(null)
  const voice = useVoice((said) => onTextChange((current) => (current.trim() ? `${current.trim()} ${said}` : said)))

  return (
    <Card className="p-card">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-title font-extrabold tracking-tight">
          <SparkleIcon className="size-4 text-brand" />
          Quick log
        </h2>
        <LinkButton onClick={onMore} className="flex items-center gap-1">
          More
          <DotsIcon className="size-4" />
        </LinkButton>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const t = text.trim()
          if (t) onSubmit(t)
        }}
      >
        <div className="relative">
          <input
            ref={box}
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            placeholder="What did you eat?"
            aria-label="What did you eat?"
            enterKeyHint="go"
            autoComplete="off"
            className={`${inputClass} ${roomFor(!!text, !!onScanFood)}`}
          />
          {onScanFood ? (
            <ScanButtons
              onFood={onScanFood}
              showClear={!!text}
              clearLabel="Clear what you ate"
              onClear={() => {
                onTextChange('')
                box.current?.focus()
              }}
            />
          ) : (
            <ClearOnly
              show={!!text}
              label="Clear what you ate"
              onClear={() => {
                onTextChange('')
                box.current?.focus()
              }}
            />
          )}
        </div>
        {suggestions}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <SpeakButton state={voice.state} onClick={voice.toggle} />
          <Button variant="soft" size="md" onClick={onBarcode} className="px-1!">
            <BarcodeIcon className="size-4 shrink-0" />
            Barcode
          </Button>
          <Button variant="soft" size="md" onClick={onPhoto} className="px-1!">
            <CameraIcon className="size-4 shrink-0" />
            Photo
          </Button>
        </div>
        <VoiceStatus state={voice.state} />
        <Button type="submit" disabled={!text.trim()} className="mt-2">
          Review food →
        </Button>
      </form>
    </Card>
  )
}

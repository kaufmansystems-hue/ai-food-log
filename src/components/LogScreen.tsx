import { ClearButton } from './ScanButtons.tsx'
import { useRef, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { ActionRow, Button, Card, inputClass } from './ui.tsx'
import { ArrowLeftIcon, BarcodeIcon, CameraIcon, ClockIcon, LinkIcon, SearchIcon, SparkleIcon, StarIcon, TagIcon } from './icons.tsx'
import { SpeakButton, VoiceStatus, useVoice } from './Voice.tsx'
import { isDesktop } from '../services/desktop.ts'
import { MAX_LOG_TEXT } from '../services/review.ts'

interface Props {
  text: string
  onTextChange: Dispatch<SetStateAction<string>>
  /** Shown when logging to a day other than today. */
  otherDay?: string
  suggestions?: ReactNode
  onBack: () => void
  onSubmit: (text: string) => void
  onPhoto: () => void
  onScan: () => void
  onLabel: () => void
  onRecipe: () => void
  onSearch: () => void
  onUsuals: () => void
  onFasting: () => void
}

/** The full logging screen behind the green + button. */
export default function LogScreen({ text, onTextChange, otherDay, suggestions, onBack, onSubmit, onPhoto, onScan, onLabel, onRecipe, onSearch, onUsuals, onFasting }: Props) {
  const box = useRef<HTMLTextAreaElement>(null)
  const voice = useVoice((said) => onTextChange((now) => (now.trim() ? `${now.trim()} ${said}` : said)))
  const left = MAX_LOG_TEXT - text.length

  return (
    <div
      className="fixed inset-0 z-30 mx-auto md:max-w-app overflow-y-auto bg-page px-page text-ink desk:left-rail desk:mx-0 desk:max-w-none! desk:px-[max(2rem,calc((100vw-var(--spacing-rail)-40rem)/2))] desk:pb-10!"
      style={{ paddingTop: 'calc(1rem + env(safe-area-inset-top))', paddingBottom: 'calc(6.5rem + env(safe-area-inset-bottom))' }}
    >
      <header className="relative flex h-10 items-center justify-center">
        <button onClick={onBack} aria-label="Back" className="absolute left-0 flex size-10 items-center justify-center rounded-control border border-edge bg-card text-ink">
          <ArrowLeftIcon />
        </button>
        <p className="font-bold">Log food</p>
      </header>
      <h1 className="mt-4 text-hero font-extrabold tracking-tight">What did you eat?</h1>
      <p className="mt-1 text-sm text-muted">Write naturally. You can mention several foods at once.</p>
      {otherDay && <p className="mt-2 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">This will be logged to {otherDay}.</p>}

      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) onSubmit(text.trim())
        }}
      >
        <div className="relative">
        <textarea
          ref={box}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          onKeyDown={(e) => {
            // On a computer Enter logs and Shift+Enter starts a new line. A phone keeps its Return key.
            if (e.key !== 'Enter' || e.shiftKey || e.repeat || !isDesktop()) return
            e.preventDefault()
            if (text.trim()) onSubmit(text.trim())
          }}
          rows={4}
          maxLength={MAX_LOG_TEXT}
          placeholder="2 eggs, toast with butter, and coffee"
          aria-label="What did you eat?"
          autoComplete="off"
          className={`${inputClass} block resize-none ${text ? 'pr-11!' : ''}`}
        />
        {/* In a tall box the × sits at the top end, by the first line. */}
        {text && (
          <span className="absolute top-2 right-1.5">
            <ClearButton
              label="Clear what you ate"
              onClear={() => {
                onTextChange('')
                box.current?.focus()
              }}
            />
          </span>
        )}
        </div>
        {left <= 100 && <p className="mt-1 text-right text-xs text-muted">{left} characters left</p>}
        {suggestions}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <SpeakButton state={voice.state} onClick={voice.toggle} />
          <Button variant="soft" size="md" onClick={onPhoto} className="px-1!">
            <CameraIcon className="size-4 shrink-0" />
            Photo
          </Button>
          <Button variant="soft" size="md" onClick={onScan} className="px-1!">
            <BarcodeIcon className="size-4 shrink-0" />
            Scan
          </Button>
        </div>
        <VoiceStatus state={voice.state} />
        <Button type="submit" disabled={!text.trim()} className="mt-2">
          <SparkleIcon className="size-4 shrink-0" />
          Review with AI
        </Button>
      </form>

      <h2 className="mt-section mb-3 text-title font-extrabold tracking-tight">More ways to log</h2>
      <Card className="px-card">
        <ul className="divide-y divide-line">
          <ActionRow icon={<TagIcon />} title="Nutrition label" detail="Product front + nutrition facts" onClick={onLabel} />
          <ActionRow icon={<LinkIcon />} title="Recipe URL or text" detail="Import ingredients and servings" onClick={onRecipe} />
          <ActionRow icon={<SearchIcon />} title="Food search" detail="Browse known foods" onClick={onSearch} />
          <ActionRow icon={<StarIcon />} title="Your usuals" detail="One-tap saved foods" onClick={onUsuals} />
          <ActionRow icon={<ClockIcon />} title="Fasting" detail="Start or end a fast, fasting drinks" onClick={onFasting} />
        </ul>
      </Card>
    </div>
  )
}

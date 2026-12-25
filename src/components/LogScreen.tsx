import type { Dispatch, ReactNode, SetStateAction } from 'react'
import QuickLog from './QuickLog.tsx'
import { ActionRow, ScreenHeader, SectionTitle } from './ui.tsx'
import { LabelIcon, LinkIcon, NumbersIcon, SearchIcon } from './icons.tsx'
import type { Food } from '../services/db.ts'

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
  /** A food from the small barcode or label buttons in the box. */
  onScanFood: (food: Food) => void
  onLabel: () => void
  onRecipe: () => void
  onSearch: () => void
  onQuickAdd: () => void
  /** One-tap foods and saved meals. */
  usuals: ReactNode
}

/** Every way to log besides the chat: a list to check first, usuals, saved meals, labels and recipes. Another day's food is logged here too. */
export default function LogScreen({ text, onTextChange, otherDay, suggestions, onBack, onSubmit, onPhoto, onScan, onScanFood, onLabel, onRecipe, onSearch, onQuickAdd, usuals }: Props) {
  return (
    <div
      className="fixed inset-0 z-40 mx-auto overflow-y-auto bg-page text-ink md:max-w-app desk:left-rail desk:mx-0 desk:max-w-none!"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}
    >
      <ScreenHeader title="Log food" onBack={onBack} />
      <div className="space-y-6 px-page desk:max-w-2xl">
        {otherDay && <p className="rounded-card bg-warn-soft px-4 py-3 text-base text-warn">This will be logged to {otherDay}.</p>}
        <QuickLog text={text} onTextChange={onTextChange} onSubmit={onSubmit} onBarcode={onScan} onPhoto={onPhoto} suggestions={suggestions} onScanFood={onScanFood} />
        {usuals}
        <section>
          <SectionTitle>More ways</SectionTitle>
          <ul>
            <ActionRow tone="blue" icon={<SearchIcon />} title="Find a food" detail="Your foods first, then thousands more" onClick={onSearch} />
            <ActionRow tone="green" icon={<LabelIcon filled />} title="Scan a label" detail="The front, then the nutrition facts" onClick={onLabel} />
            <ActionRow tone="yellow" icon={<LinkIcon />} title="Recipe from a link" detail="Or paste the recipe" onClick={onRecipe} />
            <ActionRow tone="purple" icon={<NumbersIcon />} title="Type just the numbers" detail="Calories and protein" onClick={onQuickAdd} />
          </ul>
        </section>
      </div>
    </div>
  )
}

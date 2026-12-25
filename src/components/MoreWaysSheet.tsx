import Sheet from './Sheet.tsx'
import { ActionRow } from './ui.tsx'
import { BoltIcon, LinkIcon, SearchIcon } from './icons.tsx'

interface Props {
  onQuickAdd: () => void
  onRecipe: () => void
  onSearch: () => void
  onClose: () => void
}

export default function MoreWaysSheet({ onQuickAdd, onRecipe, onSearch, onClose }: Props) {
  return (
    <Sheet title="More ways to log" onClose={onClose}>
      <ul className="divide-y divide-line">
        <ActionRow icon={<BoltIcon />} title="Quick add" detail="Type the calories and protein yourself" onClick={onQuickAdd} />
        <ActionRow icon={<LinkIcon />} title="Recipe URL or text" detail="Import ingredients and servings" onClick={onRecipe} />
        <ActionRow icon={<SearchIcon />} title="Food search" detail="Browse known foods" onClick={onSearch} />
      </ul>
    </Sheet>
  )
}

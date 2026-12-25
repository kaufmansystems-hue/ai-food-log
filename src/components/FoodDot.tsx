import { createContext, useContext } from 'react'
import { DOT_WORDS, dotFor } from '../services/fastingGuide.ts'

/** Whether food dots are on, and which list they follow. Set once for the whole app from my settings. */
export const DotsContext = createContext<{ on: boolean; fat: boolean }>({ on: false, fat: false })

const COLOR = { eat: 'bg-dot-eat', easy: 'bg-dot-easy', skip: 'bg-dot-skip' } as const

/** A small colored dot by a food: Eat, Go easy or Skip. Nothing when dots are off or the name matches no list. */
export default function FoodDot({ name, className = '' }: { name: string; className?: string }) {
  const dots = useContext(DotsContext)
  if (!dots.on) return null
  const kind = dotFor(name, dots.fat)
  if (!kind) return null
  return <span role="img" aria-label={DOT_WORDS[kind]} data-dot={kind} className={`mr-1.5 inline-block size-2.5 shrink-0 rounded-full align-middle ${COLOR[kind]} ${className}`} />
}

/** The same dot, always shown, for the Eating lists. */
export function DotSwatch({ kind }: { kind: keyof typeof COLOR }) {
  return <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-full ${COLOR[kind]}`} />
}

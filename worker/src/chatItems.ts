/** Checking what the app and the AI send for chat. Only names and amounts pass; any number the AI adds is dropped. */
import type { ChatItem, ChatReply, MyFood } from './mock.ts'

const num = (v: unknown, max: number): number | null => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= max ? n : null
}

/** A draft item as the app or the AI sent it. Anything odd is dropped. */
export function chatItems(raw: unknown): ChatItem[] {
  if (!Array.isArray(raw)) return []
  const out: ChatItem[] = []
  for (const r of raw.slice(0, 30)) {
    const o = (r ?? {}) as Record<string, unknown>
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 80) : ''
    const amount = num(o.amount, 100_000)
    const grams = num(o.grams, 5000)
    const unit = typeof o.unit === 'string' && o.unit.trim() ? o.unit.trim().toLowerCase().slice(0, 20) : 'serving'
    // Only an explicit false is kept: the person named the food without saying how much.
    if (name && amount && grams) out.push({ name, amount: Math.round(amount * 100) / 100, unit, grams: Math.round(grams * 10) / 10, ...(o.amountGiven === false && { amountGiven: false }) })
  }
  return out
}

export function chatReply(raw: unknown, draft: ChatItem[]): ChatReply {
  const o = (raw ?? {}) as Record<string, unknown>
  const intent = ['draft', 'log', 'undo', 'none'].includes(o.intent as string) ? (o.intent as ChatReply['intent']) : 'none'
  const items = intent === 'draft' ? chatItems(o.items) : draft
  // Never pass on a number the AI may have put in its words; the app works out every number itself.
  const reply = typeof o.reply === 'string' ? o.reply.trim().slice(0, 300) : ''
  if (intent === 'draft' && !items.length && draft.length === 0) return { intent: 'none', items: [], reply: reply || "I couldn't find a food in that. Try describing it differently." }
  return { intent, items, reply }
}


const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** The draft as shown to the AI: each item with the food the app matched and its calories and protein. */
export function draftNumbers(raw: unknown): (ChatItem & { food?: string; calories?: number; protein?: number })[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 30).flatMap((r) => {
    const [item] = chatItems([r])
    if (!item) return []
    const o = (r ?? {}) as Record<string, unknown>
    const food = text(o.food, 120)
    const calories = num(o.calories, 100_000)
    const protein = num(o.protein, 10_000)
    return [{ ...item, ...(food && { food }), ...(calories !== null && { calories: Math.round(calories) }), ...(protein !== null && { protein: Math.round(protein) }) }]
  })
}

/** The family's foods, as the app sent them: a name, the person's serving, and its calories. At most 150. */
export function myFoods(raw: unknown): MyFood[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 150).flatMap((r) => {
    const o = (r ?? {}) as Record<string, unknown>
    const name = text(o.name, 80)
    const serving = text(o.serving, 30)
    const calories = num(o.calories, 100_000)
    return name ? [{ name, serving, ...(calories !== null && { calories: Math.round(calories) }) }] : []
  })
}

/** "Coffee + Electrolyte Drink": pairs often logged together. At most 10. */
export const pairNames = (raw: unknown): string[] => (Array.isArray(raw) ? raw.slice(0, 10).map((p) => text(p, 170)).filter(Boolean) : [])

/*
 * Usual brands: the app counts and groups what someone eats in its own code, then sends only a short summary here
 * (general food words and the names of the foods under each, with how often). The AI only tidies the general names
 * and joins groups that are the same food ("PB" and "peanut butter"). It never sees dates, amounts or the diary.
 */
import { askClaude, extractJson } from '../anthropic.ts'
import { HttpError, isMock, readJson, type Env } from '../http.ts'

interface Group {
  key: string
  foods: { name: string; count: number }[]
}
export interface Tidy {
  label: string
  keys: string[]
}

const SYSTEM = `You tidy a short list of general food groups for a food diary app.
Each group has a key (a general food word, such as "bread" or "pb") and the foods logged under it.
Give each group a short, plain, general name in sentence case ("Bread", "Peanut butter", "Eggs", "Yogurt").
Join groups that are the same general food ("pb" and "peanut butter"; "egg" and "eggs"). Never join different foods.
Reply with ONLY a JSON object: {"groups":[{"label":string,"keys":[string]}]}, using every key exactly once.`

const MAX_GROUPS = 60

function readGroups(raw: unknown): Group[] {
  if (!Array.isArray(raw)) throw new HttpError(400, 'groups must be a list')
  return raw.slice(0, MAX_GROUPS).flatMap((g): Group[] => {
    const key = typeof g?.key === 'string' ? g.key.trim().toLowerCase().slice(0, 40) : ''
    if (!key) return []
    const foods = (Array.isArray(g.foods) ? g.foods : [])
      .slice(0, 5)
      .flatMap((f: { name?: unknown; count?: unknown }) => (typeof f?.name === 'string' ? [{ name: f.name.slice(0, 80), count: Math.max(0, Math.round(Number(f.count) || 0)) }] : []))
    return [{ key, foods }]
  })
}

const SAME: Record<string, string> = { pb: 'peanut butter', 'p.b.': 'peanut butter', egg: 'eggs', yoghurt: 'yogurt' }
const nice = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** The pretend AI: joins a few well-known short names and capitalizes the rest. */
export function mockTidy(groups: Group[]): Tidy[] {
  const out = new Map<string, Tidy>()
  for (const g of groups) {
    const name = SAME[g.key] ?? g.key
    const t = out.get(name) ?? { label: nice(name), keys: [] }
    t.keys.push(g.key)
    out.set(name, t)
  }
  return [...out.values()]
}

/** Keeps only keys that were sent, each once; any key the AI left out gets its own group. */
export function checkTidy(raw: unknown, groups: Group[]): Tidy[] {
  const sent = new Set(groups.map((g) => g.key))
  const used = new Set<string>()
  const list = Array.isArray((raw as { groups?: unknown })?.groups) ? (raw as { groups: unknown[] }).groups : []
  const out: Tidy[] = []
  for (const t of list as { label?: unknown; keys?: unknown }[]) {
    const keys = (Array.isArray(t?.keys) ? t.keys : []).filter((k): k is string => typeof k === 'string' && sent.has(k) && !used.has(k))
    if (!keys.length) continue
    keys.forEach((k) => used.add(k))
    out.push({ label: typeof t.label === 'string' && t.label.trim() ? t.label.trim().slice(0, 40) : nice(keys[0]), keys })
  }
  for (const k of sent) if (!used.has(k)) out.push({ label: nice(k), keys: [k] })
  return out
}

/** POST /ai/usual-brands {groups} -> {groups:[{label, keys}]} */
export async function usualBrands(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ groups?: unknown }>(request)
  const groups = readGroups(body.groups)
  if (!groups.length) return Response.json({ groups: [] })
  if (isMock(env)) return Response.json({ groups: mockTidy(groups), mock: true })
  const reply = await askClaude(env, { system: SYSTEM, text: JSON.stringify(groups), maxTokens: 1200 })
  return Response.json({ groups: checkTidy(extractJson(reply), groups) })
}

/*
 * Vitamin pills: the ones I take, and which I took each day. Private like the diary, and never shown to a health coach.
 * A day's row keeps its own copy of the amounts, so changing or removing a pill later never changes past days.
 */
import { workerFetch } from './ai.ts'
import { todayStr } from './dates.ts'
import { db, type Micro, type Micros, type PillRow } from './db.ts'
import type { UploadImage } from './image.ts'

/** The most a day from pills that is generally safe for adults, where there is one (National Academies). Food doesn't count toward these. */
const MOST: Partial<Record<Micro, number>> = { magnesium: 350, calcium: 2000, iron: 45, zinc: 40, folate: 1667, vitaminA: 3000, vitaminC: 2000, vitaminD: 100, vitaminE: 1000 }

export const addUp = (rows: { micros: Micros }[]): Micros => {
  const out: Micros = {}
  for (const r of rows) for (const [k, v] of Object.entries(r.micros) as [Micro, number][]) out[k] = (out[k] ?? 0) + v
  return out
}

/** The ones past the usual limit, and that limit. */
export const tooMuch = (m: Micros): { key: Micro; most: number }[] => (Object.entries(MOST) as [Micro, number][]).flatMap(([key, most]) => ((m[key] ?? 0) > most ? [{ key, most }] : []))

export const myPills = async (): Promise<PillRow[]> => (await db.pills.where('kind').equals('pill').toArray()).sort((a, b) => a.at - b.at)
export const takenOn = async (from: string, to = from): Promise<PillRow[]> => db.pills.where('date').between(from, to, true, true).toArray()

const rowId = (date: string, pillId: string): string => `${date}:${pillId}`

export async function takePill(p: PillRow, date: string): Promise<void> {
  await db.pills.put({ id: rowId(date, p.id!), kind: 'taken', pillId: p.id, date, name: p.name, micros: p.micros, at: Date.now() })
}
export const untakePill = (pillId: string, date: string): Promise<void> => db.pills.delete(rowId(date, pillId))

/** Add a pill, or correct one. A correction also reaches today, if it was taken, but no day before. */
export async function savePill(v: { id?: string; name: string; serving?: string; micros: Micros }): Promise<string> {
  const before = v.id ? await db.pills.get(v.id) : undefined
  const row: PillRow = { ...(before && { id: before.id }), kind: 'pill', name: v.name.trim().slice(0, 80), ...(v.serving && { serving: v.serving }), micros: v.micros, at: before?.at ?? Date.now() }
  const id = String(await db.pills.put(row))
  if (before && (await db.pills.get(rowId(todayStr(), id)))) await takePill({ ...row, id }, todayStr())
  return id
}

/** Take a pill off my list. Days it was taken keep it. */
export const removePill = (p: PillRow): Promise<void> => db.pills.delete(p.id!)

export const readPill = async (image: UploadImage): Promise<{ name: string; serving: string; micros: Micros }> => (await workerFetch<{ pill: { name: string; serving: string; micros: Micros } }>('/ai/read-pill', { image })).pill

// ---------- Saying it in the chat ----------

const ALL = /^(?:i\s+)?(?:just\s+)?(?:took|take|had|log)\s+(?:all\s+)?(?:of\s+)?(?:my\s+)?(?:daily\s+|morning\s+|evening\s+)?(?:vitamins|pills|supplements|vitamin pills)(?:\s+(?:today|now|already|this morning))?\s*[.!]?$/i
const ONE = /^(?:i\s+)?(?:just\s+)?(?:took|take|log)\s+(?:my\s+|a\s+|an\s+|the\s+)?(.+?)(?:\s+(?:pill|tablet|capsule|gummy|gummies))?(?:\s+(?:today|now|this morning))?\s*[.!]?$/i

const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** "I took my vitamins", or one of mine by name. Null when it's about something else, so the chat carries on as usual. */
export async function pillWords(words: string): Promise<string | null> {
  const all = ALL.test(words)
  const said = all ? undefined : words.match(ONE)?.[1]
  if (!all && !said) return null
  const pills = await myPills()
  if (all && !pills.length) return "You haven't added your vitamins yet. On Today, tap the three dots, then Vitamins and pills, then Add a vitamin pill. After that you can just tell me you took them."
  const which = all ? pills : pills.filter((p) => plain(p.name) === plain(said!) || (plain(said!).length >= 4 && ` ${plain(p.name)} `.includes(` ${plain(said!)} `)))
  if (!all && which.length !== 1) return null
  const today = todayStr()
  const taken = new Set((await takenOn(today)).map((t) => t.pillId))
  const fresh = which.filter((p) => !taken.has(p.id))
  for (const p of fresh) await takePill(p, today)
  const names = (l: PillRow[]) => l.map((p) => p.name).join(', ')
  return fresh.length ? `Marked as taken today: ${names(fresh)}.` : `${names(which)} ${which.length === 1 ? 'was' : 'were'} already marked as taken today.`
}

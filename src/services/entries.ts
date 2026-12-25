import { db, privateDb, type Entry, type Food, type Macros, type Meal } from './db.ts'
import { markUsed, noteCorrection } from './myFoods.ts'
import { timeOfEntry } from './mealTimes.ts'
import { extrasFor, scale, per100gOf } from './nutrition.ts'
import { shiftDate } from './dates.ts'

export function entriesForDate(date: string): Promise<Entry[]> {
  return db.entries.where('date').equals(date).sortBy('createdAt')
}

export async function deleteEntry(id: string): Promise<void> {
  await db.entries.delete(id)
}

/** Put a deleted entry back exactly as it was (same id and time). */
export async function restoreEntry(entry: Entry): Promise<void> {
  await db.entries.put(entry)
}

/** The Name box when editing an entry: `food` when I picked one, `macros` when picking changed the numbers. */
export interface EntryEdit {
  name: string
  food?: Food
  macros?: Macros
}

/** Change an entry. A new amount rescales its macros; only what really changed is written. */
export async function updateEntry(entry: Entry, grams: number, when: { date: string; time: string; meal: Meal }, edit?: EntryEdit): Promise<void> {
  if (!entry.id) return
  const changedGrams = grams !== entry.grams
  // Renamed by hand, it is no longer that saved food, so it must not teach that food's amounts.
  const otherFood = !!edit && (!!edit.macros || edit.name !== entry.name)
  const ratio = entry.grams > 0 ? grams / entry.grams : 1
  await db.entries.update(entry.id, {
    ...(changedGrams && { grams, ...scale(per100gOf(entry, entry.grams), grams), ...extrasFor({ ...per100gOf(entry, entry.grams), fiber: entry.fiber, sugar: entry.sugar, sodium: entry.sodium, micros: entry.micros }, 100 * ratio) }),
    ...(when.time !== timeOfEntry(entry) && { time: when.time }),
    ...(otherFood && { name: edit.name, foodId: edit.food?.id }),
    ...(edit?.macros && { grams, ...edit.macros, estimate: false, fiber: undefined, sugar: undefined, sodium: undefined, micros: undefined, ...(edit.food && extrasFor(edit.food.per100g, grams)) }),
    date: when.date,
    meal: when.meal,
  })
  if (edit?.food?.id) await markUsed(edit.food.id)
  else if (entry.foodId && changedGrams && !otherFood) await noteCorrection(entry.foodId, grams)
}

export async function copyYesterday(date: string): Promise<number> {
  const prev = await entriesForDate(shiftDate(date, -1))
  const now = Date.now()
  const copies = prev.map(({ id: _id, ...e }, i) => ({ ...e, date, time: timeOfEntry(e), createdAt: now + i, pending: false }))
  await db.entries.bulkAdd(copies)
  return copies.length
}

/** Move several entries to another meal. Their times stay. */
export async function moveEntries(entries: Entry[], meal: Meal): Promise<void> {
  const mine = privateDb()
  await mine.transaction('rw', mine.entries, async () => {
    for (const e of entries) if (e.id) await mine.entries.update(e.id, { meal })
  })
}

/** Copy several entries to another day, as new entries of my own. Gives the new ids, for Undo. */
export async function copyEntries(entries: Entry[], date: string): Promise<string[]> {
  const now = Date.now()
  const copies = entries.map((e, k) => {
    const { id: _id, importKey: _k, importId: _i, imported: _m, updatedAt: _u, updatedBy: _b, pending: _p, ...rest } = e
    return { ...rest, date, createdAt: now + k }
  })
  return (await db.entries.bulkAdd(copies, { allKeys: true })) as string[]
}

/** Delete several entries. Gives a function that puts them all back exactly as they were. */
export async function deleteEntries(entries: Entry[]): Promise<() => Promise<void>> {
  await db.entries.bulkDelete(entries.flatMap((e) => (e.id ? [e.id] : [])))
  return async () => void (await db.entries.bulkPut(entries))
}

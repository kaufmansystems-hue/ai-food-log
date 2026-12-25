import { registerPlugin } from '@capacitor/core'
import { useEffect, useState } from 'react'
import { onLocalChange } from './changes.ts'
import { db, openProfileId, saveDevice, shared, type Entry, type HealthKind, type HealthLink } from './db.ts'
import { shiftDate, todayStr } from './dates.ts'
import { timeOfEntry } from './mealTimes.ts'
import { isApp } from './native.ts'
import { afterSync } from './sync.ts'

const BATCH = 100
const QUIET_MS = 2000
const LB_PER_KG = 2.20462

interface Record {
  id: string
  version: number
  name: string
  meal: string
  at: number
  offsetSeconds: number
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  sugar?: number
  sodium?: number
}

interface HealthPlugin {
  status(): Promise<{ state: HealthState; granted: HealthKind[] }>
  installApp(): Promise<void>
  connect(o: { kinds: HealthKind[] }): Promise<{ granted: HealthKind[] }>
  write(o: { entries: Record[] }): Promise<void>
  remove(o: { ids: string[] }): Promise<void>
  removeAll(): Promise<void>
  disconnect(): Promise<void>
  read(o: { from: number; to: number }): Promise<HealthReading>
  /** Only in app files from number 4 on. */
  readWeights(o: { from: number; to: number }): Promise<{ weights: { kg: number; at: number }[] }>
}

export type HealthState = 'available' | 'needs_app' | 'unavailable'

/** Weight and calories burned are only ever held here on the screen. They are never saved or synced. */
export interface HealthReading {
  weightKg?: number
  weighedAt?: number
  burned?: number
}

const HC = registerPlugin<HealthPlugin>('HealthConnect')

export const healthStatus = (): Promise<{ state: HealthState; granted: HealthKind[] }> => HC.status()
export const installHealthApp = (): Promise<void> => HC.installApp()

export const healthLink = async (): Promise<HealthLink | undefined> => (await shared.device.get('main'))?.health

const saveLink = (health: HealthLink | undefined): Promise<void> => saveDevice({ health })

const clockTime = (e: Entry): number => new Date(`${e.date}T${timeOfEntry(e)}:00`).getTime()

function recordOf(e: Entry): Record {
  const at = clockTime(e)
  return {
    id: `entry-${e.id}`,
    version: e.updatedAt ?? e.createdAt,
    name: e.name,
    meal: e.meal,
    at,
    offsetSeconds: -new Date(at).getTimezoneOffset() * 60,
    calories: e.calories,
    protein: e.protein,
    carbs: e.carbs,
    fat: e.fat,
    ...(e.fiber !== undefined && { fiber: e.fiber }),
    ...(e.sugar !== undefined && { sugar: e.sugar }),
    ...(e.sodium !== undefined && { sodium: e.sodium }),
  }
}

/** Make Health Connect match the owner's diary: send what is new or changed, and remove what has gone. */
async function matchDiary(link: HealthLink): Promise<void> {
  const sent = new Map((await shared.healthSent.toArray()).map((s) => [s.entryId, s.version]))
  const entries = (await db.entries.toArray()).filter((e) => !e.pending)
  // Imported history isn't sent by itself: only "Send the last 30 days" sends it.
  const wanted = entries.filter((e) => (e.imported ? !!link.importedSince && e.date >= link.importedSince : e.date >= link.since) || sent.has(e.id!))
  const keep = new Set(wanted.map((e) => e.id!))
  const changed = wanted.filter((e) => sent.get(e.id!) !== recordOf(e).version)
  for (let i = 0; i < changed.length; i += BATCH) {
    const batch = changed.slice(i, i + BATCH)
    await HC.write({ entries: batch.map(recordOf) })
    await shared.healthSent.bulkPut(batch.map((e) => ({ entryId: e.id!, version: recordOf(e).version })))
  }
  const gone = [...sent.keys()].filter((id) => !keep.has(id))
  for (let i = 0; i < gone.length; i += BATCH) {
    const batch = gone.slice(i, i + BATCH)
    await HC.remove({ ids: batch.map((id) => `entry-${id}`) })
    await shared.healthSent.bulkDelete(batch)
  }
}

let running: Promise<void> | undefined
let again = false

/** Only the phone owner's diary goes to Health Connect, and only while that person is open on this phone. */
export function syncHealth(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  const round = async (): Promise<void> => {
    do {
      again = false
      const link = await healthLink()
      if (!isApp() || !link || link.ownerId !== openProfileId()) return
      if (link.share.includes('food')) {
        const { granted } = await HC.status()
        if (!granted.includes('food')) return
        await matchDiary(link)
      }
      const now = await healthLink()
      if (now) await saveLink({ ...now, lastSyncAt: Date.now() })
    } while (again)
  }
  running = round()
    .catch(() => undefined)
    .finally(() => (running = undefined))
  return running
}

let timer: number | undefined
const syncSoon = (): void => {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void syncHealth(), QUIET_MS)
}

let started = false

export function startHealth(): void {
  if (!isApp()) return
  void syncHealth()
  if (started) return
  started = true
  onLocalChange(syncSoon)
  afterSync(syncSoon)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncSoon()
  })
}

/** Ask Android for the chosen kinds. Saves the link if at least one was allowed. Gives back what was. */
export async function connectHealth(ownerId: string, kinds: HealthKind[]): Promise<HealthKind[]> {
  const { granted } = await HC.connect({ kinds })
  const share = kinds.filter((k) => granted.includes(k))
  if (share.length) {
    await saveLink({ ownerId, share, since: todayStr(), weightUnit: 'lb' })
    await syncHealth()
  }
  return share
}

/** Change what is shared. Anything newly chosen needs Android's OK first. */
export async function chooseShare(link: HealthLink, kinds: HealthKind[]): Promise<HealthKind[]> {
  const { granted: before } = await HC.status()
  const missing = kinds.filter((k) => !before.includes(k))
  const granted = missing.length ? (await HC.connect({ kinds })).granted : before
  const share = kinds.filter((k) => granted.includes(k))
  await saveLink({ ...link, share })
  await syncHealth()
  return share
}

export const setHealthOptions = async (patch: Partial<HealthLink>): Promise<void> => {
  const link = await healthLink()
  if (link) await saveLink({ ...link, ...patch })
}

/** Also send the last 30 days. Entries already sent are left alone, so nothing is doubled. */
export async function sendLastMonth(): Promise<void> {
  const link = await healthLink()
  const since = shiftDate(todayStr(), -30)
  if (!link) return
  await saveLink({ ...link, since: since < link.since ? since : link.since, importedSince: since })
  await syncHealth()
}

/** Stop using Health Connect on this phone, keeping or removing what this app wrote. */
export async function disconnectHealth(removeWritten: boolean): Promise<void> {
  if (removeWritten) await HC.removeAll()
  await HC.disconnect()
  await shared.healthSent.clear()
  await saveLink(undefined)
}

/** The phone no longer belongs to the family, so what the app wrote goes too. */
export async function forgetHealth(): Promise<void> {
  if (!isApp() || !(await healthLink())) return
  await disconnectHealth(true).catch(() => undefined)
}

/** The owner signed out here: stop, and leave what is in Health Connect alone. */
export async function ownerLeft(id: string): Promise<void> {
  const link = await healthLink()
  if (!isApp() || link?.ownerId !== id) return
  await disconnectHealth(false).catch(() => undefined)
}

export const showWeight = (kg: number, unit: HealthLink['weightUnit']): string => (unit === 'kg' ? `${kg.toFixed(1)} kg` : `${(kg * LB_PER_KG).toFixed(1)} lb`)

export interface HealthToday extends HealthReading {
  unit: HealthLink['weightUnit']
  countBurned: boolean
}

/** Weight and calories burned for Today. Only for the phone's owner, and only in the app. */
export function useHealthToday(active: boolean): HealthToday | null {
  const [today, setToday] = useState<HealthToday | null>(null)
  useEffect(() => {
    if (!active || !isApp()) {
      setToday(null)
      return
    }
    let stopped = false
    const load = async () => {
      const link = await healthLink()
      if (!link || link.ownerId !== openProfileId()) {
        if (!stopped) setToday(null)
        return
      }
      const from = new Date()
      from.setHours(0, 0, 0, 0)
      const reading = await HC.read({ from: from.getTime(), to: Date.now() }).catch((): HealthReading => ({}))
      const shown: HealthReading = { ...(link.share.includes('weight') && { weightKg: reading.weightKg, weighedAt: reading.weighedAt }), ...(link.share.includes('burned') && { burned: reading.burned }) }
      if (!stopped) setToday({ ...shown, unit: link.weightUnit, countBurned: !!link.countBurned })
    }
    void load()
    const onShow = () => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onShow)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [active])
  return today
}

/** Why there's no weight chart here, in plain words; undefined when there is one. */
export type WeightProblem = 'not_app' | 'not_owner' | 'not_shared' | 'needs_update' | 'none'

/**
 * Weight readings for the Progress chart, held on this screen only: never saved, synced or backed up.
 * Only for the phone's owner, in the app, when weight is shared.
 */
export async function weightHistory(from: number, to: number): Promise<{ points: { at: number; kg: number }[]; unit: HealthLink['weightUnit'] } | { problem: WeightProblem }> {
  if (!isApp()) return { problem: 'not_app' }
  const link = await healthLink()
  if (!link || link.ownerId !== openProfileId()) return { problem: 'not_owner' }
  if (!link.share.includes('weight')) return { problem: 'not_shared' }
  try {
    const { weights } = await HC.readWeights({ from, to })
    if (!weights.length) return { problem: 'none' }
    return { points: weights.map((w) => ({ at: w.at, kg: w.kg })), unit: link.weightUnit }
  } catch {
    // App files before number 4 don't have this yet.
    return { problem: 'needs_update' }
  }
}

/*
 * Who is signed in on this device. People sign in with Google once per device; the Worker checks it and gives this
 * device its own login, which stays signed in. One person at a time.
 * After signing in, a person is in one family (they create one, join one with a code, or claim their old PIN profile,
 * which brings their old diary and puts them in the old family). Their private data lives in its own local database.
 */
import Dexie from 'dexie'
import { useSyncExternalStore } from 'react'
import { WorkerError, workerFetch } from './ai.ts'
import { fromSync } from './changes.ts'
import { clearProfile, closeProfile, getSettings, openProfile, openProfileId, privateDb, saveDevice, shared, type Device, type HealthCoach, type Person } from './db.ts'
import { googleWebSignOut, guessDeviceName, nativeGoogleSignOut } from './google.ts'
import { forgetHealth, ownerLeft, startHealth } from './health.ts'
import { removeUnusedSearchResults } from './myFoods.ts'
import { isApp } from './native.ts'
import { startSync, stopSync, syncNow, whenAccessLost } from './sync.ts'

/** Which screen the app starts on. */
export type Gate = 'loading' | 'signin' | 'family' | 'open'

let gate: Gate = 'loading'
const listeners = new Set<() => void>()
const setGate = (next: Gate): void => {
  gate = next
  listeners.forEach((run) => run())
}
export const useGate = (): Gate =>
  useSyncExternalStore(
    (changed) => {
      listeners.add(changed)
      return () => listeners.delete(changed)
    },
    () => gate,
  )

export const device = async (): Promise<Device | undefined> => shared.device.get('main')

export { guessDeviceName }

/** Time to sign in. In the app: its own sign-in screen. On the website: the landing page, with its sign-in open. */
function toSignIn(): void {
  if (isApp()) {
    setGate('signin')
    return
  }
  setGate('loading')
  location.replace('/landing.html#signin')
}

/** What the Worker says about me. */
export interface Me {
  user: { name: string; email: string }
  /** where my private data lives */
  scope: string
  family: null | { id: string; name: string; isOwner: boolean; code?: string; members: Person[] }
  /** old PIN profiles nobody has claimed yet */
  oldProfiles: number
  /** my health coach, and how many people I coach. Missing from an older Worker. */
  coach?: HealthCoach | null
  clients?: number
}

async function enter(id: string): Promise<void> {
  openProfile(id)
  // Each person has their own meal times, so load them before their screens open.
  await getSettings()
  await saveDevice({ profileId: id, opened: [id] })
  setGate('open')
  startSync()
  startHealth()
  void tidyOnce()
}

/** Once per device: remove the search results earlier versions saved although nobody used them (the owner's OK, Nov 2026). */
async function tidyOnce(): Promise<void> {
  if ((await device())?.searchLeftoversRemoved) return
  try {
    await removeUnusedSearchResults()
    await saveDevice({ searchLeftoversRemoved: Date.now() })
  } catch {
    // Try again next time the app opens.
  }
}

/** The family's foods and recipes leave this device: another family's, or nobody's now. */
async function clearFamilyFoods(): Promise<void> {
  await shared.transaction('rw', [shared.foods, shared.recipes, shared.outbox], async () => {
    fromSync()
    await Promise.all([shared.foods.clear(), shared.recipes.clear(), shared.outbox.clear()])
  })
  const d = await device()
  await saveDevice({ cursors: { ...d?.cursors, shared: 0 } })
}

/** The screens go first, so nothing is left reading a person's data as it closes. */
async function leaveScreens(): Promise<void> {
  setGate('loading')
  await new Promise((done) => setTimeout(done))
}

/** What to keep on this device about coaching. */
export const coachingOf = (me: Pick<Me, 'coach' | 'clients'>): Pick<Device, 'healthCoach' | 'clients'> => ({ healthCoach: me.coach ?? undefined, clients: me.clients ?? 0 })

/** Take what the Worker says about me, and go where I belong: my own data, or choosing a family. */
export async function applyMe(me: Me): Promise<void> {
  // An answer that isn't about a signed-in person changes nothing.
  if (!me || typeof me.scope !== 'string' || !me.scope || !me.user) throw new WorkerError("The Worker's answer didn't make sense", 502, 'bad_reply')
  const before = await device()
  if (me.family && before?.family && before.family.id !== me.family.id) await clearFamilyFoods()
  // A phone from the old app that ends up in a new family, not the old one: the old family's foods aren't theirs.
  if (me.family && !before?.family && me.family.id !== 'legacy' && ((await shared.foods.count()) || (await shared.recipes.count()))) await clearFamilyFoods()
  if (!me.family && before?.family) await clearFamilyFoods()
  await saveDevice({
    account: me.user,
    family: me.family ? { id: me.family.id, name: me.family.name, isOwner: me.family.isOwner, code: me.family.code } : undefined,
    people: me.family?.members ?? [],
    oldProfiles: me.oldProfiles,
    ...coachingOf(me),
  })
  if (!me.family) {
    if (openProfileId()) {
      await leaveScreens()
      stopSync()
      closeProfile()
    }
    setGate('family')
    return
  }
  if (openProfileId() !== me.scope) {
    if (openProfileId()) {
      await leaveScreens()
      closeProfile()
    }
    await enter(me.scope)
  }
}

/** Ask the Worker about me again, such as after being removed from a family. */
export async function refreshMe(): Promise<Me | undefined> {
  // Nobody signed in with Google here (such as a test copy): nothing to ask.
  if ((await device())?.signedIn !== 'google') return undefined
  const me = await workerFetch<Me>('/me')
  await applyMe(me)
  return me
}

/** The Worker says this device's login has gone, or I'm no longer in the family. Nothing private is wiped. */
async function lostAccess(code: string): Promise<void> {
  if (code === 'no_family' || code === 'locked') {
    await refreshMe().catch(() => undefined)
    return
  }
  if (code === 'removed') {
    await forgetEverything()
    return
  }
  // Signed out elsewhere, or the login is no longer known: sign in again. Changes waiting here stay here.
  await leaveScreens()
  stopSync()
  closeProfile()
  await saveDevice({ token: undefined, signedIn: undefined })
  toSignIn()
}

/** A device removed back in the old PIN app forgets all of it: every person, the shared foods, and its sign-in. */
export async function forgetEverything(): Promise<void> {
  await forgetHealth()
  await leaveScreens()
  closeProfile()
  const names = await Dexie.getDatabaseNames()
  await Promise.all(names.filter((n) => n.startsWith('food-log-profile-')).map((n) => Dexie.delete(n)))
  await shared.transaction('rw', [shared.foods, shared.recipes, shared.outbox, shared.device, shared.healthSent], async () => {
    fromSync()
    await Promise.all([shared.foods.clear(), shared.recipes.clear(), shared.outbox.clear(), shared.device.clear(), shared.healthSent.clear()])
  })
  toSignIn()
}

/** Decide where the app starts. */
export async function startSession(): Promise<void> {
  whenAccessLost(lostAccess)
  const test = import.meta.env.VITE_TEST_PROFILE
  if (test) {
    openProfile(test)
    setGate('open')
    void tidyOnce()
    return
  }
  if (import.meta.env.MODE === 'test') (window as unknown as { __testGoogleSignIn: typeof signInWithGoogle }).__testGoogleSignIn = signInWithGoogle
  let d = await device()
  // From the old PIN app: its login no longer works, but it proves this device was in the old family, for claiming.
  if (d?.token && d.signedIn !== 'google') {
    await saveDevice({ oldToken: d.token, token: undefined })
    d = await device()
  }
  if (!d?.token) {
    // On the website, someone not signed in sees the landing page, where they sign in. An old ?signin link opens it there.
    if (!isApp()) {
      location.replace(new URLSearchParams(location.search).has('signin') ? '/landing.html#signin' : '/landing.html')
      return
    }
    setGate('signin')
    return
  }
  // Signed in before: open my data straight away, even offline, and check with the Worker in the background.
  if (d.profileId && d.family) {
    await enter(d.profileId)
    void refreshMe().catch(() => undefined)
    return
  }
  try {
    await refreshMe()
  } catch (e) {
    if (e instanceof WorkerError && (e.code === 'not_signed_in' || e.status === 401)) await lostAccess('not_signed_in')
    else setGate('family')
  }
}

/** Hand Google's sign-in to the Worker. It checks it with Google and gives this device its own login. */
export async function signInWithGoogle(idToken: string): Promise<void> {
  const r = await workerFetch<Me & { token: string }>('/auth/google', { idToken, deviceName: guessDeviceName() })
  await saveDevice({ token: r.token, signedIn: 'google' })
  await applyMe(r)
}

export async function createFamily(name: string): Promise<void> {
  await applyMe(await workerFetch<Me>('/family/create', { name }))
}

export async function joinFamily(code: string): Promise<void> {
  await applyMe(await workerFetch<Me>('/family/join', { code }))
}

export interface OldProfile {
  id: string
  name: string
  isMain: boolean
}

/** The old PIN profiles not claimed yet. Proof of the old family: this device's old login, or else the old family code. */
export async function oldProfiles(code?: string): Promise<OldProfile[]> {
  const d = await device()
  return (await workerFetch<{ profiles: OldProfile[] }>('/old/profiles', { oldToken: d?.oldToken, code })).profiles
}

export const hasOldLogin = async (): Promise<boolean> => !!(await device())?.oldToken

/** With the old PIN, once: the old profile becomes mine, with all its data, and I'm in the old family. */
export async function claimOldProfile(profileId: string, pin: string, code?: string): Promise<void> {
  const d = await device()
  await applyMe(await workerFetch<Me>('/old/claim', { profileId, pin, oldToken: d?.oldToken, code }))
}

/** The owner makes a new join code. The old one stops working. */
export async function newJoinCode(): Promise<string> {
  const { code } = await workerFetch<{ code: string }>('/family/code', {})
  const d = await device()
  if (d?.family) await saveDevice({ family: { ...d.family, code } })
  return code
}

export async function removeMember(userId: string): Promise<void> {
  await applyMe(await workerFetch<Me>('/family/remove', { userId }))
}

/** Leave the family. My own data stays mine; the family's foods leave this device. */
export async function leaveFamily(): Promise<boolean> {
  await syncNow()
  if ((await privateDb().outbox.count()) + (await shared.outbox.count())) return false
  await applyMe(await workerFetch<Me>('/family/leave', {}))
  return true
}

/** Send what is waiting, then sign out: this device forgets the person's data. False if something couldn't be sent. */
export async function signOut(): Promise<boolean> {
  const id = openProfileId()
  if (id) {
    await syncNow()
    const waiting = (await privateDb().outbox.count()) + (await shared.outbox.count())
    if (waiting) return false
  }
  try {
    await workerFetch('/auth/signout', {})
  } catch (e) {
    if (!(e instanceof WorkerError) || e.status === 0) return false
  }
  await leaveScreens()
  stopSync()
  if (id) {
    await ownerLeft(id)
    closeProfile()
    await clearProfile(id)
  }
  await clearFamilyFoods()
  googleWebSignOut()
  await nativeGoogleSignOut()
  const { lastBackupAt, backupSnoozedAt, workerUrl, oldToken, health } = (await device()) ?? {}
  await shared.device.put({ id: 'main', lastBackupAt, backupSnoozedAt, workerUrl, oldToken, health })
  toSignIn()
  return true
}

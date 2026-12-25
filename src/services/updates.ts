import { registerPlugin } from '@capacitor/core'
import { isApp } from './native.ts'

/*
 * Two kinds of update, neither of which touches my food log:
 * - Quiet: new screens download in the background and start the next time the app opens.
 *   If new screens fail to start, the phone goes back to the working ones by itself.
 * - Full: a new app file. It needs Android's installer, so the app asks first.
 */
const SITE = import.meta.env.VITE_UPDATE_SITE || 'https://ai-food-log.pages.dev'
const FEED = `${SITE}/app/latest.json`

/** The Android app file, from the same feed the app's own updates use. */
export async function androidAppLink(): Promise<string> {
  try {
    const feed = (await (await fetch(FEED, { cache: 'no-store' })).json()) as { apk?: string }
    if (feed.apk) return `${SITE}${feed.apk}`
  } catch {
    // The usual place, when the feed can't be read.
  }
  return `${SITE}/app/food-log.apk`
}

/** Published beside the website by scripts/prepare-site.mjs. */
export interface UpdateFeed {
  /** The screens' version, and the oldest app file able to run them. */
  webVersion: string
  minNative: number
  bundle: string
  /** Fingerprint of the screens' file. The phone refuses a download that doesn't match. */
  checksum: string
  /** The newest app file. */
  nativeVersion: number
  nativeName: string
  apk: string
  notes: string
}

export interface FullUpdate {
  name: string
  notes: string
  url: string
  number: number
}

export const appVersion = __APP_VERSION__

const parts = (v: string): number[] => v.split('.').map((n) => Number(n) || 0)

/** True when version a is newer than b. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  }
  return false
}

async function readJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}

const readFeed = (): Promise<UpdateFeed | null> => readJson<UpdateFeed>(FEED)

/** The app file really on this phone. New screens can't know this for themselves: they may be newer than the file. */
export async function installedNumber(): Promise<number> {
  const { App } = await import('@capacitor/app')
  return Number((await App.getInfo()).build) || __NATIVE_VERSION__
}

/** Is there a newer app file than the one on this phone? */
export async function findFullUpdate(): Promise<FullUpdate | null> {
  if (!isApp()) return null
  const [installed, feed] = await Promise.all([installedNumber(), readFeed()])
  const fromFeed: FullUpdate | null = feed ? { name: `Food Log ${feed.nativeName}`, notes: feed.notes, url: `${SITE}${feed.apk}`, number: feed.nativeVersion } : null
  return fromFeed && fromFeed.number > installed ? fromFeed : null
}

interface Installer {
  install(options: { url: string }): Promise<{ needsPermission: boolean }>
  addListener(event: 'progress', run: (p: { percent: number }) => void): Promise<{ remove: () => Promise<void> }>
}
const Installer = registerPlugin<Installer>('AppInstaller')

/** Download the new app file and open Android's installer. True if Android first needs a one-time OK. */
export async function installFullUpdate(update: FullUpdate, onProgress: (percent: number) => void): Promise<boolean> {
  const listener = await Installer.addListener('progress', ({ percent }) => onProgress(percent))
  try {
    return (await Installer.install({ url: update.url })).needsPermission
  } finally {
    void listener.remove()
  }
}

/** Fetch new screens if there are any. They start next time the app opens. True if some are ready. */
export async function fetchQuietUpdate(): Promise<boolean> {
  if (!isApp()) return false
  const feed = await readFeed()
  if (!feed || !isNewer(feed.webVersion, appVersion) || (await installedNumber()) < feed.minNative) return false
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
  const { bundles } = await CapacitorUpdater.list()
  const ready = bundles.find((b) => b.version === feed.webVersion && b.status === 'success')
  const bundle = ready ?? (await CapacitorUpdater.download({ url: `${SITE}${feed.bundle}`, version: feed.webVersion, checksum: feed.checksum }))
  await CapacitorUpdater.next({ id: bundle.id })
  return true
}

/** Runs each time the app opens. Saying "these screens work" must happen first, or the phone rolls them back. */
export async function startUpdates(): Promise<void> {
  if (!isApp()) return
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
  await CapacitorUpdater.notifyAppReady()
  // Never compete with the app opening, and a failed check simply leaves the working version in place.
  window.setTimeout(() => void fetchQuietUpdate().catch(() => undefined), 5000)
}

export type UpdateCheck = { kind: 'current' } | { kind: 'quiet' } | { kind: 'full'; update: FullUpdate } | { kind: 'failed' }

/** The Check for updates button. */
export async function checkForUpdates(): Promise<UpdateCheck> {
  if (!navigator.onLine) return { kind: 'failed' }
  if (!isApp()) {
    const registration = await navigator.serviceWorker?.getRegistration()
    await registration?.update().catch(() => undefined)
    return { kind: 'current' }
  }
  try {
    const update = await findFullUpdate()
    if (update) return { kind: 'full', update }
    if (await fetchQuietUpdate()) return { kind: 'quiet' }
    return (await readFeed()) ? { kind: 'current' } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}

/*
 * Getting a Google sign-in (an ID token) to hand to the Worker, which checks it with Google.
 * On the website: Google's own "Sign in with Google" button. In the Android app: the phone's account picker
 * (the GoogleSignIn plugin, in app files from number 5 on). Older app files fall back politely: they ask to update.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'
import { workerFetch } from './ai.ts'
import { saveDevice, shared } from './db.ts'
import { isApp } from './native.ts'

interface GoogleSignInPlugin {
  /** Shows the phone's Google account picker. `clientId` is the website's Google client ID, which Google needs here too. */
  signIn(o: { clientId: string }): Promise<{ idToken: string }>
  /** Forgets which account was picked, so the picker shows again next time. */
  signOut(): Promise<void>
}

const Native = registerPlugin<GoogleSignInPlugin>('GoogleSignIn')

/** Does this app file have the account picker? */
export const hasNativeGoogle = (): boolean => isApp() && Capacitor.isPluginAvailable('GoogleSignIn')

interface AuthConfig {
  clientId: string | null
  /** can new families be started? */
  newFamilies?: boolean
}

let config: AuthConfig | undefined
const authConfig = async (): Promise<AuthConfig> => (config ??= await workerFetch<AuthConfig>('/auth/config'))

/** The Google client ID, from the Worker (it isn't a secret). Null when Google sign-in isn't set up yet. */
export async function googleClientId(): Promise<string | null> {
  return (await authConfig()).clientId
}

/** Can new families be started? No, unless the Worker says so. */
export const newFamiliesOpen = async (): Promise<boolean> => (await authConfig().catch(() => undefined))?.newFamilies === true

/** In the app: the phone's account picker. Gives Google's ID token, or throws "cancelled". */
export async function nativeGoogleToken(): Promise<string> {
  const id = await googleClientId()
  if (!id) throw new Error('not_set_up')
  try {
    return (await Native.signIn({ clientId: id })).idToken
  } catch (e) {
    const text = String((e as Error)?.message ?? e)
    throw new Error(/cancel/i.test(text) ? 'cancelled' : text)
  }
}

export async function nativeGoogleSignOut(): Promise<void> {
  if (hasNativeGoogle()) await Native.signOut().catch(() => undefined)
}

interface GsiWindow {
  google?: {
    accounts: {
      id: {
        initialize(o: { client_id: string; callback: (r: { credential: string }) => void; auto_select?: boolean; ux_mode?: 'popup' }): void
        renderButton(el: HTMLElement, o: Record<string, unknown>): void
        disableAutoSelect(): void
      }
    }
  }
}

let script: Promise<void> | undefined
function loadGsi(): Promise<void> {
  script ??= new Promise((done, failed) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => done()
    s.onerror = () => {
      script = undefined
      failed(new Error('unreachable'))
    }
    document.head.append(s)
  })
  return script
}

/** On the website: draw Google's own button in this box. Its sign-in arrives in `onToken`. */
export async function showGoogleButton(box: HTMLElement, onToken: (idToken: string) => void): Promise<void> {
  const id = await googleClientId()
  if (!id) throw new Error('not_set_up')
  await loadGsi()
  const g = (window as unknown as GsiWindow).google!.accounts.id
  g.initialize({ client_id: id, callback: (r) => onToken(r.credential), ux_mode: 'popup' })
  g.renderButton(box, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', width: Math.min(320, box.clientWidth || 320) })
}

/** A name for this device, shown in the list of places someone is signed in. */
export function guessDeviceName(): string {
  if (isApp()) return 'Android phone'
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const system = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'computer'
  return `${browser} on ${system}`
}

/**
 * On the landing page: hand Google's sign-in to the Worker and keep this device's login, then the app opens.
 * A login from the old PIN app is kept as proof for moving the old profile, and nothing saved here is touched.
 */
export async function keepGoogleLogin(idToken: string): Promise<void> {
  const r = await workerFetch<{ token: string }>('/auth/google', { idToken, deviceName: guessDeviceName() })
  if (typeof r?.token !== 'string' || !r.token) throw new Error("The Worker's answer didn't make sense")
  const d = await shared.device.get('main')
  const oldToken = d?.token && d.signedIn !== 'google' ? d.token : d?.oldToken
  await saveDevice({ token: r.token, signedIn: 'google', oldToken })
}

export function googleWebSignOut(): void {
  ;(window as unknown as GsiWindow).google?.accounts.id.disableAutoSelect()
}

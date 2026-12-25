/**
 * My Etekcity ESF-551 bathroom scale over Bluetooth, without the maker's app or account.
 * The phone part (ScalePlugin.kt, from app file 6 on) only finds the scale and passes on its messages; reading them is
 * done here, so a fix never needs a new app file. The website and older app files don't have it, and just type weights in.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { isApp } from './native.ts'
import { readFrame, type ScaleReading } from './scaleFrame.ts'

export type PhoneState = 'looking' | 'connecting' | 'connected' | 'failed' | 'stopped'
interface ScalePlugin {
  start(): Promise<void>
  stop(): Promise<void>
  addListener(event: 'state', run: (e: { state: PhoneState }) => void): Promise<PluginListenerHandle>
  addListener(event: 'frame', run: (e: { hex: string }) => void): Promise<PluginListenerHandle>
}

const real = registerPlugin<ScalePlugin>('BodyScale')

/** Tests put a pretend scale here, so its screens can be checked in a browser. */
const pretend = (): ScalePlugin | undefined => (globalThis as { __testScale?: ScalePlugin }).__testScale

export const scaleInApp = (): boolean => !!pretend() || (isApp() && Capacitor.isPluginAvailable('BodyScale'))
/** In the app, but an app file from before the scale. */
export const scaleNeedsUpdate = (): boolean => isApp() && !scaleInApp()

const WHY: Record<string, string> = {
  denied: 'Food Log needs your OK to use Bluetooth. In your phone\'s Settings, allow "Nearby devices" (on older phones, "Location") for Food Log, then try again.',
  bluetooth_off: 'Bluetooth is off. Turn it on, then try again.',
  location_off: "This phone's Android version only finds Bluetooth scales while Location is on. Turn it on, then try again.",
  no_bluetooth: "This phone can't connect to Bluetooth scales.",
}
const problemWords = (e: unknown): string => WHY[(e as { code?: string })?.code ?? ''] ?? "Couldn't start Bluetooth. Turn Bluetooth off and on, then try again."

/** One at a time, so stopping an old try can never stop the new one. */
let turn: Promise<unknown> = Promise.resolve()
const inTurn = (job: () => Promise<void>): void => {
  turn = turn.then(job).catch(() => undefined)
}

interface Listener {
  state: (s: PhoneState) => void
  reading: (r: ScaleReading) => void
  /** Bluetooth couldn't start; says why in plain words */
  failed: (why: string) => void
}

/** Look for the scale and pass on what it says. Gives back the way to stop. */
export function listenToScale(on: Listener): () => void {
  const plugin = pretend() ?? real
  const handles: PluginListenerHandle[] = []
  let over = false
  inTurn(async () => {
    if (over) return
    try {
      handles.push(
        await plugin.addListener('state', ({ state }) => {
          if (!over) on.state(state)
        }),
      )
      handles.push(
        await plugin.addListener('frame', ({ hex }) => {
          const r = readFrame(hex)
          if (r && !over) on.reading(r)
        }),
      )
      await plugin.start()
    } catch (e) {
      if (!over) on.failed(problemWords(e))
    }
  })
  return () => {
    if (over) return
    over = true
    inTurn(async () => {
      await plugin.stop().catch(() => undefined)
      await Promise.all(handles.map((h) => h.remove()))
    })
  }
}

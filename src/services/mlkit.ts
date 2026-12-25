/**
 * Google's ML Kit barcode scanner, for app files that include the @capacitor-mlkit/barcode-scanning plugin
 * (from app file 4 on). It reads small, curved and shiny barcodes much better, and gives exact corners for the frame.
 * Older app files, the website, and phones where it can't start all use the web scanner instead, automatically.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { Pt } from './scanFrame.ts'
import { mlkitCandidates } from './mlkitFrame.ts'

interface Barcode {
  rawValue?: string
  displayValue?: string
  cornerPoints?: [number, number][]
}
interface MlKitPlugin {
  isSupported(): Promise<{ supported: boolean }>
  requestPermissions(): Promise<{ camera: string }>
  startScan(o: { formats?: string[] }): Promise<void>
  stopScan(): Promise<void>
  addListener(event: 'barcodesScanned', run: (e: { barcodes: Barcode[] }) => void): Promise<PluginListenerHandle>
  removeAllListeners(): Promise<void>
}

const realMLKit = registerPlugin<MlKitPlugin>('BarcodeScanner')

/** Tests put a pretend ML Kit here, so the ML Kit screen can be checked in a browser. */
const pretend = (): MlKitPlugin | undefined => (globalThis as { __testMlKit?: MlKitPlugin }).__testMlKit
const plugin = (): MlKitPlugin => pretend() ?? realMLKit

/** Lets a test turn ML Kit off, to prove the web scanner takes over. */
const OFF_FLAG = 'food-log-no-mlkit'

const switchedOff = (): boolean => {
  try {
    return localStorage.getItem(OFF_FLAG) === '1'
  } catch {
    return false
  }
}

/** True only in an app file that has the ML Kit plugin. */
export const mlkitInApp = (): boolean => !switchedOff() && (!!pretend() || (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('BarcodeScanner')))

/** The camera picture shows behind the app while ML Kit scans, so the screen is see-through for that time. */
export const SEE_THROUGH = 'mlkit-scanning'

/** Back to normal: the app is solid again. Safe to call more than once. */
export const endSeeThrough = (): void => document.documentElement.classList.remove(SEE_THROUGH)

/**
 * Scan with ML Kit. Each barcode comes with the ways its corners could sit on the screen (see mlkitFrame.ts),
 * in CSS pixels from the top left of the screen. Throws if ML Kit can't start, so the caller can fall back to the web scanner.
 */
export async function startMlKit(onCode: (code: string, candidates: Pt[][]) => void): Promise<() => void> {
  const MLKit = plugin()
  if (!(await MLKit.isSupported()).supported) throw new Error('ML Kit not supported here')
  if ((await MLKit.requestPermissions()).camera !== 'granted') throw new Error('No camera permission')
  document.documentElement.classList.add(SEE_THROUGH)
  try {
    await MLKit.addListener('barcodesScanned', ({ barcodes }) => {
      const b = barcodes[0]
      const code = b?.rawValue ?? b?.displayValue
      if (!code) return
      const points = (b.cornerPoints ?? []).map(([x, y]) => ({ x, y }))
      onCode(code, mlkitCandidates(points, { w: window.innerWidth, h: window.innerHeight }, window.devicePixelRatio || 1))
    })
    await MLKit.startScan({ formats: ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128'] })
  } catch (e) {
    endSeeThrough()
    void MLKit.removeAllListeners().catch(() => undefined)
    throw e
  }
  return () => {
    endSeeThrough()
    void MLKit.removeAllListeners().catch(() => undefined)
    void MLKit.stopScan().catch(() => undefined)
  }
}

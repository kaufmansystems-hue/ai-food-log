/**
 * Google's document scanner, for app files that have it (from app file 4 on). It finds a label's edges, crops,
 * straightens and cleans up the photo. Everywhere else, or if it can't start, the normal camera or gallery is used.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'

export interface DocScanner {
  isGoogleDocumentScannerModuleAvailable(): Promise<{ available: boolean }>
  installGoogleDocumentScannerModule(): Promise<void>
  scanDocument(o: { galleryImportAllowed: boolean; pageLimit: number; resultFormats: 'JPEG'; scannerMode: 'FULL' }): Promise<{ scannedImages?: string[] }>
}

const Scanner = registerPlugin<DocScanner>('DocumentScanner')

/** Lets a test turn the scanner off, as on a phone without Google Play. */
const OFF_FLAG = 'food-log-no-doc-scanner'

const switchedOff = (): boolean => {
  try {
    return localStorage.getItem(OFF_FLAG) === '1'
  } catch {
    return false
  }
}

export const docScannerInApp = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('DocumentScanner') && !switchedOff()

/** A photo, or 'cancelled' if I backed out, or null when the normal camera should take over. */
export async function scanLabelPhoto(scanner: DocScanner = Scanner): Promise<Blob | 'cancelled' | null> {
  try {
    // Open the scanner straight away. Google's "is it downloaded?" check often says no on phones where the
    // scanner works fine, so it isn't asked first. If the scanner really is missing, opening it fails, Google
    // is asked to download it for next time, and the normal camera is used now.
    const { scannedImages } = await scanner.scanDocument({ galleryImportAllowed: true, pageLimit: 1, resultFormats: 'JPEG', scannerMode: 'FULL' })
    const uri = scannedImages?.[0]
    if (!uri) return null
    return await (await fetch(Capacitor.convertFileSrc(uri))).blob()
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    if (/cancel/i.test(message)) return 'cancelled'
    void scanner.installGoogleDocumentScannerModule().catch(() => undefined)
    return null
  }
}

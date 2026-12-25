// Google's document scanner: the photo button opens it straight away, without first asking Google whether it's
// downloaded (that answer is often a wrong "no", which sent people to the file picker). A pretend scanner stands in.
import { scanLabelPhoto } from '../src/services/docScanner.ts'

let pass = 0, fail = 0
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; if (!ok) console.log('FAIL', name, extra) }

function pretend({ available = false, scan }) {
  const calls = { available: 0, install: 0, scan: 0 }
  return {
    calls,
    scanner: {
      isGoogleDocumentScannerModuleAvailable: async () => (calls.available++, { available }),
      installGoogleDocumentScannerModule: async () => { calls.install++ },
      scanDocument: async () => (calls.scan++, scan()),
    },
  }
}
const PHOTO = 'data:image/jpeg;base64,' + Buffer.from('pretend photo').toString('base64')

{
  // Google says "not downloaded", but the scanner works: it must still open.
  const p = pretend({ available: false, scan: () => ({ scannedImages: [PHOTO] }) })
  const got = await scanLabelPhoto(p.scanner)
  check('the scanner opens even when Google says it is not downloaded', p.calls.scan === 1, JSON.stringify(p.calls))
  check('its photo comes back', got instanceof Blob && (await got.text()) === 'pretend photo', String(got))
  check('no download is started when it worked', p.calls.install === 0)
}
{
  const p = pretend({ scan: () => { throw new Error('Scan cancelled or failed. Result code: 0') } })
  check('backing out of the scanner is a cancel, not the file picker', (await scanLabelPhoto(p.scanner)) === 'cancelled')
  check('and starts no download', p.calls.install === 0)
}
{
  const p = pretend({ scan: () => { throw new Error('Failed to start scan intent: Waiting for the module to be downloaded') } })
  check('a scanner that really is missing falls back to the normal camera', (await scanLabelPhoto(p.scanner)) === null)
  check('and asks Google to download it for next time', p.calls.install === 1)
}
{
  const p = pretend({ scan: () => ({ scannedImages: [] }) })
  check('a scan with no pages falls back to the normal camera', (await scanLabelPhoto(p.scanner)) === null)
}

console.log('RESULT', pass, 'passed', fail, 'failed')
process.exit(fail ? 1 : 0)

import { isApp } from './native.ts'

/** A download works in a browser. An app has no downloads, so it hands the file to the phone's Share screen. */
async function shareFromApp(name: string, text: string): Promise<boolean> {
  const [{ Directory, Encoding, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 })
  try {
    await Share.share({ title: name, files: [uri], dialogTitle: 'Save your backup' })
    return true
  } catch (e) {
    if (e instanceof Error && /cancel/i.test(e.message)) return false
    throw e
  }
}

/** Hand a text file to the person. False if they backed out of saving it. */
export async function saveTextFile(name: string, text: string, type: string): Promise<boolean> {
  if (isApp()) return shareFromApp(name, text)
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return true
}

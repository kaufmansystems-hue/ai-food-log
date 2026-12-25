// Run after `npm run build`, just before publishing the website.
// Adds the update files under /app: new screens as a zip, the app file, and the list the app checks.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { zipSync } from 'fflate'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const dist = 'dist'
const out = join(dist, 'app')
const APK = 'release/food-log.apk'

const files = {}
const walk = (folder) => {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name)
    if (path === out) continue
    if (statSync(path).isDirectory()) walk(path)
    else files[relative(dist, path).split(sep).join('/')] = readFileSync(path)
  }
}
walk(dist)
if (!files['index.html']) throw new Error('Run npm run build first')

mkdirSync(out, { recursive: true })
const bundle = `screens-${pkg.version}.zip`
const zip = zipSync(files, { level: 9 })
writeFileSync(join(out, bundle), zip)

if (!existsSync(APK)) throw new Error(`${APK} is missing, so the app file would vanish from the website`)
copyFileSync(APK, join(out, 'food-log.apk'))

writeFileSync(
  join(out, 'latest.json'),
  JSON.stringify(
    {
      webVersion: pkg.version,
      minNative: pkg.minNativeForScreens,
      bundle: `/app/${bundle}`,
      checksum: createHash('sha256').update(zip).digest('hex'),
      nativeVersion: pkg.nativeVersion,
      nativeName: pkg.nativeName,
      apk: '/app/food-log.apk',
      notes: readFileSync('whats-new.txt', 'utf8').trim(),
    },
    null,
    2,
  ),
)
console.log(`Prepared screens ${pkg.version} and app file ${pkg.nativeVersion}`)

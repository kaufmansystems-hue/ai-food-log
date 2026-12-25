// Runs the tests. `node tests/run.mjs` runs them all; `node tests/run.mjs a` runs one group, as GitHub does.
// Everything runs on made-up data with a pretend AI. No real keys are used or needed.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url)).replaceAll('\\', '/')
const REPO = resolve(HERE, '..').replaceAll('\\', '/')
const OUT = `${HERE}/.out`
const WINDOWS = process.platform === 'win32'
const CHROME_BIN = process.env.CHROME_BIN ?? (WINDOWS ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome')
const TEST_TIME_MS = 9 * 60_000

const GROUPS = {
  a: ['newlooksquare', 'match', 'worker', 'meals', 'fastingrules', 'coachrules', 'scalerules', 'scale', 'family', 'closed', 'speech', 'time', 'habit', 'log', 'mealedit', 'recipeedit', 'scan', 'sizes', 'select', 'nutrients', 'vitaminrules', 'vitamins', 'progress', 'amounts', 'barcode', 'scanner', 'docscanner', 'fill', 'usualrules', 'usualbrands', 'search', 'searchjump'],
  b: ['newlook', 'today', 'look', 'name', 'backup', 'stream', 'import', 'backups', 'fasting', 'guide', 'coach'],
  c: ['newlookcomputer', 'parts', 'desk', 'chat', 'chatplus', 'chatknows', 'chatamounts', 'sync', 'words', 'importsync', 'syncbadge', 'backupsui', 'fastsync', 'coachsync', 'landing', 'movesync', 'healthcoach', 'mealplan', 'route'],
}
/** The new-look test runs once for each size, so that no run is too long. */
const SIZE = { newlook: 'phone', newlooksquare: 'square', newlookcomputer: 'computer' }
const ARGS = { parts: ['1,2,3,4,5'] }
const FILES = { meals: 'meal-rules.out.mjs', fastingrules: 'fasting-rules.out.mjs', coachrules: 'coach-rules.out.mjs', vitaminrules: 'vitamin-rules.out.mjs', usualrules: 'usual-rules.out.mjs', scalerules: 'scale-rules.out.mjs', parts: 'parts-test.mjs', newlooksquare: 'newlook-test.mjs', newlookcomputer: 'newlook-test.mjs' }
/** Tests bundled first, which run from the output folder. */
const BUNDLED = ['meals', 'fastingrules', 'coachrules', 'usualrules', 'vitaminrules', 'scalerules']

const group = process.argv[2]
const all = Object.values(GROUPS).flat()
const names = !group ? all : GROUPS[group] ?? (all.includes(group) ? [group] : undefined)
if (!names) throw new Error(`No test group called ${group}`)

const env = { ...process.env, TEST_OUT: OUT, REPO, CHROME_BIN, WRANGLER_SEND_METRICS: 'false' }
const npx = (args, extra = {}) => execFileSync(WINDOWS ? 'npx.cmd' : 'npx', args, { cwd: REPO, env: { ...env, ...extra }, stdio: 'inherit', shell: WINDOWS })

/** Stray browsers and workers from a test must not get in the next one's way. */
function clearUp() {
  if (WINDOWS) spawnSync('powershell', ['-NoProfile', '-Command', 'foreach($p in 9355,9366,9367,9411,8799,9799,8801,9801,8809,9809,8810,9810,8811,9811){Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }}; exit 0'])
  else {
    spawnSync('pkill', ['-f', 'remote-debugging-port'])
    spawnSync('pkill', ['-f', 'workerd'])
    spawnSync('pkill', ['-f', 'wrangler'])
  }
}

function runTest(name) {
  const file = FILES[name] ?? `${name}-test.mjs`
  const log = `${OUT}/${name}.txt`
  return new Promise((done) => {
    const started = Date.now()
    const child = spawn(process.execPath, [join(BUNDLED.includes(name) ? OUT : HERE, file), ...(ARGS[name] ?? [])], { cwd: HERE, env: SIZE[name] ? { ...env, LOOK: SIZE[name] } : env, stdio: ['ignore', 'pipe', 'pipe'] })
    let text = ''
    child.stdout.on('data', (d) => (text += d))
    child.stderr.on('data', (d) => (text += d))
    const timer = setTimeout(() => child.kill(), TEST_TIME_MS)
    child.on('close', (code) => {
      clearTimeout(timer)
      writeFileSync(log, text)
      clearUp()
      const result = text.match(/(RESULT|WORKER|MEALS|MATCH) .*/g)?.at(-1) ?? 'no result line'
      const failed = text.split('\n').filter((l) => /^FAIL|^STOPPED/.test(l)).slice(0, 5)
      done({ name, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000), result, failed })
    })
  })
}

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
clearUp()

npx(['esbuild', 'worker/src/index.ts', '--bundle', '--format=esm', '--platform=neutral', `--outfile=${OUT}/worker-bundle.mjs`, '--log-level=warning'])
npx(['esbuild', 'tests/meal-rules.mjs', '--bundle', '--format=esm', '--platform=node', `--outfile=${OUT}/meal-rules.out.mjs`, '--log-level=warning'])
npx(['esbuild', 'tests/fasting-rules.mjs', '--bundle', '--format=esm', '--platform=node', `--outfile=${OUT}/fasting-rules.out.mjs`, '--log-level=warning'])
npx(['esbuild', 'tests/usual-rules.mjs', '--bundle', '--format=esm', '--platform=node', `--outfile=${OUT}/usual-rules.out.mjs`, '--log-level=warning'])
npx(['esbuild', 'tests/coach-rules.mjs', '--bundle', '--format=esm', '--platform=node', `--outfile=${OUT}/coach-rules.out.mjs`, '--log-level=warning'])
npx(['esbuild', 'tests/vitamin-rules.mjs', '--bundle', '--format=esm', '--platform=node', `--outfile=${OUT}/vitamin-rules.out.mjs`, '--log-level=warning'])
npx(['esbuild', 'tests/scale-rules.mjs', '--bundle', '--format=esm', '--platform=node', `--outfile=${OUT}/scale-rules.out.mjs`, '--log-level=warning'])
const servers = []
if (names.some((n) => !['match', 'worker', 'meals', 'fastingrules', 'coachrules', 'vitaminrules', 'scalerules', 'family', 'closed', 'speech', 'backups'].includes(n))) {
  npx(['vite', 'build', '--mode', 'test', '--outDir', `${OUT}/dist-new`, '--emptyOutDir', '--logLevel', 'warn'], { VITE_TEST_PROFILE: 'test' })
  servers.push(spawn(process.execPath, [`${HERE}/static.mjs`, `${OUT}/dist-new`, '4179'], { stdio: 'ignore' }))
}
if (names.some((n) => ['sync', 'importsync', 'syncbadge', 'backupsui', 'fastsync', 'coachsync', 'landing', 'movesync', 'healthcoach', 'mealplan', 'route'].includes(n))) {
  npx(['vite', 'build', '--mode', 'test', '--outDir', `${OUT}/dist-sync`, '--emptyOutDir', '--logLevel', 'warn'], { VITE_WORKER_URL: 'http://127.0.0.1:8799' })
  servers.push(spawn(process.execPath, [`${HERE}/static.mjs`, `${OUT}/dist-sync`, '4178'], { stdio: 'ignore' }))
}
await new Promise((r) => setTimeout(r, 800))

const lines = []
let allPassed = true
for (const name of names) {
  let r = await runTest(name)
  // These drive a real browser against the clock, so a slow moment gets one more try. A real fault fails twice.
  if (!r.ok) {
    const first = r
    r = await runTest(name)
    if (r.ok) r.result += ` (passed on the second try; first try: ${first.failed.join(' / ').slice(0, 200) || first.result})`
  }
  allPassed &&= r.ok
  const line = `${r.ok ? 'PASS' : 'FAIL'}  ${name}  ${r.seconds}s  ${r.result}`
  console.log(line)
  lines.push(line, ...r.failed.map((f) => `      ${f.slice(0, 300)}`))
}
servers.forEach((s) => s.kill())
if (!existsSync(OUT)) mkdirSync(OUT)
writeFileSync(`${OUT}/report-${group ?? 'all'}.txt`, lines.join('\n') + '\n')
console.log(allPassed ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED')
process.exit(allPassed ? 0 : 1)

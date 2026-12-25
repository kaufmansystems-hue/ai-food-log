// A private copy of the Worker and its database on this computer, run from a test folder with a made-up secret.
// It starts outside the project, so it never sees worker/.dev.vars.
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync, readdirSync, statSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { CLIENT_ID, JWKS } from './google.mjs'
export const S = process.env.TEST_OUT
export const SECRET = 'made-up-app-password'
const WRANGLER = process.env.REPO + '/node_modules/wrangler/bin/wrangler.js'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const find = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) { const hit = find(p); if (hit) return hit }
    else if (f.endsWith('.sqlite') && !f.startsWith('metadata')) return p
  }
}

/** `bucket`: give it pretend backup storage, as if the R2 bucket existed. Backups can be run with a pretend clock. */
export async function startWorker(port = 8799, { bucket = false, creators = '', newFamilies = 'open' } = {}) {
  const dir = `${S}/wt-${port}`
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  copyFileSync(S + '/worker-bundle.mjs', dir + '/worker.mjs')
  copyFileSync(process.env.REPO + '/worker/schema.sql', dir + '/schema.sql')
  writeFileSync(dir + '/wrangler.toml', `name = "food-log-test"
main = "worker.mjs"
compatibility_date = "2025-01-01"
no_bundle = true

[vars]
APP_ORIGIN = "http://localhost:4179,http://localhost:4178,https://localhost"
APP_SECRET = "${SECRET}"
MOCK_AI = "true"
MODEL = "test"
BACKUP_TEST = "true"
GOOGLE_CLIENT_ID = "${CLIENT_ID}"
GOOGLE_TEST_JWKS = '${JSON.stringify(JWKS)}'
FAMILY_CREATORS = "${creators}"
${newFamilies ? `NEW_FAMILIES = "${newFamilies}"` : ''}
${bucket ? '\n[[r2_buckets]]\nbinding = "BACKUPS"\nbucket_name = "test-backups"\n' : ''}
[[d1_databases]]
binding = "DB"
database_name = "test"
database_id = "00000000-0000-0000-0000-000000000000"
`)
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }
  execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', 'test', '--local', '--file', 'schema.sql'], { cwd: dir, env, stdio: 'ignore', timeout: 60000 })
  const proc = spawn(process.execPath, [WRANGLER, 'dev', '--port', String(port), '--ip', '127.0.0.1', '--inspector-port', String(port + 1000)], { cwd: dir, env, stdio: 'ignore' })
  const url = `http://127.0.0.1:${port}`
  for (let i = 0; i < 120; i++) { try { if ((await fetch(url + '/health')).ok) break } catch {} await wait(500) }
  const file = find(dir + '/.wrangler')
  return {
    url,
    db: () => new DatabaseSync(file),
    stop: () => proc.kill(),
  }
}

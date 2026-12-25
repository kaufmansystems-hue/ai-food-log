// Stands in for the website on this computer, for update tests on the emulator.
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
const root = process.argv[2]
const log = []
createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  if (path === '/__log') { res.end(JSON.stringify(log)); return }
  log.push(path)
  const file = root + path
  if (!existsSync(file)) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); res.end('none'); return }
  const type = path.endsWith('.json') ? 'application/json' : path.endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/zip'
  const body = readFileSync(file)
  res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache', 'Content-Type': type, 'Content-Length': body.length })
  res.end(body)
}).listen(8123, '0.0.0.0', () => console.log('feed on 8123'))

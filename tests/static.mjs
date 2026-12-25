import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { join, extname } from 'node:path'
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json','.woff2':'font/woff2'}
const [dir,port]=process.argv.slice(2)
http.createServer(async(q,r)=>{const p=q.url.split('?')[0];try{const b=await readFile(join(dir,p==='/'?'index.html':p));r.writeHead(200,{'Content-Type':T[extname(p)]||'text/html','Cache-Control':'no-store'});r.end(b)}catch{r.writeHead(404);r.end()}}).listen(+port)

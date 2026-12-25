/*
 * The website's own door to the Worker: /api/sync/pull here is /sync/pull there. The app uses only the website's
 * address. The request goes on exactly as it came, over Cloudflare's own link (wrangler.toml), so the Worker still does
 * every check itself: where the request is from, who is signed in, and how many wrong tries. Nothing is kept or logged here.
 */
interface Env {
  WORKER: { fetch(request: Request): Promise<Response> }
}

export const onRequest = ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  const url = new URL(request.url)
  url.pathname = url.pathname.replace(/^\/api(?=\/|$)/, '') || '/'
  return env.WORKER.fetch(new Request(url, request))
}

import { HttpError, isMock, type Env } from '../http.ts'

/** Open Food Facts text search. Proxied because its search endpoint sends no CORS headers. */
export async function offSearch(request: Request, env: Env): Promise<Response> {
  const q = new URL(request.url).searchParams.get('q')?.trim() ?? ''
  if (!q || q.length > 100) throw new HttpError(400, 'q must be 1-100 characters')
  if (isMock(env)) return Response.json({ products: [], mock: true })

  const url = new URL('https://world.openfoodfacts.org/cgi/search.pl')
  url.searchParams.set('search_terms', q)
  url.searchParams.set('search_simple', '1')
  url.searchParams.set('action', 'process')
  url.searchParams.set('json', '1')
  url.searchParams.set('page_size', '12')
  url.searchParams.set('fields', 'code,product_name,brands,serving_quantity,nutriments')
  const res = await fetch(url, {
    headers: { 'User-Agent': 'AIFoodLog/1.0 (personal food log)' },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new HttpError(502, `Open Food Facts error ${res.status}`)
  const body = (await res.json()) as { products?: unknown[] }
  return Response.json({ products: body.products ?? [] })
}

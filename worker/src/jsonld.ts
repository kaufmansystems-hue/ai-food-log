interface RawRecipe {
  name: string
  servings: number
  ingredients: string[]
}

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v])

function isRecipeNode(node: unknown): node is Record<string, unknown> {
  if (!node || typeof node !== 'object') return false
  const type = (node as Record<string, unknown>)['@type']
  return asArray(type).some((t) => t === 'Recipe')
}

/** Depth-first search through JSON-LD (handles arrays and @graph). */
function findRecipe(node: unknown): Record<string, unknown> | null {
  if (isRecipeNode(node)) return node
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipe(n)
      if (r) return r
    }
  } else if (node && typeof node === 'object') {
    const graph = (node as Record<string, unknown>)['@graph']
    if (graph) return findRecipe(graph)
  }
  return null
}

function parseServings(yieldValue: unknown): number {
  for (const v of asArray(yieldValue)) {
    const m = String(v).match(/\d+(\.\d+)?/)
    if (m) return Math.max(1, Number(m[0]))
  }
  return 1
}

const decodeEntities = (s: string): string =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))

/** Extract a schema.org Recipe from page HTML, or null if there isn't a usable one. */
export function extractJsonLdRecipe(html: string): RawRecipe | null {
  const scripts = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
  for (const [, body] of scripts) {
    let data: unknown
    try {
      data = JSON.parse(body.trim())
    } catch {
      continue
    }
    const node = findRecipe(data)
    if (!node) continue
    const ingredients = asArray(node.recipeIngredient)
      .map((i) => decodeEntities(String(i)).trim())
      .filter(Boolean)
    const name = typeof node.name === 'string' ? decodeEntities(node.name).trim() : ''
    if (name && ingredients.length) return { name, servings: parseServings(node.recipeYield), ingredients }
  }
  return null
}

/** Plain text of a page for the model fallback. */
export function htmlToText(html: string, maxChars = 20_000): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' '),
  )
    .trim()
    .slice(0, maxChars)
}

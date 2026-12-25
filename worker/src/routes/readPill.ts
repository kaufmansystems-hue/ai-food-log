import { askClaude, checkImage, extractJson } from '../anthropic.ts'
import { isMock, readJson, type Env } from '../http.ts'
import { MICRO_WORDS, checkMicros } from '../micros.ts'

const SYSTEM = `You read Supplement Facts labels on vitamin and mineral bottles from photos.
Reply with ONLY a JSON object:
{"name":string (the product's name if visible, else a short plain name such as "Vitamin D3" or "Multivitamin"),
"serving":string (the serving size as printed, such as "2 gummies"),
"micros":{${MICRO_WORDS}} (numbers for one serving, only the ones printed on the label)}
Convert to those units when the label uses others: vitamin D 40 IU = 1 mcg; vitamin A 3.33 IU = 1 mcg; vitamin E 1.5 IU = 1 mg; 1000 mcg = 1 mg.
For folate use the mcg DFE number. For minerals use the elemental amount. Never guess a number that isn't printed.
If the image is not a supplement label, reply with {}.`

/** POST /ai/read-pill {image}: what one serving of a vitamin pill holds. */
export async function readPill(request: Request, env: Env): Promise<Response> {
  const { image } = await readJson<{ image?: unknown }>(request)
  const img = checkImage(image)
  if (isMock(env)) return Response.json({ pill: { name: 'Mock Multivitamin', serving: '2 gummies', micros: { vitaminD: 25, zinc: 5, vitaminC: 60 } }, mock: true })
  const o = extractJson(await askClaude(env, { system: SYSTEM, text: 'Read this supplement label.', images: [img], maxTokens: 700 })) as Record<string, unknown>
  const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 80) : '')
  return Response.json({ pill: { name: text(o?.name), serving: text(o?.serving), micros: checkMicros(o?.micros, 'pill') } })
}

import { askClaude, checkImage, extractJson } from '../anthropic.ts'
import { isMock, readJson, type Env } from '../http.ts'
import { MOCK_LABEL } from '../mock.ts'
import { validateLabel } from '../validate.ts'

const SYSTEM = `You read Nutrition Facts labels from photos.
Reply with ONLY a JSON object:
{"name":string (product name if visible, else ""),"servingGrams":number (serving size in grams; if given only in ml or household units, use the gram weight shown, else your best estimate),
"calories":number,"protein":number,"carbs":number,"fat":number (all per serving),
"fiber":number (g, omit if not visible),"sugar":number (g, omit if not visible),"sodium":number (mg, omit if not visible),
"vitaminD":number (mcg),"calcium":number (mg),"iron":number (mg),"potassium":number (mg) (per serving; omit any not visible or shown only as a percent)}
If the image is not a nutrition label, reply with {}.`

export async function readLabel(request: Request, env: Env): Promise<Response> {
  const { image } = await readJson<{ image?: unknown }>(request)
  const img = checkImage(image)
  if (isMock(env)) return Response.json({ label: MOCK_LABEL, mock: true })

  const reply = await askClaude(env, { system: SYSTEM, text: 'Read this nutrition label.', images: [img], maxTokens: 600 })
  return Response.json({ label: validateLabel(extractJson(reply)) })
}

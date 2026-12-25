import { askClaude, checkImage, extractJson } from '../anthropic.ts'
import { isMock, readJson, type Env } from '../http.ts'
import { mockParseFood } from '../mock.ts'
import { validateItems } from '../validate.ts'

const SYSTEM = `You estimate the nutrition of a plated meal from a photo.
Identify each distinct food, estimate its weight in grams from visual cues (plate size, typical portions), and its macros for that portion.
Reply with ONLY a JSON object: {"items":[{"name":string,"grams":number,"calories":number,"protein":number,"carbs":number,"fat":number}]}
Use plain generic food names. These are estimates, not measurements.`

export async function estimateMeal(request: Request, env: Env): Promise<Response> {
  const { image } = await readJson<{ image?: unknown }>(request)
  const img = checkImage(image)
  if (isMock(env)) return Response.json({ items: mockParseFood('chicken, rice, salad'), estimate: true, mock: true })

  const reply = await askClaude(env, { system: SYSTEM, text: 'Estimate this meal.', images: [img] })
  return Response.json({ items: validateItems(extractJson(reply)), estimate: true })
}

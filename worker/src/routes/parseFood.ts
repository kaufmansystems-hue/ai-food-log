import { askClaude, extractJson } from '../anthropic.ts'
import { HttpError, isMock, readJson, type Env } from '../http.ts'
import { mockParseFood } from '../mock.ts'
import { validateItems } from '../validate.ts'

export const SYSTEM = `You are a nutrition assistant. The user describes what they ate in free text.
Split it into individual foods and estimate the portion in grams for each, using typical portion sizes when none is given.
Reply with ONLY a JSON object: {"items":[{"name":string,"grams":number,"calories":number,"protein":number,"carbs":number,"fat":number,"amount"?:number,"unit"?:string}]}
All macro values are for the whole portion (not per 100 g). Use plain generic food names.
If the user typed an amount for a food, also add "amount" (the number exactly as typed; "half a" is 0.5, "a" is 1) and "unit" (exactly the kind they typed: g, kg, oz, lb, ml, cup, tbsp, tsp, fl oz, kcal for calories, protein for grams of protein, or the size or count word they used such as small, medium, large, slice, egg, scoop, piece). Leave both out when no amount was typed. Never change the amount they typed; still give your best grams and macros.`

export function checkText(text: unknown): string {
  if (typeof text !== 'string' || !text.trim() || text.length > 600) throw new HttpError(400, 'text must be 1-600 characters')
  return text
}

export async function parseFood(request: Request, env: Env): Promise<Response> {
  const { text: raw } = await readJson<{ text?: unknown }>(request, 10_000)
  const text = checkText(raw)

  if (isMock(env)) return Response.json({ items: mockParseFood(text), mock: true })

  const reply = await askClaude(env, { system: SYSTEM, text, model: env.TYPED_MODEL })
  return Response.json({ items: validateItems(extractJson(reply)) })
}

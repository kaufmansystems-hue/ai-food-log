import { extractJson, streamClaude } from '../anthropic.ts'
import { HttpError, isMock, readJson, type Env } from '../http.ts'
import { mockParseFood } from '../mock.ts'
import { validateItem, validateItems } from '../validate.ts'
import { checkText } from './parseFood.ts'

const SYSTEM = `You are a nutrition assistant. The user describes what they ate in free text.
Split it into individual foods and estimate the portion in grams for each, using typical portion sizes when none is given.
Reply with one JSON object per line and nothing else, one line for each food, as soon as you have worked it out:
{"name":string,"grams":number,"calories":number,"protein":number,"carbs":number,"fat":number,"amount"?:number,"unit"?:string}
All macro values are for the whole portion (not per 100 g). Use plain generic food names.
If the user typed an amount for a food, also add "amount" (the number exactly as typed; "half a" is 0.5, "a" is 1) and "unit" (exactly the kind they typed: g, kg, oz, lb, ml, cup, tbsp, tsp, fl oz, kcal for calories, protein for grams of protein, or the size or count word they used such as small, medium, large, slice, egg, scoop, piece). Leave both out when no amount was typed. Never change the amount they typed; still give your best grams and macros.`

const line = (value: unknown): Uint8Array => new TextEncoder().encode(`${JSON.stringify(value)}\n`)

function foodFrom(text: string) {
  const start = text.indexOf('{')
  if (start < 0) return null
  try {
    return validateItem(JSON.parse(text.slice(start, text.lastIndexOf('}') + 1)))
  } catch {
    return null
  }
}

/** Sends each food the moment it is ready, one per line, then {"done":true}. A failure midway ends with {"error":...}. */
export async function parseFoodStream(request: Request, env: Env): Promise<Response> {
  const { text } = await readJson<{ text?: unknown }>(request, 10_000)
  const typed = checkText(text)
  const headers = { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' }

  if (isMock(env)) {
    const body = mockParseFood(typed).map((item) => line({ item }))
    return new Response(new Blob([...body, line({ done: true })]).stream(), { headers })
  }

  // Asking first means a refused key or a busy AI is still reported as a normal failure.
  const deltas = await streamClaude(env, { system: SYSTEM, text: typed, model: env.TYPED_MODEL })
  const body = new ReadableStream<Uint8Array>({
    async start(out) {
      let whole = ''
      let waiting = ''
      let sent = 0
      const send = (raw: string) => {
        const food = foodFrom(raw)
        if (food) {
          out.enqueue(line({ item: food }))
          sent++
        }
      }
      try {
        for await (const delta of deltas) {
          whole += delta
          waiting += delta
          const lines = waiting.split('\n')
          waiting = lines.pop() ?? ''
          lines.forEach(send)
        }
        send(waiting)
        // The AI sometimes answers with one list anyway, which is just as good.
        if (!sent) validateItems(extractJson(whole)).forEach((item) => out.enqueue(line({ item })))
        out.enqueue(line({ done: true }))
      } catch (e) {
        out.enqueue(line({ error: e instanceof Error ? e.message : 'Stream failed', code: e instanceof HttpError ? (e.code ?? 'bad_reply') : 'bad_reply' }))
      }
      out.close()
    },
  })
  return new Response(body, { headers })
}

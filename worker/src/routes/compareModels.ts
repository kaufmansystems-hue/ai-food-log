import { askClaude, extractJson } from '../anthropic.ts'
import { HttpError, readJson, type Env } from '../http.ts'
import { validateItems } from '../validate.ts'
import { SYSTEM, checkText } from './parseFood.ts'

const MODELS = ['claude-sonnet-5-5', 'claude-haiku-5-5']
const EFFORTS = ['low', 'medium', 'high']

/** For scripts/compare-models.mjs: the same typed-meal question, on a chosen model. Needs the app password like everything else. */
export async function compareModels(request: Request, env: Env): Promise<Response> {
  const { text, model, effort } = await readJson<{ text?: unknown; model?: string; effort?: string }>(request, 10_000)
  if (!model || !MODELS.includes(model)) throw new HttpError(400, 'Unknown model')
  if (effort !== undefined && !EFFORTS.includes(effort)) throw new HttpError(400, 'Unknown effort')
  const started = Date.now()
  const reply = await askClaude(env, { system: SYSTEM, text: checkText(text), model, effort })
  return Response.json({ ms: Date.now() - started, items: validateItems(extractJson(reply)) })
}

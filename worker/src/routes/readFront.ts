import { askClaude, checkImage, extractJson } from '../anthropic.ts'
import { isMock, readJson, type Env } from '../http.ts'
import { MOCK_FRONT } from '../mock.ts'
import { validateFront } from '../validate.ts'

const SYSTEM = `You read the front of a food package from a photo.
Reply with ONLY a JSON object: {"name":string (the product name, including flavor or variety),"brand":string (the brand, "" if not visible)}
Read only what is printed. If the image is not a food product, reply with {}.`

export async function readFront(request: Request, env: Env): Promise<Response> {
  const { image } = await readJson<{ image?: unknown }>(request)
  const img = checkImage(image)
  if (isMock(env)) return Response.json({ front: MOCK_FRONT, mock: true })

  const reply = await askClaude(env, { system: SYSTEM, text: 'Read this product front.', images: [img], maxTokens: 200 })
  return Response.json({ front: validateFront(extractJson(reply)) })
}

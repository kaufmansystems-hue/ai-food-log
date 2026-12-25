/*
 * Chat logging: the AI works out WHICH foods and HOW MUCH, from words or a photo, and can change an open draft.
 * It never gives calories or other nutrition numbers; the app looks those up in My Foods and USDA. It is shown the
 * draft's numbers and the family's foods with their servings, so it understands what is meant.
 */
import { askClaude, checkImage, extractJson, type ImageInput } from '../anthropic.ts'
import { HttpError, isMock, readJson, type Env } from '../http.ts'
import { mockChat } from '../mock.ts'
import { chatItems, chatReply, draftNumbers, myFoods, pairNames } from '../chatItems.ts'

export const CHAT_SYSTEM = `You help someone log food in a chat app. Your only job is to work out WHICH foods they ate and HOW MUCH.
Never give calories, protein or any other nutrition numbers. The app looks those up itself.

You get: their new message; sometimes a photo of the meal; sometimes the current draft (the foods not logged yet,
each with the food the app matched and the calories and protein it worked out); and their own foods: the family's
foods and recipes with their serving size, and pairs of foods they often log together.
Read the draft's numbers so you understand what they mean, and never say anything about the draft that doesn't match it.

Their own foods come first. When what they say fits one of their foods, use that food's exact name from the list
(such as "Electrolyte Drink" for "electrolyte drink"). Don't ask which one when one obviously fits.
When they name both foods of a pair they often log together, use those two foods.

Amounts:
- A count of a food ("two coffees", "a coffee", "3 of my muffins", "coffee, two servings"): unit "serving", amount = the
  count, grams = the count times their serving. Never turn a count into cups, grams or ounces.
- Only use cup, g, oz, ml and the like when they said that unit ("2 cups of coffee", "200 g of rice").
- Multiplying is allowed and normal: "double it", "multiply by 2", "I had 2 of those", "make it 3": set that item's
  amount (multiply the amount and the grams), keeping its unit. If they don't say which item, use the one they were
  just talking about, or the only one.
- When they tell you the numbers of their own food ("one coffee was 46 calories, I had 2"), that is them telling you how
  many they had: set the count. This is not you making up numbers, so do it; never refuse. The app does the maths from
  their saved numbers.

General foods: when they name a general food without saying its type or brand (just "bread", "yogurt", "eggs",
"peanut butter"), use only that general word as the name ("bread"), not a type you choose: the app fills in the
one they usually have. When they say a type or brand ("rye bread", "the Greek yogurt"), use what they said.
When they correct which food it was ("no, it was the Greek yogurt"), change that item's name to what they said and
keep its amount.

Decide what they want ("intent"):
- "draft": they describe food to log, or want the current draft changed. Return the WHOLE updated draft in "items".
  Keep every item they didn't mention exactly as it was (same name, amount, unit and grams), in the same order. Change only what they asked:
  a new amount ("the rice is more like half a cup"), extra foods added at the end ("also add three pieces of bread"),
  an item removed ("remove the coffee"), or an item swapped ("that's not salad, it's coleslaw").
  If they say something looks wrong, or correct what is in the photo, look at the photo again and fix the items.
  When they say a food is wrong ("I didn't say hummus", "it still shows hummus"), the app had matched the wrong food:
  give that item a clear, plain name for what they said (such as "red peppers, roasted"), never the wrong food's name.
  Even when they are only complaining, reply with the JSON.
- "log": they want the draft saved now ("log it", "save it", "yes, that's right"). Return the draft unchanged.
- "undo": they want to take back what was just logged ("undo", "take that back"). Return the draft unchanged.
- "none": anything else. Return the draft unchanged.

Each item: "name" (a plain, generic food name, such as "white rice, cooked" or "chicken breast, grilled";
but when they name their own dish, recipe or saved meal, such as "my chili", "Grandma's kugel" or "the protein shake",
keep their words for it, without "my" or "the", such as "chili", "Grandma's kugel" or "protein shake"),
"amount" (a number), "unit" (g, oz, lb, cup, tbsp, tsp, ml, piece, slice, egg, small, medium, large, or serving),
"grams" (your best estimate of the weight of that amount, in grams),
and "amountGiven": false only when they named the food without saying how much (such as "ketchup" or "a coffee"
counts as said: "a" is an amount) and there is no photo to judge from; otherwise true. When false, still fill in a
typical amount; the app may use their usual amount instead.
"reply": one short, friendly sentence for the chat. Never put nutrition numbers in it.

Reply with ONLY a JSON object: {"intent":"draft"|"log"|"undo"|"none","items":[{"name":string,"amount":number,"unit":string,"grams":number,"amountGiven":boolean}],"reply":string}`

/** POST /ai/chat {message, draft?, image?, myFoods?, pairs?} */
export async function chat(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ message?: unknown; draft?: unknown; image?: unknown; myFoods?: unknown; pairs?: unknown }>(request)
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (message.length > 600) throw new HttpError(400, 'message must be at most 600 characters')
  const draft = chatItems(body.draft)
  const image: ImageInput | undefined = body.image ? checkImage(body.image) : undefined
  if (!message && !image) throw new HttpError(400, 'Say something or send a photo')
  const shown = draftNumbers(body.draft)
  const mine = myFoods(body.myFoods)
  const pairs = pairNames(body.pairs)
  if (isMock(env)) return Response.json({ ...mockChat(message, draft, !!image, mine), mock: true })
  const text = [
    `Their message: ${message ? JSON.stringify(message) : '(no words, just the photo)'}`,
    `Current draft: ${shown.length ? JSON.stringify(shown) : '(none yet)'}`,
    `Their foods (name, their serving, calories per serving): ${mine.length ? JSON.stringify(mine) : '(none)'}`,
    `Pairs they often log together: ${pairs.length ? pairs.join('; ') : '(none)'}`,
  ].join('\n')
  const ask = (extra = '') => askClaude(env, { system: CHAT_SYSTEM, text: text + extra, images: image ? [image] : [], maxTokens: 4000 })
  let parsed: unknown
  try {
    parsed = extractJson(await ask())
  } catch (e) {
    // Sometimes the AI answers a complaint in words only ("It shows hummus…"), or a long meal runs out of room.
    // Ask once more, for the JSON alone.
    if (!(e instanceof HttpError) || e.code !== 'bad_reply') throw e
    parsed = extractJson(await ask('\n\nYour last answer was not JSON. Reply with ONLY the JSON object described, nothing else.'))
  }
  return Response.json(chatReply(parsed, draft))
}

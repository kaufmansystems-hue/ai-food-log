// Compares AI models on 10 common meals, using your live Worker. Costs a few cents of AI credit.
// Run from the project folder:  node scripts/compare-models.mjs
// It asks for your app password (hidden as you type), and saves the results to model-comparison.txt.
import { writeFileSync } from 'node:fs'
import { stdin, stdout } from 'node:process'

const WORKER = 'https://ai-food-log.pages.dev/api'

// [what was typed, how many foods it should split into, typical calories from standard nutrition tables]
const MEALS = [
  ['2 scrambled eggs, 2 slices of whole wheat toast with butter, and a black coffee', 4, 440],
  ['a bowl of oatmeal with a banana and a tablespoon of peanut butter', 3, 350],
  ['turkey sandwich on wheat bread with lettuce, tomato and mayo, and an apple', 2, 450],
  ['grilled chicken breast with a cup of white rice and steamed broccoli', 3, 500],
  ['two slices of pepperoni pizza and a can of coke', 2, 760],
  ['a cheeseburger and medium fries', 2, 830],
  ['greek yogurt with granola and blueberries', 3, 300],
  ['caesar salad with grilled chicken', 1, 500],
  ['spaghetti with meat sauce and garlic bread', 2, 680],
  ['a burrito bowl with rice, black beans, chicken, cheese and guacamole', 5, 800],
]
const SETUPS = [
  ['Sonnet, as now', 'claude-sonnet-5-5', undefined],
  ['Sonnet, low effort', 'claude-sonnet-5-5', 'low'],
  ['Haiku', 'claude-haiku-5-5', undefined],
  ['Haiku, low effort', 'claude-haiku-5-5', 'low'],
]

function askHidden(question) {
  stdout.write(question)
  return new Promise((resolve) => {
    let typed = ''
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    stdin.on('data', (keys) => {
      for (const key of keys) {
        if (key === '\u0003') process.exit(1)
        if (key === '\r' || key === '\n') {
          stdin.setRawMode(false)
          stdin.pause()
          stdout.write('\n')
          return resolve(typed)
        }
        typed = key === '\u007f' || key === '\b' ? typed.slice(0, -1) : typed + key
      }
    })
  })
}

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const secret = await askHidden('App password: ')
const lines = []
const say = (text) => {
  console.log(text)
  lines.push(text)
}

const summary = {}
for (const [label, model, effort] of SETUPS) {
  const rows = []
  for (const [text, foods, reference] of MEALS) {
    const res = await fetch(`${WORKER}/ai/compare`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Secret': secret }, body: JSON.stringify({ text, model, effort }) })
    const body = await res.json().catch(() => ({}))
    if (res.status === 401) {
      console.log('That app password was refused.')
      process.exit(1)
    }
    if (!res.ok) {
      say(`${label}: failed on "${text}": ${body.error ?? res.status}`)
      continue
    }
    const calories = body.items.reduce((sum, item) => sum + item.calories, 0)
    rows.push({ text, ms: body.ms, foods: body.items.length, wantFoods: foods, calories, gap: Math.abs(calories - reference) / reference })
  }
  summary[label] = { seconds: median(rows.map((r) => r.ms)) / 1000, gap: median(rows.map((r) => r.gap)) * 100, split: rows.filter((r) => Math.abs(r.foods - r.wantFoods) <= 1).length, rows }
  const s = summary[label]
  say(`${label.padEnd(20)} typical time ${s.seconds.toFixed(1)}s   typical calorie gap ${s.gap.toFixed(0)}%   foods split well ${s.split}/${rows.length}`)
}

const now = summary['Sonnet, as now']
const haiku = summary['Haiku']
const asGood = haiku.gap <= now.gap + 5 && haiku.split >= now.split - 1
say('')
say(asGood ? `Haiku looks about as accurate and takes ${haiku.seconds.toFixed(1)}s instead of ${now.seconds.toFixed(1)}s. To use it, set TYPED_MODEL = "claude-haiku-5-5" in worker/wrangler.toml and redeploy the Worker.` : 'Haiku was less accurate here, so keep Sonnet.')
for (const [label, s] of Object.entries(summary)) {
  lines.push('', label)
  for (const r of s.rows) lines.push(`  ${String(r.calories).padStart(5)} kcal  ${String(r.foods).padStart(2)} foods  ${(r.ms / 1000).toFixed(1)}s  ${r.text}`)
}
writeFileSync('model-comparison.txt', lines.join('\n'))
console.log('Saved to model-comparison.txt')

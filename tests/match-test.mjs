// Runs the app's real ranking rules over real USDA replies saved in usda/*.json.
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { pathToFileURL } from 'node:url'
const S = process.env.TEST_OUT
await build({ entryPoints: [process.env.REPO + '/src/services/match.ts'], bundle: true, format: 'esm', outfile: S + '/match-bundle.mjs', logLevel: 'warning' })
const { closeToGuess, everydayQuery, formPenalty, genericScore, nameLength, nameScore, remoteRank, safeShorterNames, notTheFood } = await import(pathToFileURL(S + '/match-bundle.mjs').href + '?' + Date.now())

const load = (f) => JSON.parse(readFileSync(`${process.env.REPO}/tests/usda/${f}.json`)).foods.map((x) => ({ name: x.description, kcal: x.foodNutrients.find((n) => [1008, 2047, 2048].includes(n.nutrientId))?.value })).filter((x) => x.kcal != null)
const pick = (q, list, guess) => {
  const score = (f) => Math.max(nameScore(q, f.name), genericScore(q, f.name))
  return list
    .filter((f) => score(f) >= 0.9)
    .sort((a, b) => formPenalty(q, a.name) - formPenalty(q, b.name) || nameLength(a.name) - nameLength(b.name))
    .find((f) => closeToGuess(f.kcal, guess))
}

const cases = [
  ['apple', 'apple', { grams: 182, calories: 95 }, /^Apples, .*with skin, raw|^Apples, raw/],
  ['banana', 'banana', { grams: 118, calories: 105 }, /^Bananas, raw$/],
  ['carrot', 'carrot', { grams: 61, calories: 25 }, /^Carrots, raw$/],
  ['broccoli', 'broccoli', { grams: 90, calories: 31 }, /^Broccoli, raw$/],
  ['black beans', 'black_beans', { grams: 172, calories: 227 }, /^Beans, black, mature seeds, cooked, boiled, without salt$/],
  ['rice', 'rice_cooked', { grams: 158, calories: 205 }, /^Rice, white, .*cooked/],
  ['chicken breast', 'chicken_breast', { grams: 120, calories: 198 }, /^Chicken, broilers? or fryers, breast, .*meat only, cooked, (roasted|grilled)/],
  ['egg', 'egg', { grams: 50, calories: 78 }, /^Egg, whole, cooked, hard-boiled$/],
  ['dried apricots', 'dried_apricots', { grams: 40, calories: 96 }, /^Apricots, dried, sulfured, uncooked$/],
]
let fail = 0
for (const cap of [50, 8]) {
  console.log(`\n--- worker keeps the top ${cap}`)
  for (const [q, file, guess, want] of cases) {
    const list = load(file).slice(0, cap)
    const got = pick(q, list, guess)
    const ok = want.test(got?.name ?? '')
    if (!ok && cap === 50) fail++
    console.log(ok ? 'PASS' : cap === 50 ? 'FAIL' : 'note', q.padEnd(15), '->', got ? `${got.name} (${got.kcal}/100g)` : 'no match, keeps AI estimate')
  }
}
console.log('\n--- the safety check')
const t = (n, ok) => { if (!ok) fail++; console.log(ok ? 'PASS' : 'FAIL', n) }
t('dried apple 442 kcal vs AI 95 is refused', !closeToGuess(243, { grams: 182, calories: 95 }))
t('fresh apple vs AI 95 is fine', closeToGuess(52, { grams: 182, calories: 95 }))
t('exactly double is fine', closeToGuess(200, { grams: 100, calories: 100 }))
t('a bit over double is refused', !closeToGuess(205, { grams: 100, calories: 100 }))
t('a bit under half is refused', !closeToGuess(45, { grams: 100, calories: 100 }))
t('tiny foods are left alone (coffee)', closeToGuess(1, { grams: 240, calories: 5 }))
t('no AI number means no check', closeToGuess(243, { grams: 182, calories: 0 }))
console.log('\n--- potatoes')
const list = (rows) => rows.map(([name, kcal]) => ({ name, kcal }))
const POTATO = list([['Potatoes, flesh and skin, raw', 77], ['Potatoes, raw, skin', 58], ['Potatoes, baked, skin, without salt', 198], ['Potatoes, baked, flesh and skin, without salt', 93], ['Potatoes, boiled, cooked in skin, flesh, without salt', 87], ['Potatoes, boiled, cooked without skin, flesh, without salt', 86], ['Potatoes, microwaved, cooked in skin, skin without salt', 132], ['Potatoes, french fried, all types, salt added in processing, frozen, oven-heated', 172], ['Potatoes, mashed, dehydrated, flakes without milk, dry form', 354], ['Potatoes, mashed, home-prepared, whole milk added', 83], ['Potatoes, canned, solids and liquids', 44]])
const SWEET = list([['Sweet potato, raw, unprepared', 86], ['Sweet potato, cooked, baked in skin, flesh, without salt', 90], ['Sweet potato, canned, vacuum pack', 91], ['Sweet potato, frozen, unprepared', 96]])
console.log('potato ->', pick('potato', POTATO, { grams: 173, calories: 161 })?.name)
t('potato picks a cooked whole potato', /^Potatoes, baked, flesh and skin/.test(pick('potato', POTATO, { grams: 173, calories: 161 })?.name))
t('potatoes works too', /^Potatoes, baked, flesh and skin/.test(pick('potatoes', POTATO)?.name))
t('sweet potato picks cooked', /^Sweet potato, cooked/.test(pick('sweet potato', SWEET)?.name))
t('sweet potato is not offered for potato', !pick('potato', SWEET))
t('raw potato when named', /raw/.test(pick('raw potato', POTATO)?.name))
t('mashed potato when named', /mashed, home-prepared/.test(pick('mashed potato', POTATO)?.name))
t('everyday search asks for cooked', everydayQuery('potato') === 'potato cooked')
t('tomato finds Tomatoes', genericScore('tomato', 'Tomatoes, red, ripe, raw') === 0.9)
t('mango finds Mangos', genericScore('mango', 'Mangos, raw') === 0.9)
t('strawberry finds Strawberries', genericScore('strawberry', 'Strawberries, raw') === 0.9)
t('blueberry finds Blueberries', genericScore('blueberry', 'Blueberries, raw') === 0.9)
t('cookie and cookies are the same', nameScore('cookie', 'Cookies') === 1)
t('pie is still pie', nameScore('pie', 'Pies') === 1)
console.log('\n--- forms named, and foods beyond your list')
t('apple juice named: juice is not pushed down', formPenalty('apple juice', 'Apple juice, canned or bottled') < 11)
t('frozen broccoli named: fine', formPenalty('frozen broccoli', 'Broccoli, frozen, chopped, unprepared') === 0)
t('raw carrots named: fine', formPenalty('raw carrots', 'Carrots, raw') === 0)
t('cooked carrots beats raw when named', formPenalty('cooked carrots', 'Carrots, cooked, boiled, drained, without salt') === 0)
t('raw is fine for fruit', formPenalty('apple', 'Apples, raw, with skin') === 0)
t('raw is pushed down for rice', formPenalty('rice', 'Rice, white, long-grain, regular, raw, enriched') >= 10)
t('dry heat is cooking, not a dry food', formPenalty('salmon', 'Fish, salmon, Atlantic, farmed, cooked, dry heat') === 0)
t('salmon finds "Fish, salmon"', genericScore('salmon', 'Fish, salmon, Atlantic, farmed, cooked, dry heat') === 0.9)
t('green beans are a vegetable', formPenalty('green beans', 'Beans, snap, green, raw') === 0)
t('rice crackers are not rice', genericScore('rice', 'Rice crackers') === 0)
t('babyfood is not apple', genericScore('apple', 'Babyfood, juice, apple') === 0)
t('rose-apples are not apple', genericScore('apple', 'Rose-apples, raw') === 0)
t('everyday search for apple', everydayQuery('apple') === 'apple raw')
t('everyday search for rice', everydayQuery('rice') === 'rice cooked')
t('no extra search when the form is named', everydayQuery('dried apricots') === undefined)
// Shorter names only leave out brands and harmless words (the owner, Dec 16 2026: honey glazed peanuts became raw peanuts).
t('honey glazed peanuts never become plain peanuts', !safeShorterNames("Klein's honey glazed peanuts").some((n) => !/honey glazed/i.test(n)))
t('chocolate covered almonds never become almonds', safeShorterNames('chocolate covered almonds').length === 0)
t('whole milk never becomes milk', safeShorterNames('whole milk').length === 0)
t('a brand can be left out', safeShorterNames("Klein's roasted peanuts").includes('roasted peanuts'))
t('a harmless word can be left out', safeShorterNames('chunk light tuna').includes('light tuna'))
t('hummus is not roasted red peppers', notTheFood('roasted red peppers', 'Hummus Roasted Red Pepper') && !notTheFood('red pepper hummus', 'Hummus Roasted Red Pepper'))
void remoteRank
console.log(fail ? `\nMATCH ${fail} FAILED` : '\nMATCH all passed')
process.exitCode = fail ? 1 : 0

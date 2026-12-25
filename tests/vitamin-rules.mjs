// The vitamin and mineral rules on their own: units from each source, unknown never being zero, and when something may be called low.
import { readFileSync } from 'node:fs'
import { microsOf as fromUsda } from '../worker/src/routes/usda.ts'
import { microsFromOff } from '../src/services/openfoodfacts.ts'
import { extrasFor, per100gFromServing } from '../src/services/nutrition.ts'
import { DAYS_NEEDED, MICRO, fullDays, goalsFor, guessFor, helpersFor, howKnown, microsOf, myGoals, recipeMicros, report, sourcesOf, sumMicro, verdictFor } from '../src/services/micros.ts'
import { addUp, tooMuch } from '../src/services/pills.ts'
import { checkMicros } from '../worker/src/micros.ts'
import { readImportFile } from '../src/services/importFiles.ts'

let pass = 0, fail = 0
const c = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(x)}`) }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ---------- Units ----------
let m = fromUsda([{ nutrientId: 1090, unitName: 'MG', value: 27 }, { nutrientId: 1106, unitName: 'UG', value: 3 }, { nutrientId: 1104, unitName: 'IU', value: 64 }, { nutrientId: 1178, unitName: 'UG', value: 0 }, { nutrientId: 1110, unitName: 'IU', value: 100 }, { nutrientId: 1177, unitName: 'UG', value: 20 }])
c('USDA search: mg and mcg, vitamin D from IU, a real 0 kept, the rest left out', same(m, { magnesium: 27, folate: 20, vitaminA: 3, vitaminB12: 0, vitaminD: 2.5 }), m)
m = fromUsda([{ nutrient: { id: 1087, unitName: 'mg' }, amount: 120 }, { nutrient: { id: 1114, unitName: 'µg' }, amount: 1.2 }, { nutrient: { id: 1110, unitName: 'IU' }, amount: 49 }, { nutrient: { id: 1190, unitName: 'µg' }, amount: 200 }, { nutrient: { id: 1177, unitName: 'µg' }, amount: 150 }, { nutrient: { id: 1089, unitName: 'spoons' }, amount: 3 }])
c("USDA's own page for a food: the same, and a unit it doesn't know is left out", same(m, { calcium: 120, folate: 200, vitaminD: 1.2 }), m)
c('nothing listed gives nothing', same(fromUsda(undefined), {}))
m = microsFromOff({ calcium_100g: 0.12, 'vitamin-d_100g': 0.0000012, iron_100g: '0.0036', 'vitamin-c_100g': 0, magnesium_100g: '', potassium_100g: 900 })
c('barcodes: grams become mg and mcg; blank is unknown; an impossible number is unknown', same(m, { calcium: 120, iron: 3.6, vitaminC: 0, vitaminD: 1.2 }), m)

// ---------- Going with the food ----------
const label = per100gFromServing(40, { calories: 180, protein: 4, carbs: 27, fat: 7, micros: { calcium: 20, iron: 1.2 } })
c('a label is per serving, kept per 100 g', same(label.micros, { calcium: 50, iron: 3 }), label)
c('and logged for the amount', same(extrasFor(label, 80).micros, { calcium: 40, iron: 2.4 }), extrasFor(label, 80))
c('a food with none logs none', extrasFor({ calories: 1, protein: 0, carbs: 0, fat: 0, micros: {} }, 80).micros === undefined)
const csv = 'Food Name,Amount,Energy (kcal),Protein (g),Carbs (g),Fat (g),Magnesium (mg),Vitamin D (IU),Folate (µg),Zinc (mg),Day,Group\n"Oats",100 g,380,13,67,7,138,40,32,,2026-12-01,Breakfast\n'
let imported
try { imported = readImportFile(csv, 'servings.csv') } catch (e) { imported = String(e) }
c('Cronometer days bring theirs, vitamin D from IU', same(imported?.rows?.[0]?.numbers?.micros, { magnesium: 138, folate: 32, vitaminD: 1 }), imported)

// ---------- Goals ----------
const man = goalsFor('male', '31'), woman = goalsFor('female', '19'), older = goalsFor('female', '71')
c('goals for a man of 31 to 50', man.magnesium === 420 && man.iron === 8 && man.potassium === 3400 && man.vitaminA === 900 && man.vitaminK === 120, man)
c('goals for a woman of 19 to 30', woman.magnesium === 310 && woman.iron === 18 && woman.potassium === 2600 && woman.vitaminC === 75 && woman.zinc === 8, woman)
c('and past 70: more calcium and vitamin D, less iron', older.calcium === 1200 && older.vitaminD === 20 && older.iron === 8, older)
c("until I say, they are the label's", myGoals({}).goals.calcium === 1300 && !myGoals({}).sex)
c("the weekly coach's answers are used, unless I said something here", myGoals({ coach: { sex: 'male', age: 44 } }).age === '31' && myGoals({ coach: { sex: 'male', age: 44 }, nutrientAge: '51', nutrientSex: 'female' }).goals.iron === 8 && myGoals({ coach: { sex: 'male', age: 17 } }).goals.calcium === 1300)

// ---------- When something is low ----------
c('low needs most of the food known', verdictFor(100, 0.9, 400) === 'low' && verdictFor(100, 0.5, 400) === 'unknown')
c('enough is enough, whatever is unknown', verdictFor(400, 0.2, 400) === 'enough')
c('the unknown part gets the benefit of the doubt', verdictFor(260, 0.8, 400) === 'close' && verdictFor(260, 1, 400) === 'low')

const e = (date, name, calories, micros, extra = {}) => ({ id: name + date, date, meal: 'lunch', name, grams: 100, calories, protein: 1, carbs: 1, fat: 1, createdAt: 1, ...(micros && { micros }), ...extra })
const none = new Map()
let s = sumMicro('iron', [e('d', 'A', 300, { iron: 2 }), e('d', 'B', 100), e('d', 'Black coffee', 2)], none)
c('unknown is counted as unknown, and black coffee does not matter', s.total === 2 && s.known === 1 && s.foods === 2 && s.share === 0.75, s)
c('a food still being worked out does not count', sumMicro('iron', [e('d', 'A', 300, undefined, { pending: true })], none).foods === 0)

const days = []
for (let i = 1; i <= 4; i++) days.push(e(`2026-12-0${i}`, 'Rice', 1500, { magnesium: 100, iron: 9 }), e(`2026-12-0${i}`, 'Mystery', 200))
days.push(e('2026-12-05', 'Snack', 300, { magnesium: 5 }), e('2026-12-06', 'Rice', 1500, { magnesium: 1 }))
const full = fullDays(days, 2000, '2026-12-06')
c("today and days with little logged don't count", full.length === 4, full.length)
let r = Object.fromEntries(report(full, none, man).map((x) => [x.key, x]))
c('often low, enough, and can\'t tell', r.magnesium.verdict === 'low' && r.magnesium.lowDays === 4 && r.magnesium.average === 100 && r.iron.verdict === 'enough' && r.vitaminD.verdict === 'unknown' && r.vitaminD.known === 0 && r.vitaminD.foods === 8, r)
r = report(full.slice(0, DAYS_NEEDED - 1), none, man)
c('two days are too few to say anything', r.every((x) => x.verdict === 'unknown'))
c('where it came from, most first', same(sourcesOf('magnesium', [e('a', 'Oats', 1, { magnesium: 10 }), e('b', 'Nuts', 1, { magnesium: 30 }), e('c', 'Oats', 1, { magnesium: 25 })], none), [{ name: 'Oats', amount: 35 }, { name: 'Nuts', amount: 30 }]))
c('foods without numbers are named', same(howKnown(days.slice(0, 2), none), { count: 2, guessed: [], without: ['Mystery'] }))

// ---------- Days from before the app kept these ----------
const foods = new Map([['f', { per: { iron: 4 }, kcal: 200 }]])
c('an old entry uses its food, for its own amount', microsOf(e('d', 'Beans', 100, undefined, { foodId: 'f', grams: 50 }), foods).listed.iron === 2)
c("but not when the food's numbers were changed since", same(microsOf(e('d', 'Beans', 300, undefined, { foodId: 'f', grams: 50 }), foods), { listed: {}, guess: {} }))
c("an entry's own numbers always win", microsOf(e('d', 'Beans', 100, { iron: 9 }, { foodId: 'f', grams: 50 }), foods).listed.iron === 9)

// ---------- Recipes ----------
const food = (calories, micros) => ({ per100g: { calories, protein: 0, carbs: 0, fat: 0, ...(micros && { micros }) } })
const parts = new Map([['a', food(100, { iron: 2, zinc: 1 })], ['b', food(100, { iron: 4 })]])
const recipe = { ingredients: [{ foodId: 'a', grams: 100 }, { foodId: 'b', grams: 100 }], totalGrams: 200, cookedGrams: 100 }
c('a recipe adds up its ingredients, for the cooked weight; what half of it lacks stays unknown', same(recipeMicros(recipe, parts), { iron: 6 }), recipeMicros(recipe, parts))
c('a recipe with nothing known has no numbers', recipeMicros({ ingredients: [{ text: 'x', grams: 5 }], totalGrams: 5 }, parts) === undefined)

// ---------- Estimates ----------
const est = new Map([['g', { per: { iron: 4 }, guess: { iron: 99, zinc: 2 }, kcal: 200 }]])
const chili = e('d', 'Chili', 100, undefined, { foodId: 'g', grams: 50 })
s = sumMicro('iron', [chili], est)
c('a listed number always beats an estimate', s.total === 2 && s.guessed === 0, s)
s = sumMicro('zinc', [chili], est)
c('an estimate fills in what the food does not list, and is counted as one', s.total === 1 && s.known === 1 && s.guessed === 1 && s.share === 1, s)
c('and is marked where it came from', sourcesOf('zinc', [chili], est)[0].guess === true && !sourcesOf('iron', [chili], est)[0].guess)
c('a food with an estimate is named as one', same(howKnown([chili], est), { count: 1, guessed: ['Chili'], without: [] }))
c('an estimate made for other calories is dropped', guessFor({ kcal: 200, micros: { iron: 1 } }, 205)?.iron === 1 && guessFor({ kcal: 200, micros: { iron: 1 } }, 300) === undefined)
c('an entry with no food behind it keeps its own estimate, for its own amount', microsOf(e('d', 'Typed soup', 100, undefined, { grams: 200, microsGuess: { kcal: 50, micros: { zinc: 1 } } }), none).guess.zinc === 2)
const guessParts = new Map([['a', { ...food(100, { iron: 2 }), microsGuess: { kcal: 100, micros: { zinc: 1, iron: 50 } } }]])
c('a recipe adds up estimates too, listed ones first', same(recipeMicros({ ingredients: [{ foodId: 'a', grams: 100 }], totalGrams: 100 }, guessParts, true), { iron: 2, zinc: 1 }), recipeMicros({ ingredients: [{ foodId: 'a', grams: 100 }], totalGrams: 100 }, guessParts, true))
c("impossible answers from the AI are left out", same(checkMicros({ iron: 5000, zinc: '3', calcium: -1, magnesium: 27.123, sugar: 4, vitaminB12: 0 }, 'food'), { magnesium: 27.1, vitaminB12: 0 }))

// ---------- Pills ----------
const pill = (date, micros) => ({ kind: 'taken', pillId: 'p', date, name: 'Magnesium', micros, at: 1 })
r = Object.fromEntries(report(full, none, man, [pill('2026-12-01', { magnesium: 400 }), pill('2026-12-05', { magnesium: 400 })]).map((x) => [x.key, x]))
c('pills count, on the days that count', r.magnesium.average === 200 && r.magnesium.lowDays === 3, r.magnesium)
c('and never make up for foods with no number', r.vitaminD.verdict === 'unknown')
c('a pill shows among where it came from', same(sourcesOf('magnesium', [e('a', 'Oats', 1, { magnesium: 10 })], none, [pill('a', { magnesium: 400 })])[0], { name: 'Magnesium', pill: true, amount: 400 }))
c('two pills past the usual limit are pointed out, a normal multivitamin is not', tooMuch(addUp([{ micros: { magnesium: 200 } }, { micros: { magnesium: 200 } }]))[0]?.key === 'magnesium' && !tooMuch({ iron: 18, zinc: 11, vitaminA: 900, vitaminD: 25, folate: 680, vitaminC: 90, magnesium: 100, vitaminE: 15 }).length)

// ---------- Foods that help ----------
c('every one has foods to suggest', Object.keys(MICRO).every((k) => helpersFor(k).length >= 3), Object.keys(MICRO).filter((k) => helpersFor(k).length < 3))
c('pumpkin seeds for magnesium, salmon for vitamin D', helpersFor('magnesium')[0].name === 'Pumpkin seeds' && helpersFor('vitaminD')[0].name === 'Salmon, cooked', [helpersFor('magnesium'), helpersFor('vitaminD')])
// The size of the words matters: never "deficient".
c('the words never say someone is deficient', !/deficient/i.test(readFileSync(`${process.env.REPO}/src/components/NutrientsScreen.tsx`, 'utf8') + readFileSync(`${process.env.REPO}/src/services/micros.ts`, 'utf8')))

console.log(`RESULT ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

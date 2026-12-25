// The coach's rules on their own, with made-up people and weights: starting targets, the check-in math, the week's budget,
// and "How much can I have?". No screens and no database.
import {
  startingTargets, burnEstimate, floorFor, fastestLoss, macrosFor, proteinFor, checkIn, trendDays, weeklyRate, enoughWeights, realBurn,
  weekBudget, canMove, fitAmount, fitsLine, weekStart, daysToCheckIn, checkInDue, changeTargets, GOALS, STYLES, LB_PER_KG, addDays,
} from '../src/services/coach.ts'

let pass = 0, fail = 0
const c = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(x)}`) }
const kcal = (t) => t.protein * 4 + t.carbs * 4 + t.fat * 9

const sam = { sex: 'male', heightCm: 178, age: 40, activity: 'walking', goal: 'lose', pace: 1, style: 'balanced', checkInDay: 0, startedOn: '2026-10-01', on: true }
const kg = 90

// ---------- Starting targets ----------
const resting = 10 * 90 + 6.25 * 178 - 5 * 40 + 5
c('burn: Mifflin-St Jeor resting burn × activity', burnEstimate(sam, kg) === Math.round(resting * 1.375), burnEstimate(sam, kg))
c('activity factors 1.2, 1.375, 1.55, 1.725', ['desk', 'walking', 'feet', 'very'].map((a) => burnEstimate({ ...sam, activity: a }, kg)).join() === [1.2, 1.375, 1.55, 1.725].map((f) => Math.round(resting * f)).join())
c('women: resting burn uses −161', burnEstimate({ ...sam, sex: 'female' }, 60) === Math.round((10 * 60 + 6.25 * 178 - 200 - 161) * 1.375))
let allAdd = true, bad = []
for (const g of GOALS) for (const st of STYLES) for (const sex of ['male', 'female']) for (const w of [55, 70, 90, 130]) {
  const s = startingTargets({ ...sam, goal: g.id, style: st.id, sex, pace: g.id === 'gain' ? 0.5 : 1 }, w, 1900)
  if (Math.abs(kcal(s.targets) - s.targets.calories) > 10 || s.targets.calories % 10 || s.targets.calories < floorFor(sex)) { allAdd = false; bad.push([g.id, st.id, sex, w, s.targets]) }
}
c('every goal and eating style: macros add up to the calories within 10, rounded to 10, never under the floor', allAdd, bad.slice(0, 3))
const burn = burnEstimate(sam, kg)
c('lose fat: burn − pace × 500', startingTargets(sam, kg).targets.calories === Math.round((burn - 500) / 10) * 10)
c('build muscle: burn + pace × 500', startingTargets({ ...sam, goal: 'gain', pace: 0.5 }, kg).targets.calories === Math.round((burn + 250) / 10) * 10)
c('stay the same: the burn', startingTargets({ ...sam, goal: 'maintain' }, kg).targets.calories === Math.round(burn / 10) * 10)
c('eat more again: starts at the last 2 weeks eaten', startingTargets({ ...sam, goal: 'reverse' }, kg, 1840).targets.calories === 1840)
c('eat more again with no log yet: burn − 300', startingTargets({ ...sam, goal: 'reverse' }, kg, null).targets.calories === Math.round((burn - 300) / 10) * 10)
const tiny = { ...sam, sex: 'female', heightCm: 150, age: 60, activity: 'desk', pace: 1.5 }
const t1 = startingTargets(tiny, 50)
c('the floor: never below 1,200 for women', t1.targets.calories === 1200 && t1.atFloor, t1)
c('and 1,500 for men', startingTargets({ ...tiny, sex: 'male' }, 50).targets.calories === 1500)
const t2 = startingTargets({ ...sam, pace: 1.5, activity: 'very' }, 60)
c('fastest loss: never more than 1% of body weight a week', t2.capped && t2.targets.calories === Math.round((burnEstimate({ ...sam, activity: 'very' }, 60) - fastestLoss(60) * 500) / 10) * 10, t2)
c('protein per lb: lose 0.9, gain 0.9, stay 0.8, high protein 1.1, plant 0.8', proteinFor('lose', 'balanced', 80) === Math.round(0.9 * 80 * LB_PER_KG) && proteinFor('maintain', 'balanced', 80) === Math.round(0.8 * 80 * LB_PER_KG) && proteinFor('lose', 'highProtein', 80) === Math.round(1.1 * 80 * LB_PER_KG) && proteinFor('gain', 'plant', 80) === Math.round(0.8 * 80 * LB_PER_KG))
c('protein never above 250 g', proteinFor('lose', 'highProtein', 140) === 250)
c('balanced: fat 30%', macrosFor(2000, 150, 'balanced').fat === Math.round(600 / 9))
c('low fat: fat 20%', macrosFor(2000, 150, 'lowFat').fat === Math.round(400 / 9))
c('low carb: carbs 100 g; keto: carbs 30 g', macrosFor(2000, 150, 'lowCarb').carbs === 100 && macrosFor(2000, 150, 'keto').carbs === 30)

// ---------- The trend ----------
const TODAY = '2026-11-29' // a Sunday
const day0 = (n) => new Date(2026, 10, 29 - n, 7).getTime()
/** Weighed every day for `days` days, changing `lbWeek` lb a week, with a little day-to-day noise. */
const series = (lbWeek, days = 42, start = 90) => Array.from({ length: days }, (_, i) => ({ at: day0(days - 1 - i), kg: start + ((lbWeek / 7) * i) / LB_PER_KG + (i % 3 === 0 ? 0.3 : i % 3 === 1 ? -0.2 : -0.1) }))
const rate = weeklyRate(trendDays(series(-1), TODAY))
c('the trend line: a steady 1 lb a week loss reads as about 1 lb a week', rate < -0.85 && rate > -1.15, rate)
c('two weeks of weights are needed', !enoughWeights(series(-1, 10), TODAY) && enoughWeights(series(-1, 15), TODAY))
c('the burn: average eaten + lb lost a day × 3,500', realBurn(2000, -1) === 2500 && realBurn(2000, 0.5) === 1750)

// ---------- The check-in ----------
const week = (cal, n = 21, logged = 7) => Array.from({ length: n }, (_, i) => ({ date: addDays(TODAY, i - n), calories: i >= n - 7 && i - (n - 7) >= logged ? null : cal }))
const T = { calories: 2000, protein: 160, carbs: 180, fat: 71 }
const run = (lbWeek, eat = 2000, answer = 'all', extra = {}) => checkIn({ coach: { ...sam, ...extra }, targets: T, weights: series(lbWeek), today: TODAY, days: week(eat, 21, extra.logged ?? 7), answer })
let r = run(-0.5)
c('losing slower than the goal: a cut', r.changed && r.change < 0, r)
c('at most 150, in steps of 50', r.change >= -150 && r.change % 50 === 0, r.change)
c('protein stays, the cut comes from carbs', r.targets.protein === 160 && r.targets.fat === 71 && r.targets.carbs < 180, r.targets)
c('the cut is said plainly', r.headline === `Calories down ${-r.change}` && r.why.includes('losing a little slower than your goal'), r.headline)
r = run(-2)
c('losing faster than the goal: a raise', r.changed && r.change > 0 && r.change <= 150 && r.change % 50 === 0 && r.headline.startsWith('Calories up'), r)
r = checkIn({ coach: sam, targets: { ...T, calories: 2000 }, weights: series(-1), today: TODAY, days: week(Math.round(2000)), answer: 'all' })
const onPace = r
// Right on pace: eat exactly what the burn minus 500 is.
const burnSeen = r.burn
r = checkIn({ coach: sam, targets: { ...T, calories: burnSeen - 500 }, weights: series(-1), today: TODAY, days: week(2000), answer: 'all' })
c('right on pace: no change', !r.changed && r.headline === 'Right on pace', [onPace.burn, r])
r = run(-0.5, 2000, 'most')
c('"Most days": no change, and says why', !r.changed && r.why.includes('A few days were missing'), r)
r = run(-0.5, 2000, 'few')
c('"Not really": no change, and says why', !r.changed && r.why.includes('Without a full week of logging'), r)
r = run(-0.5, 2000, 'all', { logged: 5 })
c('fewer than 6 days logged: no change, even with "Every day"', !r.changed && r.logged === 5 && r.why.includes('only 5 of 7 days'), r)
r = run(-0.5, 2000, 'all', { logged: 6 })
c('6 of 7 days logged is enough', r.changed && r.logged === 6, r)
r = checkIn({ coach: sam, targets: T, weights: series(-1, 10), today: TODAY, days: week(2000), answer: 'all' })
c('fewer than 2 weeks of weights: no change', !r.changed && r.rate === null && r.why.includes('two weeks of weigh-ins'), r)
const fasted = week(2000).map((d, i) => (i === 20 ? { ...d, calories: null, fasted: true } : d))
c('a finished fast counts as a logged day', checkIn({ coach: sam, targets: T, weights: series(-0.5), today: TODAY, days: fasted, answer: 'all' }).logged === 7)
r = checkIn({ coach: { ...sam, sex: 'female' }, targets: { ...T, calories: 1200 }, weights: series(-0.2, 42, 70), today: TODAY, days: week(1200), answer: 'all' })
c('at the floor: no cut, and it says so', !r.changed && r.atFloor && r.why.includes('1,200'), r)
r = checkIn({ coach: { ...sam, sex: 'female' }, targets: { ...T, calories: 1300 }, weights: series(-0.1, 42, 70), today: TODAY, days: week(1300), answer: 'all' })
c('a cut stops at the floor', r.targets.calories === 1200 && r.atFloor, r)
// Eat more again, from 1,800, until it reaches the burn: then Stay the same.
let rt = { ...T, calories: 1800 }
let steps = 0, switched
for (let i = 0; i < 40 && !switched; i++) {
  const x = checkIn({ coach: { ...sam, goal: 'reverse' }, targets: rt, weights: series(0), today: TODAY, days: week(rt.calories), answer: 'all' })
  if (x.switchGoal) switched = x
  else { c(i === 0 ? 'eat more again: up 75 a week' : '', i > 0 || x.change === 70 || x.change === 80 || x.change === 75, x.change); if (i > 0) pass--; rt = x.targets; steps++ }
}
const sw = switched ?? {}
c('eat more again climbs to maintenance, then switches the goal to Stay the same', sw.switchGoal === 'maintain' && sw.headline === "You're at maintenance" && steps > 3 && Math.abs(rt.calories - burnEstimate(sam, 90)) <= 80, { steps, rt, switched })
c('it never climbs past the burn estimate', rt.calories <= burnEstimate(sam, 90) + 10)
c('a change from carbs keeps protein and fat; low carb and keto change fat', changeTargets(T, 1900, 'balanced').fat === 71 && changeTargets(T, 1900, 'keto').carbs === 180 && changeTargets(T, 1900, 'keto').fat < 71)
c('a check-in result never holds a weight', !Object.keys(run(-0.5)).some((k) => /weight|kg/i.test(k)))

// ---------- The check-in day ----------
c('the week starts on the check-in day', weekStart('2026-12-02', 0) === '2026-11-29' && weekStart('2026-11-29', 0) === '2026-11-29' && weekStart('2026-12-02', 5) === '2026-11-27')
c('days to check-in', daysToCheckIn('2026-12-02', 0) === 4 && daysToCheckIn('2026-11-29', 0) === 0)
c('due on check-in day, waits until done, and stays waiting if skipped', checkInDue('2026-11-29', { checkInDay: 0, startedOn: '2026-11-01' }, '2026-11-22') && !checkInDue('2026-11-29', { checkInDay: 0, startedOn: '2026-11-01' }, '2026-11-29') && checkInDue('2026-12-01', { checkInDay: 0, startedOn: '2026-11-01' }, '2026-11-22'))
c('not due in the week the coach was set up', !checkInDue('2026-11-30', { checkInDay: 0, startedOn: '2026-11-30' }))

// ---------- This week's calories ----------
const B = { start: '2026-11-29', today: '2026-12-01', targets: { calories: 1900, protein: 160, carbs: 155, fat: 71 }, floor: 1500, style: 'balanced', keepProtein: true, eaten: { '2026-11-29': 1790, '2026-11-30': 1810 }, extra: {}, fastDays: [], fastMode: 'out' }
const sum = (b) => b.days.reduce((s, d) => s + d.calories, 0)
let b = weekBudget(B)
c('the week budget is the daily target × 7', b.budget === 13300)
c('the week adds up', sum(b) === 13300, sum(b))
c('done days stay as eaten', b.days[0].calories === 1790 && b.days[0].kind === 'done' && b.days[1].calories === 1810)
b = weekBudget({ ...B, extra: { '2026-12-04': 200, '2026-12-05': 400 } })
c('bigger days: the others share the difference, and the week still adds up', sum(b) === 13300 && b.days[5].kind === 'big' && b.days[5].calories > b.days[2].calories && b.days[2].calories % 10 === 0, b.days.map((d) => d.calories))
c('a smaller day works too', weekBudget({ ...B, extra: { '2026-12-01': -200 } }).days[2].kind === 'small' && sum(weekBudget({ ...B, extra: { '2026-12-01': -200 } })) === 13300)
let huge = { ...B, extra: { '2026-12-05': 2000 } }
b = weekBudget(huge)
c('no day goes below the floor', b.days.every((d) => d.kind === 'done' || d.calories >= 1500) && b.atFloor, b.days.map((d) => d.calories))
c("a day can't move past what the floor allows", !canMove(B, '2026-12-05', 2000) && canMove(B, '2026-12-05', 100))
let ok = true
for (let up = 0; up <= 3000; up += 100) { const x = { ...B, extra: { '2026-12-05': up } }; if (canMove(x, '2026-12-05', 0)) { const w = weekBudget(x); if (!w.atFloor && sum(w) !== 13300) ok = false } }
c('the week adds up at every step', ok)
b = weekBudget(B)
c('keep protein the same: protein is the target every day, carbs and fat move', b.days.slice(2).every((d) => d.protein === 160) && Math.abs(kcal(b.days[2]) - b.days[2].calories) <= 10)
const big = weekBudget({ ...B, keepProtein: false, extra: { '2026-12-05': 400 } })
c('without it, protein moves with the day', big.days[6].protein > 160 && big.days[3].protein < 160 || big.days[6].protein !== big.days[3].protein)
b = weekBudget({ ...B, today: '2026-11-29', eaten: {}, fastDays: ['2026-12-02'] })
c('fast days, leave their calories out: 0 that day, the other days keep the normal target', b.days[3].kind === 'fast' && b.days[3].calories === 0 && b.days.filter((d) => d.kind === 'plan').every((d) => Math.abs(d.calories - 1900) <= 10) && b.budget === 1900 * 6, b.days.map((d) => d.calories))
b = weekBudget({ ...B, today: '2026-11-29', eaten: {}, fastDays: ['2026-12-02'], fastMode: 'spread' })
c("spread them over eating days: that day's calories are shared over the week's eating days", b.days[3].calories === 0 && b.budget === 13300 && sum(b) === 13300 && b.days.filter((d) => d.kind === 'plan').every((d) => Math.abs(d.calories - 1900 * 7 / 6) <= 10), b.days.map((d) => d.calories))

// ---------- How much can I have? ----------
const chicken = { calories: 165, protein: 31, carbs: 0, fat: 3.6 }
const left = { calories: 520, protein: 48, carbs: 30, fat: 18 }
let f = fitAmount(chicken, left, 'protein')
c('fit to protein: rounded down to 5 g', f.grams === 150, f)
c('and what is left after', f.after.protein === 1.5 && f.after.calories === 273 && f.after.fat === 12.6, f.after)
c('fit to calories', fitAmount(chicken, left, 'calories').grams === 315)
c('fit to fat', fitAmount(chicken, left, 'fat').grams === 500 && fitAmount(chicken, left, 'fat').after.protein < 0)
c('"over" shows as a negative amount left', fitAmount(chicken, left, 'calories').after.protein < 0)
c('the food has none of it: no amount', fitAmount(chicken, left, 'carbs').grams === null)
const rice = { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 }
c('fit to carbs', fitAmount(rice, left, 'carbs').grams === 105)
c('"Fits?" uses whatever is closest to running out', JSON.stringify(fitsLine(chicken, left)) === JSON.stringify({ grams: 150, key: 'protein' }) && fitsLine(rice, left).key === 'carbs')
c('nothing left: 0 g', fitAmount(chicken, { ...left, protein: -5 }, 'protein').grams === 0)

console.log(`RESULT ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

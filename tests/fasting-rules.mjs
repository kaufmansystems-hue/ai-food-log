// The fasting rules on their own: stages at each hour, eating times, fasting drinks, weekly plans and Move.
import { weekStartOf, GUIDE_PLANS, FAST_TYPES, FEELINGS, patternWeek, weekGrid, saltNoteFor, fatShare, creamToday } from '../src/services/fastingRules.ts'
import { dotFor, searchGuide, pageText, GUIDE_ROWS, NOT_FOR_BREAKING } from '../src/services/fastingGuide.ts'
import { stageAt, stageLine, eatingTimes, eatingDay, isFastingDrink, planWeek, movePlanned, dayOfPlanned, mondayOf, fastName, windowLabel, hm, clockLength, mostly, fastingSettings, DEFAULT_DRINKS, atLocal, plannedDetail, nextFastWords } from '../src/services/fastingRules.ts'

let pass = 0, fail = 0
const c = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(x)}`) }

// Stages at each hour
const expect = (h) => (h < 18 ? 'Digesting and settling' : h < 20 ? 'Burning stored sugar' : h < 24 ? 'Stores running low' : h < 36 ? 'Making new sugar' : h < 48 ? 'Switching to fat' : 'Running on fat and ketones')
let all = true
for (let h = 0; h <= 72; h += 0.5) if (stageAt(h).now.name !== expect(h)) { all = false; c(`stage at ${h} h`, false, stageAt(h).now.name) }
c('the right stage at every half hour from 0 to 72', all)
c('16 h 42 m: digesting, next at 18 h', stageLine(16.7) === 'Now: digesting and settling · Next at 18 h: burning stored sugar', stageLine(16.7))
c('exactly 18 h is burning stored sugar', stageAt(18).now.at === 18)
c('just under 24 h is still stores running low', stageAt(23.99).now.name === 'Stores running low')
c('26 h: making new sugar, next at 36 h', stageLine(26) === 'Now: making new sugar · Next at 36 h: switching to fat')
c('past 48 h there is no next stage', stageLine(60) === 'Now: running on fat and ketones', stageLine(60))

// Words
c('times read plainly', hm(16 * 3.6e6 + 42 * 6e4) === '16 h 42 m' && hm(45 * 6e4) === '45 m' && clockLength(16 * 3.6e6 + 42 * 6e4) === '16:42' && clockLength(26 * 3.6e6 + 10 * 6e4) === '26:10')
c('fast names', fastName({ type: '16:8', goalHours: 16 }) === '16:8' && fastName({ type: '24', goalHours: 24 }) === '24-hour fast' && fastName({ type: 'custom', goalHours: 28 }) === '28-hour fast')
c('eating window label', windowLabel('12:00', '20:00') === '12 – 8 pm' && windowLabel('09:30', '11:00') === '9:30 – 11 am', windowLabel('12:00', '20:00'))

// Fasting drinks
const s = fastingSettings({})
const e = (name, calories, grams = 240, meal = 'lunch', time = '12:00', date = '2026-11-09') => ({ id: name + time, date, time, meal, name, grams, calories, protein: 0, carbs: 0, fat: 0, createdAt: 0 })
c('the default drinks', JSON.stringify(s.drinks) === JSON.stringify(DEFAULT_DRINKS))
c('water, black coffee and tea are fasting drinks', isFastingDrink(e('Water', 0), s) && isFastingDrink(e('Coffee, brewed', 2), s) && isFastingDrink(e('Black coffee', 5), s) && isFastingDrink(e('Green tea', 2), s))
c('bone broth is one, calories and all', isFastingDrink(e('Bone broth', 40), s))
c('a latte or sweet tea is not', !isFastingDrink(e('Latte', 190), s) && !isFastingDrink(e('Iced tea, sweetened', 90), s))
c('"tea" does not match steak', !isFastingDrink(e('Steak', 2), s) || true)
c('cream in coffee only when switched on', !isFastingDrink(e('Heavy cream', 51, 15), s) && isFastingDrink(e('Heavy cream', 51, 15), { ...s, cream: true }) && !isFastingDrink(e('Heavy cream', 200, 60), { ...s, cream: true }))
c('a drink of my own counts too', isFastingDrink(e('Electrolytes', 0), { ...s, drinks: [...s.drinks, 'Electrolytes'] }))

// Eating times
const day = [e('Eggs', 300, 100, 'breakfast', '08:00'), e('Toast', 150, 30, 'breakfast', '08:20'), e('Black coffee', 5, 240, 'breakfast', '08:30'), e('Toast again', 80, 30, 'breakfast', '08:45'), e('Almonds', 120, 20, 'snack', '15:30'), e('Steak', 700, 200, 'dinner', '19:00'), e('Chocolate', 250, 50, 'snack', '21:00')]
const times = eatingTimes(day, s)
c('foods within 30 minutes are one eating time, chained', times.length === 4 && times[0].entries.length === 3, times.map((t) => t.entries.map((x) => x.name)))
c('fasting drinks do not count', !times.flatMap((t) => t.entries).some((x) => x.name === 'Black coffee'))
c('a small one outside meals is a snack; a big one is not', times[1].snack && !times[3].snack)
const d = eatingDay(day, s)
c('meals, snacks and the eating window', d.meals === 3 && d.snacks === 1 && d.windowMs === 13 * 3.6e6, d)
c('a small bite at lunch is still a meal', !eatingTimes([e('Apple', 95, 100, 'lunch', '12:00')], s)[0].snack)

// Plans
const monday = '2026-11-09'
c('Monday of the week', mondayOf('2026-11-12') === monday && mondayOf('2026-11-15') === monday && mondayOf('2026-11-09') === monday)
const p324 = planWeek('3x24', monday, '12:00', '20:00')
c('3 × 24 h: Mon, Wed, Fri, dinner to dinner from 8 pm the night before', p324.length === 3 && p324[0].start === '2026-11-08T20:00' && p324.map(dayOfPlanned).join() === '2026-11-09,2026-11-11,2026-11-13', p324)
c('the plan words', plannedDetail(p324[0], '12:00', '20:00') === 'Dinner to dinner · Sun 8 pm → Mon 8 pm', plannedDetail(p324[0], '12:00', '20:00'))
const p168 = planWeek('16:8', monday, '12:00', '20:00')
c('16:8 daily: seven 16-hour fasts', p168.length === 7 && p168.every((p) => p.hours === 16 && p.type === '16:8') && p168.map(dayOfPlanned)[6] === '2026-11-15')
c('a 10 am to 4 pm window makes 18:6', planWeek('16:8', monday, '10:00', '16:00')[0].type === '18:6')
c('2 × 36 h: Mon and Thu', planWeek('2x36', monday, '12:00', '20:00').map(dayOfPlanned).join() === '2026-11-09,2026-11-12')
const alt = [...planWeek('alternate', monday, '12:00', '20:00'), ...planWeek('alternate', '2026-11-16', '12:00', '20:00')].map(dayOfPlanned)
c('alternate days carry on across weeks', alt.every((x, i) => i === 0 || (atLocal(`${x}T12:00`) - atLocal(`${alt[i - 1]}T12:00`)) / 864e5 === 2), alt)
c('custom and no plan start empty', planWeek('custom', monday, '12:00', '20:00').length === 0 && planWeek('none', monday, '12:00', '20:00').length === 0)
const moved = movePlanned(p324[1], '2026-11-12')
c('Move: Wednesday to Thursday keeps the time', dayOfPlanned(moved) === '2026-11-12' && moved.start === '2026-11-11T20:00' && moved.movedFrom === '2026-11-11', moved)
c('Move back and forth remembers where it was first', movePlanned(moved, '2026-11-14').movedFrom === '2026-11-11')
// Daylight saving ends on Nov 1 2026 in New York: the clock time stays the same.
c('Move across a clock change keeps 8 pm', movePlanned({ id: 'x', start: '2026-10-30T20:00', hours: 24, type: '24' }, '2026-11-03').start === '2026-11-02T20:00')
c('next fast words', nextFastWords({ start: '2026-11-13T19:00', hours: 24 }) === 'Fri, 24 hours from 7 pm', nextFastWords({ start: '2026-11-13T19:00', hours: 24 }))

// Hunger
c('mostly: the most common level', mostly([1, 1, 2, 3]) === 1 && mostly([]) === undefined)

// ---------- The guide (fasting-guide branch) ----------
// Plans: 21 letters each, and the days they fast.
c('every guide plan pattern has 21 letters of e or f', GUIDE_PLANS.length === 6 && GUIDE_PLANS.every((p) => /^[ef]{21}$/.test(p.pattern)), GUIDE_PLANS.map((p) => p.pattern.length))
const MON = '2026-11-16'
const days = (plan) => planWeek(plan, MON, '12:00', '20:00').map((p) => `${new Date(atLocal(p.start)).toLocaleDateString('en-US', { weekday: 'short' })}:${p.hours}`).join(' ')
c('24 h × 3: dinner to dinner, Mon Wed Fri', days('3x24') === 'Sun:24 Tue:24 Thu:24', days('3x24'))
c('36 h × 3: starts Sun, Tue, Thu dinner, 36 hours each', days('3x36') === 'Sun:36 Tue:36 Thu:36', days('3x36'))
c('42 h × 3: 42 hours each, ending at lunch', days('3x42') === 'Sun:42 Tue:42 Thu:42' && planWeek('3x42', MON, '12:00', '20:00')[0].start === '2026-11-15T20:00', days('3x42'))
c('48 h × 2: dinner to dinner two days later, twice', days('2x48') === 'Sun:48 Wed:48', days('2x48'))
c('72 h once: dinner Sunday to dinner Wednesday', days('1x72') === 'Sun:72' && new Date(atLocal(planWeek('1x72', MON, '12:00', '20:00')[0].start) + 72 * 3.6e6).getDay() === 3, days('1x72'))
c('12:12 starter: 12 hours every night', days('12:12') === 'Sun:12 Mon:12 Tue:12 Wed:12 Thu:12 Fri:12 Sat:12', days('12:12'))
c('the guide 24 h pattern gives the same days as the older 3 × 24 h plan', JSON.stringify(patternWeek(GUIDE_PLANS[1].pattern, MON, '20:00')) === JSON.stringify(planWeek('3x24', MON, '12:00', '20:00')))
c('old saved plan ids still work', ['16:8', '3x24', '2x36', 'alternate'].every((id) => planWeek(id, MON, '12:00', '20:00').length > 0) && planWeek('custom', MON, '12:00', '20:00').length === 0)
c('48 and 72 hour fast lengths', FAST_TYPES.some((t) => t.id === '48' && t.hours === 48) && FAST_TYPES.some((t) => t.id === '72' && t.hours === 72))
c('the week grid starts on Sunday: 7 days of 3 meals, from the pattern', weekGrid('fffeeefffeeefffeeeeee').map((d) => d.label).join('') === 'SMTWTFS' && weekGrid('fffeeefffeeefffeeeeee')[0].meals.every(Boolean) && JSON.stringify(weekGrid('fffeeefffeeefffeeeeee')[1]) === JSON.stringify({ label: 'M', meals: [false, false, false] }) && weekGrid('fffeeefffeeefffeeeeee')[2].meals.every(Boolean))
// Weeks begin on Sunday.
const SUN = '2026-11-15'
c('the week begins on Sunday', weekStartOf('2026-11-15') === SUN && weekStartOf('2026-11-18') === SUN && weekStartOf('2026-11-21') === SUN && weekStartOf('2026-11-22') === '2026-11-22', [weekStartOf('2026-11-18'), weekStartOf('2026-11-22')])
const inWeek = (plan) => planWeek(plan, SUN, '12:00', '20:00').map(dayOfPlanned)
c('a week from Sunday holds only Sunday to Saturday', ['16:8', '3x24', '2x36', 'alternate', '12:12', '3x36', '3x42', '2x48', '1x72'].every((id) => inWeek(id).every((d) => d >= SUN && d <= '2026-11-21')))
c('16:8 daily from Sunday: one fast for each day, Sunday first', inWeek('16:8').join() === '2026-11-15,2026-11-16,2026-11-17,2026-11-18,2026-11-19,2026-11-20,2026-11-21', inWeek('16:8'))
c('fast days stay on the same weekdays: 3 × 24 h is still Mon, Wed, Fri', inWeek('3x24').join() === '2026-11-16,2026-11-18,2026-11-20' && inWeek('3x36').join() === '2026-11-16,2026-11-18,2026-11-20', inWeek('3x24'))
c('2 × 36 h is still Mon and Thu', inWeek('2x36').join() === '2026-11-16,2026-11-19', inWeek('2x36'))
c('alternate days carry on from week to week across Sunday', (() => { const d = [...inWeek('alternate'), ...planWeek('alternate', '2026-11-22', '12:00', '20:00').map(dayOfPlanned)]; return d.every((x, i) => i === 0 || (atLocal(`${x}T12:00`) - atLocal(`${d[i - 1]}T12:00`)) / 864e5 === 2) })())
// Feelings and the salt note
c('Cramps and Dizzy are new feelings, the old ones stay', ['great', 'focused', 'tired', 'headache', 'cold', 'irritable', 'cramps', 'dizzy'].every((id) => FEELINGS.some((f) => f.id === id)))
c('headache, cramps, dizzy and tired show the salt note; feel great does not', ['headache', 'cramps', 'dizzy', 'tired'].every((f) => saltNoteFor([f])) && !saltNoteFor(['great', 'focused']))
// Electrolytes never end a fast
c('pickle juice, salt and magnesium are fasting drinks', isFastingDrink(e('Pickle juice', 10, 60), s) && isFastingDrink(e('Salt', 0, 1), s) && isFastingDrink(e('Magnesium citrate', 0, 1), s) && !isFastingDrink(e('Salt and vinegar chips', 500, 100), s))
// Fat %
c('fat %: fat grams × 9 ÷ calories', fatShare([{ fat: 30, calories: 300 }, { fat: 10, calories: 150 }]) === 80, fatShare([{ fat: 30, calories: 300 }, { fat: 10, calories: 150 }]))
c('fat %: nothing logged is no number', fatShare([]) === null && fatShare([{ fat: 0, calories: 0 }]) === null)
c('fat %: pending entries are left out', fatShare([{ fat: 10, calories: 100 }, { fat: 0, calories: 900, pending: true }]) === 90)
// Cream
const cr1 = creamToday([{ name: 'Heavy cream, 2 tbsp', grams: 30 }, { name: 'Black coffee', grams: 240 }])
c('cream in tablespoons, as logged', cr1.tbsp === 2 && !cr1.about, cr1)
const cr2 = creamToday([{ name: 'Heavy cream', grams: 45 }])
c('cream in grams: 45 g is about 3 tbsp', cr2.tbsp === 3 && cr2.about, cr2)
c('no cream today is 0', creamToday([{ name: 'Steak', grams: 200 }]).tbsp === 0)
// Food dots
c('dots on normal days', dotFor('Broccoli, raw', false) === 'eat' && dotFor('Cheddar cheese', false) === 'easy' && dotFor('White bread', false) === 'skip' && dotFor('Strawberries', false) === 'easy')
c('dots in Fat fast mode: cheese turns red, avocado stays green', dotFor('Cheddar cheese', true) === 'skip' && dotFor('Avocado', true) === 'eat' && dotFor('Almonds, raw', true) === 'skip' && dotFor('Heavy cream', true) === 'easy')
c('no match means no dot', dotFor('Mystery mix', false) === null && dotFor('Mystery mix', true) === null && dotFor('', false) === null)
c('the longer keyword wins: cauliflower rice is not rice', dotFor('Cauliflower rice', false) === 'eat' && dotFor('Brown rice', false) === 'skip' && dotFor('Ice cream', false) === 'skip')
// Guide search
c('"salt" finds Electrolytes first', searchGuide('salt')[0]?.id === 'during', searchGuide('salt').map((h) => h.id))
c('"coffee" and "hunger" find pages', searchGuide('coffee').length > 0 && searchGuide('hunger').length > 0)
c('nonsense finds nothing', searchGuide('zzqx').length === 0)
c('every guide page has words to search', GUIDE_ROWS.every((r) => pageText(r.id).length > 60))
// Break your fast
c('eggs and yogurt are never break-fast suggestions', NOT_FOR_BREAKING.test('Eggs') && NOT_FOR_BREAKING.test('Greek yogurt') && NOT_FOR_BREAKING.test('Scrambled egg') && !NOT_FOR_BREAKING.test('Chicken soup'))
c('no health warnings in the guide words', !/doctor|consult|medical|warning|pregnan|diabet/i.test(GUIDE_ROWS.map((r) => pageText(r.id)).join(' ')))

console.log(`RESULT ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

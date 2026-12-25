// Usual brands: which words are vague ("bread") and which are specific ("rye bread"), and what counts as a change.
import { compare, usualFor, words } from '../src/services/usualBrands.ts'

let pass = 0, fail = 0
const check0 = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 400)}`) }


// ---- The matching, on its own
const LIST = [
  { key: 'bread', label: 'Bread', foodId: 'a', food: "Whole wheat bread (Dave's)", grams: 70, amount: '2 slices' },
  { key: 'yogurt', label: 'Yogurt', foodId: 'b', food: 'Vanilla yogurt (Chobani)', grams: 150, amount: '1 container' },
]
const u = (name, said) => usualFor(name, said, LIST)?.key ?? null
check0('"bread" is vague, even when the AI calls it "Bread, whole wheat"', u('Bread, whole wheat', 'I had bread and yogurt') === 'bread')
check0('"yogurt" is vague too', u('Greek yogurt, plain', 'I had bread and yogurt') === 'yogurt')
check0('"the Greek yogurt" is specific', u('Greek yogurt', 'no, it was the Greek yogurt') === null)
check0('"rye bread" is specific, even if the AI drops "rye"', u('Bread, whole wheat', 'I had rye bread') === null)
check0('"two slices of bread" is still vague', u('Bread', 'two slices of bread') === 'bread')
check0('a food named "Bread, white" is specific', u('Bread, white', 'Bread, white') === null)
check0('plurals match', words('Eggs')[0] === 'egg' && words('Berries')[0] === 'berry')
const mine = [{ ...LIST[0], foodId: 'white', food: 'White sandwich bread', byHand: true }]
const p = compare(mine, [LIST[0], LIST[1]])
check0('a different food is a change, with what it was', p.changed.length === 2 && p.changed[0].was?.food === 'White sandwich bread' && !p.changed[1].was, p)

console.log(`RESULT ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

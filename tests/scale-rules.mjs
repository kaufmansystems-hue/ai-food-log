// Reading the Bluetooth scale's messages, and the body stats worked out from them, on their own.
// The messages and expected numbers are the ones published with the etekcity_esf551_ble project, plus made-up ones.
import { readFrame } from '../src/services/scaleFrame.ts'
import { bodyProfile, bodyStats } from '../src/services/bodyStats.ts'

let pass = 0, fail = 0
const c = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ' -> ' + JSON.stringify(extra)}`) }

// ---------- Messages ----------
let r = readFrame('A502CD1000490161A1000C1B0100003F2D3267010100')
c('a settled weight: 72.46 kg, no body reading', r?.kg === 72.46 && r.final && r.ohms === undefined, r)
r = readFrame('A502CC10004D0161A1000C1B0100003D2D3267000100')
c('still settling: a live number, not the final one', r?.kg === 72.46 && !r.final, r)
r = readFrame('a502001000000161a100e8030064000000000001' + '0100')
c('a settled weight with a body reading', r?.kg === 1 && r.ohms === 100 && r.final, r)
r = readFrame('a502001000000161a100e8030064000000000001' + '0000')
c('a body reading the scale says to ignore is ignored', r?.final && r.ohms === undefined, r)
c('nothing on the scale is never final', readFrame('a502001000000161a1000000000000000000000' + '10100')?.final === false)
c('other messages are skipped', [ '', '00'.repeat(22), 'A502CD1000490161A1000C1B0100003F2D32670101', 'A502CD1000490161A2000C1B0100003F2D3267010100', 'zz'.repeat(22)].every((h) => readFrame(h) === undefined))
c('an impossible weight is skipped', readFrame('a502001000000161a100ffffff640000000000010100') === undefined)

// ---------- Body stats ----------
const man = { heightCm: 170, age: 43, sex: 'male', athlete: false }
const woman = { heightCm: 175, age: 26, sex: 'female', athlete: false }
c('man: 20.7% body fat', bodyStats(74.5, 524, man).fat === 20.7, bodyStats(74.5, 524, man))
c('woman: 29.5% body fat', bodyStats(80.58, 525, woman).fat === 29.5, bodyStats(80.58, 525, woman))
c('athlete man: 14.5%', bodyStats(74.55, 526, { ...man, athlete: true }).fat === 14.5)
const w = bodyStats(80.5, 525, { ...woman, athlete: true })
c('athlete woman: 20.7%, 63.84 kg without fat, 1,748 calories at rest', w.fat === 20.7 && w.leanKg === 63.84 && w.restingBurn === 1748, w)
c('never under 5%', bodyStats(35.65, 800, { heightCm: 180, age: 20, sex: 'male', athlete: true }).fat === 5)
const s = bodyStats(74.5, 524, man)
c('the parts are sensible: muscle + bone = weight without fat', Math.abs(s.muscleKg + s.boneKg - s.leanKg) < 0.02 && s.water > 45 && s.water < 65 && s.visceral >= 1 && s.visceral <= 30, s)
c('no body reading, no body stats', bodyStats(74.5, undefined, man) === undefined && bodyStats(74.5, 0, man) === undefined)
c('no body stats for anyone under 18', bodyStats(50, 500, { ...man, age: 17 }) === undefined)

// ---------- What they are worked out with ----------
c('my own answers first, and my age moves on each year', bodyProfile({ body: { heightCm: 170, bornYear: 1983, sex: 'male' }, coach: { heightCm: 100, age: 9, sex: 'female' } }, 2026).age === 43)
c('else my weekly coach answers', bodyProfile({ coach: { heightCm: 178, age: 40, sex: 'male' } }).heightCm === 178)
c('with neither, nothing is guessed', bodyProfile({}) === undefined && bodyProfile({ coach: { on: false, age: 44 } }) === undefined)

console.log(`RESULT ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

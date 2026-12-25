/*
 * Body stats from a weight and the scale's body resistance reading. Worked out on this device, and by the Worker only for
 * a health coach the person chose to show them to (worker/src/coaching.ts).
 * They are estimates: the scale only measures weight and resistance, and formulas do the rest.
 * The formulas come from etekcity_esf551_ble (MIT License, Copyright (c) 2024 Ron Ben Yosef), which closely follows
 * the scale maker's own app for the ESF-551. They may differ a little from it.
 */
type Sex = 'male' | 'female'

export interface BodyProfile {
  heightCm: number
  age: number
  sex: Sex
  athlete: boolean
}

export interface BodyStats {
  bmi: number
  /** percent of body weight */
  fat: number
  leanKg: number
  muscleKg: number
  /** percent */
  skeletalMuscle: number
  water: number
  protein: number
  underSkinFat: number
  boneKg: number
  /** a rating from 1 to 30, not a percent */
  visceral: number
  /** calories a day at rest */
  restingBurn: number
}

/** The formulas are for adults. */
export const BODY_MIN_AGE = 18

const between = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
const to = (v: number, places: number): number => Number(v.toFixed(places))

export const bmiOf = (kg: number, heightCm: number): number => Math.floor((kg / (heightCm / 100) ** 2) * 100) / 100

/** Undefined without a usable resistance reading (socks or shoes on), or for anyone under 18. */
export function bodyStats(kg: number, ohms: number | undefined, p: BodyProfile): BodyStats | undefined {
  if (!ohms || ohms <= 0 || kg <= 0 || p.heightCm <= 0 || p.age < BODY_MIN_AGE) return undefined
  const man = p.sex === 'male'
  const bmi = bmiOf(kg, p.heightCm)
  let raw = (man ? 0.103 : 0.097) * p.age + (man ? 1.524 : 1.545) * bmi - 500 / ohms - (man ? 22 : 12.7)
  if (p.athlete) raw = raw / (man ? 3.5 : 3) + bmi / (man ? 3 : 2.4)
  const fat = between(Math.floor(raw * 10) / 10, 5, 75)
  const lean = to(kg * (1 - fat / 100), 2)
  const boneShare = (man ? 0.05 : 0.06) * lean
  const soft = lean - Math.max(1, boneShare)
  const bone = Math.max(1, to(boneShare, 2))
  const visceral = between(Math.trunc((man ? 0.8666 : 0.8895) * bmi + (man ? 0.0082 : 0.0943) * fat + (man ? 0.026 : -0.0534) * (kg - lean) - (man ? 14.2692 : 16.215)), 1, 30)
  const water = between(to((((man ? 0.76 : 0.73) * soft) / kg) * 100, 1), 10, 80)
  return {
    bmi,
    fat,
    leanKg: lean,
    muscleKg: to(soft, 2),
    skeletalMuscle: to((((man ? 0.68 : 0.62) * soft) / kg) * 100, 1),
    water,
    protein: Math.max(5, to(100 - (man ? 1 : 1.05) * fat - (bone / kg) * 100 - water, 1)),
    underSkinFat: Math.max(0, to((man ? 0.965 : 0.983) * fat - (man ? 0.22 : 0.303) * visceral, 1)),
    boneKg: bone,
    visceral,
    restingBurn: between(Math.trunc(lean * 21.6 + 370), 900, 2500),
  }
}

/** The parts of my settings the formulas use. */
export interface BodySettings {
  body?: { heightCm: number; bornYear: number; sex: Sex; athlete?: boolean }
  coach?: { heightCm: number; age: number; sex: Sex }
}

/** What the formulas need about me: my own answers for the scale, else my weekly coach answers. */
export function bodyProfile(s: BodySettings, year = new Date().getFullYear()): BodyProfile | undefined {
  if (s.body) return { heightCm: s.body.heightCm, age: year - s.body.bornYear, sex: s.body.sex, athlete: !!s.body.athlete }
  if (s.coach?.heightCm && s.coach.age && s.coach.sex) return { heightCm: s.coach.heightCm, age: s.coach.age, sex: s.coach.sex, athlete: false }
  return undefined
}

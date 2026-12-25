/*
 * Weighing in with my Bluetooth scale, and the body stats worked out from it.
 * Nothing is saved until I tap Save: the scale can't tell who in the family is standing on it.
 */
import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button, LinkButton, inputClass, labelClass } from './ui.tsx'
import { DEFAULT_SETTINGS, getSettings, saveSettings, type CoachSex, type Settings } from '../services/db.ts'
import { BODY_MIN_AGE, bodyProfile, bodyStats, type BodyStats } from '../services/bodyStats.ts'
import { inUnit } from '../services/coach.ts'
import { logScaleWeight, typedWeights } from '../services/coachData.ts'
import { listenToScale } from '../services/scale.ts'

type Unit = 'lb' | 'kg'
type Say = (message: string, undo?: () => Promise<void>) => void

/** Stop looking after this long with nobody weighed. */
const GIVE_UP_MS = 90_000
/** After the weight settles, wait this long for the body reading, which needs bare feet. */
const BODY_WAIT_MS = 10_000
/** A jump this big since last time may be someone else on the scale. */
const SOMEONE_ELSE_KG = 5

const STEPS = {
  starting: 'Getting Bluetooth ready…',
  looking: 'Looking for your scale. Step on it with bare feet to wake it up.',
  connecting: 'Found your scale. Connecting…',
  connected: 'Connected. Stand still with bare feet.',
  body: 'Got your weight. Stay on for your body stats…',
}

interface Got {
  kg: number
  ohms?: number
}

export function ScaleWeighIn({ unit, onSaved, onType, say }: { unit: Unit; onSaved: () => void; onType: () => void; say: Say }) {
  const settings = useLiveQuery(getSettings)
  const last = useLiveQuery(async () => (await typedWeights()).at(-1))
  const [attempt, setAttempt] = useState(0)
  const [step, setStep] = useState<keyof typeof STEPS>('starting')
  const [live, setLive] = useState<number | null>(null)
  const [got, setGot] = useState<Got | null>(null)
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const settled = useRef<Got | null>(null)

  useEffect(() => {
    settled.current = null
    setStep('starting')
    setLive(null)
    setGot(null)
    setProblem('')
    let over = false
    let bodyTimer: number | undefined
    const giveUp = window.setTimeout(() => fail("Couldn't get a weight from the scale. Close the VeSync app if it's open, stand near the scale, and try again."), GIVE_UP_MS)
    const stopListening = listenToScale({
      failed: fail,
      state: (s) => {
        if (s === 'failed') fail("Couldn't reach the scale. Turn Bluetooth off and on, then try again.")
        else if (s === 'stopped') fail('Stopped, because you left the app.')
        else if (!settled.current) {
          setStep(s)
          if (s === 'looking') setLive(null)
        }
      },
      reading: (r) => {
        if (r.ohms) return done({ kg: r.kg, ohms: r.ohms })
        if (r.final) {
          settled.current = { kg: r.kg }
          setLive(r.kg)
          setStep('body')
          bodyTimer ??= window.setTimeout(() => settled.current && done(settled.current), BODY_WAIT_MS)
        } else if (!settled.current) setLive(r.kg)
      },
    })
    return end

    function end() {
      over = true
      window.clearTimeout(bodyTimer)
      window.clearTimeout(giveUp)
      stopListening()
    }
    function done(r: Got) {
      if (over) return
      end()
      setGot(r)
    }
    function fail(why: string) {
      if (over) return
      // A settled weight is still good if the scale drops off before the body reading.
      if (settled.current) return done(settled.current)
      end()
      setProblem(why)
    }
  }, [attempt])

  if (problem)
    return (
      <div className="space-y-3">
        <p role="alert" className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
          {problem}
        </p>
        <Button className="w-full" onClick={() => setAttempt((a) => a + 1)}>
          Try again
        </Button>
        <Button variant="outline" className="w-full" onClick={onType}>
          Type it in instead
        </Button>
      </div>
    )

  const kg = got?.kg ?? live
  const apart = got && last ? got.kg - last.kg : 0
  return (
    <div className="space-y-3">
      <div className="rounded-card bg-page p-5 text-center" aria-live="polite">
        <p className="text-4xl font-extrabold tabular-nums" data-scale-weight>
          {kg ? inUnit(kg, unit).toFixed(1) : '–'} <span className="text-title">{unit}</span>
        </p>
        <p className="mt-2 text-sm text-muted">{got ? 'Check that this matches the scale.' : STEPS[step]}</p>
      </div>
      {got ? (
        <>
          {Math.abs(apart) > SOMEONE_ELSE_KG && (
            <p className="rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
              That's {inUnit(Math.abs(apart), unit)} {unit} {apart > 0 ? 'more' : 'less'} than your last weight. Is it you on the scale? Only save your own weight here.
            </p>
          )}
          {got.ohms ? (
            <BodyPanel kg={got.kg} ohms={got.ohms} unit={unit} settings={settings ?? DEFAULT_SETTINGS} />
          ) : (
            <p className="text-sm text-muted">Only your weight came through. For body fat and the rest, weigh in with bare, dry feet and stay on until the scale finishes.</p>
          )}
          <Button className="w-full" disabled={saving} onClick={() => void save(got)}>
            Save to my log
          </Button>
          <Button variant="outline" className="w-full" onClick={() => setAttempt((a) => a + 1)}>
            Weigh again
          </Button>
        </>
      ) : (
        <Button variant="outline" className="w-full" onClick={onType}>
          Type it in instead
        </Button>
      )}
    </div>
  )

  async function save(r: Got) {
    setSaving(true)
    const back = await logScaleWeight(r.kg, r.ohms)
    say(`Weight saved: ${inUnit(r.kg, unit)} ${unit}`, back)
    onSaved()
  }
}

/** Every body stat from one weigh-in, or the questions they need first. */
export function BodyPanel({ kg, ohms, unit, settings }: { kg: number; ohms: number; unit: Unit; settings: Settings }) {
  const [editing, setEditing] = useState(false)
  const profile = bodyProfile(settings)
  if (!profile || editing) return <AboutMe settings={settings} unit={unit} onDone={() => setEditing(false)} />
  if (profile.age < BODY_MIN_AGE)
    return (
      <p className="text-sm text-muted">
        Body stats are only for adults, so only the weight is shown. <LinkButton onClick={() => setEditing(true)}>Change my answers</LinkButton>
      </p>
    )
  const s = bodyStats(kg, ohms, profile)
  if (!s) return null
  return (
    <div>
      <StatGrid s={s} unit={unit} />
      <p className="mt-2 text-xs text-muted">Estimates from a formula, not medical results. The trend over weeks matters more than one number.</p>
      <LinkButton className="mt-1" onClick={() => setEditing(true)}>
        Change my height, age or sex
      </LinkButton>
    </div>
  )
}

export function StatGrid({ s, unit }: { s: BodyStats; unit: Unit }) {
  const mass = (v: number) => `${inUnit(v, unit)} ${unit}`
  const rows: [string, string][] = [
    ['Body fat', `${s.fat}%`],
    ['Muscle', mass(s.muscleKg)],
    ['Skeletal muscle', `${s.skeletalMuscle}%`],
    ['Body water', `${s.water}%`],
    ['Weight without fat', mass(s.leanKg)],
    ['Fat under the skin', `${s.underSkinFat}%`],
    ['Visceral fat rating', String(s.visceral)],
    ['Protein', `${s.protein}%`],
    ['Bone', mass(s.boneKg)],
    ['BMI', s.bmi.toFixed(1)],
    ['Calories at rest', `${s.restingBurn.toLocaleString('en-US')} a day`],
  ]
  return (
    <dl aria-label="Body stats" className="grid grid-cols-2 gap-2">
      {rows.map(([label, value]) => (
        <div key={label} className="rounded-control bg-page px-3 py-2">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="font-extrabold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Height, age and sex, kept with my private settings. */
function AboutMe({ settings, unit, onDone }: { settings: Settings; unit: Unit; onDone: () => void }) {
  const had = bodyProfile(settings)
  const inches = had ? Math.round(had.heightCm / 2.54) : 0
  const [cm, setCm] = useState(had ? String(Math.round(had.heightCm)) : '')
  const [ft, setFt] = useState(had ? String(Math.floor(inches / 12)) : '')
  const [inch, setInch] = useState(had ? String(inches % 12) : '')
  const [age, setAge] = useState(had ? String(had.age) : '')
  const [sex, setSex] = useState<CoachSex | undefined>(had?.sex ?? settings.nutrientSex)
  const [athlete, setAthlete] = useState(had?.athlete ?? false)
  const heightCm = unit === 'kg' ? Number(cm) : (Number(ft) * 12 + Number(inch || 0)) * 2.54
  const ok = !!sex && heightCm > 100 && heightCm < 250 && Number(age) >= 5 && Number(age) < 110
  const box = (label: string, value: string, set: (v: string) => void) => (
    <label className={`${labelClass} min-w-0 flex-1`}>
      {label}
      <input type="number" inputMode="numeric" value={value} onChange={(e) => set(e.target.value)} className={`${inputClass} mt-1`} />
    </label>
  )
  return (
    <div className="space-y-3 rounded-card border border-line p-3">
      <p className="text-sm font-bold">For body fat, muscle and the rest, fill this in once.</p>
      <div className="flex gap-2">
        {unit === 'kg' ? (
          box('Height (cm)', cm, setCm)
        ) : (
          <>
            {box('Height (ft)', ft, setFt)}
            {box('Height (in)', inch, setInch)}
          </>
        )}
        {box('Age', age, setAge)}
      </div>
      <div role="group" aria-label="Sex" className="flex gap-2">
        {(['male', 'female'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={sex === s} onClick={() => setSex(s)} className={`rounded-full border px-3.5 py-2 text-sm ${sex === s ? 'border-brand bg-soft font-bold' : 'border-line bg-card'}`}>
            {s === 'male' ? 'Male' : 'Female'}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={athlete} onChange={(e) => setAthlete(e.target.checked)} className="size-4 accent-accent" />
        I train hard most days (athlete)
      </label>
      <Button
        size="md"
        className="w-full"
        disabled={!ok}
        onClick={() => void saveSettings({ body: { heightCm: Math.round(heightCm * 10) / 10, bornYear: new Date().getFullYear() - Number(age), sex: sex!, ...(athlete && { athlete }) } }).then(onDone)}
      >
        Show my body stats
      </Button>
      <p className="text-xs text-muted">Private to you, and never sent to the AI. A health coach sees your body stats only if you choose that in Settings.</p>
    </div>
  )
}

/** "20.7% body fat · BMI 25.8", for a line in a list. Empty when it can't be worked out. */
export function bodyLine(kg: number, ohms: number | undefined, settings: Settings): string {
  const p = bodyProfile(settings)
  const s = p && bodyStats(kg, ohms, p)
  return s ? `${s.fat}% body fat · BMI ${s.bmi.toFixed(1)}` : ''
}

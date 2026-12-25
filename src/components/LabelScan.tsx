import LoadingWords from './LoadingWords.tsx'
import { useEffect, useRef, useState } from 'react'
import Sheet from './Sheet.tsx'
import BarcodeScanner from './BarcodeScanner.tsx'
import NameSearch from './NameSearch.tsx'
import { Button, LinkButton, inputClass, labelClass } from './ui.tsx'
import { BarcodeIcon, CameraIcon } from './icons.tsx'
import { WorkerError, readFront, readLabel } from '../services/ai.ts'
import { db, type Food } from '../services/db.ts'
import { saveFood } from '../services/foods.ts'
import { docScannerInApp, scanLabelPhoto } from '../services/docScanner.ts'
import { LABEL_PHOTO, downscaleImage } from '../services/image.ts'
import { usualGrams } from '../services/myFoods.ts'
import { isSuspect, per100gFromServing, round1, scale, tidyMicro } from '../services/nutrition.ts'
import { problemText } from '../services/problems.ts'

interface Props {
  /** Set when coming from a barcode that wasn't found. */
  barcode?: string
  /** Called with the saved food so the caller can log it. */
  onSaved: (food: Food) => void
  /** readFailed: a photo was taken but couldn't be read, and nothing was saved */
  onClose: (readFailed?: boolean) => void
}

type PhotoId = 'front' | 'label'
interface Photo {
  status: 'empty' | 'reading' | 'done' | 'failed'
  url?: string
  error?: string
}

const FRONT_FIELDS = ['name', 'brand'] as const
const LABEL_FIELDS = ['serving', 'calories', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'vitaminD', 'calcium', 'iron', 'potassium'] as const
/** The vitamins and minerals every US label has to list. */
const ON_LABEL = ['vitaminD', 'calcium', 'iron', 'potassium'] as const
type Field = (typeof FRONT_FIELDS)[number] | (typeof LABEL_FIELDS)[number]
type Form = Record<Field, string>

const EMPTY: Form = { name: '', brand: '', serving: '', calories: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', sodium: '', vitaminD: '', calcium: '', iron: '', potassium: '' }
const NUMBERS: { key: (typeof LABEL_FIELDS)[number]; label: string }[] = [
  { key: 'serving', label: 'Serving (g)' },
  { key: 'calories', label: 'Calories / serving' },
  { key: 'protein', label: 'Protein (g)' },
  { key: 'carbs', label: 'Carbs (g)' },
  { key: 'fat', label: 'Fat (g)' },
  { key: 'fiber', label: 'Fiber (g)' },
  { key: 'sugar', label: 'Sugar (g)' },
  { key: 'sodium', label: 'Sodium (mg)' },
  { key: 'vitaminD', label: 'Vitamin D (mcg)' },
  { key: 'calcium', label: 'Calcium (mg)' },
  { key: 'iron', label: 'Iron (mg)' },
  { key: 'potassium', label: 'Potassium (mg)' },
]

/** The worker sends this when a label shows no name; it is not a real name, so I am asked for one. */
const NO_NAME = 'Scanned product'
const OLD_WORKER = 'Your AI worker needs updating to read product fronts. You can skip this photo or type the name.'

const num = (s: string): number => Number(s) || 0
const optional = (s: string): number | undefined => (s.trim() === '' ? undefined : num(s))
const text = (n: number | undefined): string => (n == null ? '' : String(n))

function problem(e: unknown, photo: PhotoId): string {
  if (e instanceof WorkerError) return e.status === 404 && photo === 'front' ? OLD_WORKER : problemText(e)
  return "Couldn't open that photo. Please try again."
}

const PHOTO_TEXT: Record<PhotoId, { step: string; title: string; detail: string; reading: string }> = {
  front: { step: 'Step 1', title: 'Product front', detail: 'For the name and brand', reading: 'Reading the name…' },
  label: { step: 'Step 2', title: 'Nutrition Facts', detail: 'For the numbers', reading: 'Reading the label…' },
}

function PhotoCard({ id, photo, skipped, onTake, onSkip }: { id: PhotoId; photo: Photo; skipped?: boolean; onTake: () => void; onSkip?: () => void }) {
  const { step, title, detail, reading } = PHOTO_TEXT[id]
  const busy = photo.status === 'reading'
  return (
    <div className="rounded-control border border-line p-3">
      <div className="flex items-center gap-3">
        {photo.url ? (
          <img src={photo.url} alt={`${title} photo`} className="size-14 shrink-0 rounded-control object-cover" />
        ) : (
          <span className="flex size-14 shrink-0 items-center justify-center rounded-control border border-edge bg-card text-ink">
            <CameraIcon />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-eyebrow font-bold uppercase tracking-wider text-muted">{step}</span>
          <span className="block font-bold">{title}</span>
          {busy ? (
            <LoadingWords label={reading} variant="inline" className="" />
          ) : (
            <span className="block text-xs text-muted">{photo.status === 'done' ? 'Read. Check it below.' : skipped ? 'Skipped' : detail}</span>
          )}
        </span>
        <Button variant="soft" size="md" disabled={busy} onClick={onTake} aria-label={`${photo.url ? 'Retake' : 'Take'} ${title} photo`} className="shrink-0">
          {photo.url ? 'Retake' : 'Take photo'}
        </Button>
      </div>
      {photo.status === 'failed' && <p className="mt-2 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{photo.error}</p>}
      {onSkip && photo.status === 'empty' && !skipped && (
        <LinkButton onClick={onSkip} className="mt-2">
          Skip this photo
        </LinkButton>
      )}
    </div>
  )
}

/** Two photos, each read and retaken on its own, then everything can be corrected before saving as a food. */
export default function LabelScan({ barcode: givenBarcode, onSaved, onClose }: Props) {
  const [photos, setPhotos] = useState<Record<PhotoId, Photo>>({ front: { status: 'empty' }, label: { status: 'empty' } })
  const [skippedFront, setSkippedFront] = useState(false)
  const [manual, setManual] = useState(false)
  const [form, setForm] = useState<Form>(EMPTY)
  const [barcode, setBarcode] = useState(givenBarcode ?? '')
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState('')
  const [hint, setHint] = useState('')
  const useCamera = useRef(false)
  const [saving, setSaving] = useState(false)

  const input = useRef<HTMLInputElement>(null)
  const taking = useRef<PhotoId>('front')
  const runs = useRef<Record<PhotoId, number>>({ front: 0, label: 0 })
  /** Fields I typed in since the photo that fills them was taken; a reading never overwrites those. */
  const typed = useRef(new Set<Field>())
  const saved = useRef(false)
  const urls = useRef(new Set<string>())

  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])

  const setPhoto = (id: PhotoId, photo: Photo) => setPhotos((now) => ({ ...now, [id]: photo }))
  const fill = (values: Partial<Form>) =>
    setForm((now) => {
      const next = { ...now }
      for (const [key, value] of Object.entries(values) as [Field, string][]) if (!typed.current.has(key)) next[key] = value
      return next
    })

  /** Google's document scanner when the app has it; the normal camera or gallery otherwise, or if it can't start. */
  const take = async (id: PhotoId) => {
    taking.current = id
    setHint('')
    const scanned = docScannerInApp() && !useCamera.current ? await scanLabelPhoto() : null
    if (scanned === 'cancelled') return
    if (scanned) {
      void onFile(id, scanned)
      return
    }
    // Android only opens the camera or gallery straight after a tap, so a slow failure needs one more.
    if (navigator.userActivation && !navigator.userActivation.isActive) {
      useCamera.current = true
      setHint("Google's scanner isn't ready. Tap the photo button again to use the camera.")
      return
    }
    input.current?.click()
  }

  const onFile = async (id: PhotoId, file: Blob) => {
    const run = ++runs.current[id]
    const url = URL.createObjectURL(file)
    urls.current.add(url)
    for (const key of id === 'front' ? FRONT_FIELDS : LABEL_FIELDS) typed.current.delete(key)
    setPhoto(id, { status: 'reading', url })
    try {
      const image = await downscaleImage(file, LABEL_PHOTO.maxDim, LABEL_PHOTO.quality)
      if (id === 'front') {
        const front = await readFront(image)
        if (run !== runs.current[id]) return
        fill({ name: front.name, brand: front.brand })
      } else {
        const label = await readLabel(image)
        if (run !== runs.current[id]) return
        fill({
          serving: text(label.servingGrams),
          calories: text(label.calories),
          protein: text(label.protein),
          carbs: text(label.carbs),
          fat: text(label.fat),
          fiber: text(label.fiber),
          sugar: text(label.sugar),
          sodium: text(label.sodium),
          vitaminD: text(label.vitaminD),
          calcium: text(label.calcium),
          iron: text(label.iron),
          potassium: text(label.potassium),
        })
        if (label.name !== NO_NAME) setForm((now) => (now.name.trim() ? now : { ...now, name: label.name }))
      }
      setPhoto(id, { status: 'done', url })
    } catch (e) {
      if (run === runs.current[id]) setPhoto(id, { status: 'failed', url, error: problem(e, id) })
    }
  }

  const change = (key: Field, value: string) => {
    typed.current.add(key)
    setForm((now) => ({ ...now, [key]: value }))
  }

  const servingG = num(form.serving)
  const code = barcode.trim()

  const pick = (food: Food) => {
    const grams = servingG > 0 ? servingG : usualGrams(food)
    const f = grams / 100
    const m = scale(food.per100g, grams)
    const { fiber, sugar, sodium } = food.per100g
    const micro = (k: (typeof ON_LABEL)[number]): string => text(food.per100g.micros?.[k] === undefined ? undefined : tidyMicro(food.per100g.micros[k] * f))
    const values: Form = {
      name: food.name,
      brand: food.brand ?? '',
      serving: String(grams),
      calories: String(m.calories),
      protein: String(m.protein),
      carbs: String(m.carbs),
      fat: String(m.fat),
      fiber: fiber == null ? '' : String(round1(fiber * f)),
      sugar: sugar == null ? '' : String(round1(sugar * f)),
      sodium: sodium == null ? '' : String(Math.round(sodium * f)),
      vitaminD: micro('vitaminD'),
      calcium: micro('calcium'),
      iron: micro('iron'),
      potassium: micro('potassium'),
    }
    // A photo still being read must not overwrite what I just chose.
    for (const key of Object.keys(values) as Field[]) typed.current.add(key)
    setForm(values)
  }
  const valid = form.name.trim() !== '' && servingG > 0 && (code === '' || code.length >= 6)

  const save = async () => {
    if (!valid || saved.current) return
    saved.current = true
    setSaving(true)
    setError('')
    try {
      const taken = code ? await db.foods.where('barcode').equals(code).first() : undefined
      if (taken) {
        setError(`This barcode is already saved on "${taken.name}". Remove it here, or edit that food instead.`)
      } else {
        const per100g = per100gFromServing(servingG, {
          calories: num(form.calories),
          protein: num(form.protein),
          carbs: num(form.carbs),
          fat: num(form.fat),
          fiber: optional(form.fiber),
          sugar: optional(form.sugar),
          sodium: optional(form.sodium),
          micros: Object.fromEntries(ON_LABEL.flatMap((k) => (form[k].trim() === '' ? [] : [[k, num(form[k])]]))),
        })
        onSaved(
          await saveFood({
            name: form.name.trim(),
            brand: form.brand.trim() || undefined,
            barcode: code || undefined,
            per100g,
            defaultServingGrams: servingG,
            servings: [{ label: '1 serving', grams: servingG }],
            source: 'label',
            suspect: isSuspect(per100g),
          }),
        )
        return
      }
    } catch {
      setError("Couldn't save this food. Nothing was saved, so please try again.")
    }
    saved.current = false
    setSaving(false)
  }

  const showForm = manual || photos.label.status === 'done'

  return (
    <Sheet title={givenBarcode ? 'Not in the food databases' : 'Scan a nutrition label'} onClose={() => onClose(photos.front.status === 'failed' || photos.label.status === 'failed')}>
      {givenBarcode && <p className="mb-3 text-sm text-muted">Barcode {givenBarcode} isn't in the databases. Take photos and they will be read for you.</p>}
      <div className="space-y-2">
        <PhotoCard id="front" photo={photos.front} skipped={skippedFront} onTake={() => void take('front')} onSkip={() => setSkippedFront(true)} />
        <PhotoCard id="label" photo={photos.label} onTake={() => void take('label')} />
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label="Photo"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void onFile(taking.current, file)
        }}
      />

      {showForm ? (
        <div className="mt-4 space-y-3">
          <h3 className="text-title font-extrabold tracking-tight">Check everything</h3>
          <NameSearch value={form.name} onChange={(v) => change('name', v)} onPick={pick} maxLength={120} scan={false} />
          {!form.name.trim() && <p className="text-sm text-warn">Type the product's name to save it.</p>}
          <label className={labelClass}>
            Brand (optional)
            <input value={form.brand} onChange={(e) => change('brand', e.target.value)} maxLength={120} className={`${inputClass} mt-1`} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            {NUMBERS.map(({ key, label }) => (
              <label key={key} className={labelClass}>
                {label}
                <input type="number" inputMode="decimal" min="0" value={form[key]} onChange={(e) => change(key, e.target.value)} className={`${inputClass} mt-1`} />
              </label>
            ))}
          </div>
          <div>
            <label className={labelClass}>
              Barcode (optional)
              <input
                value={barcode}
                onChange={(e) => {
                  setBarcode(e.target.value.replace(/\D/g, ''))
                  setError('')
                }}
                inputMode="numeric"
                className={`${inputClass} mt-1`}
              />
            </label>
            <Button variant="soft" size="md" onClick={() => setScanning(true)} className="mt-2 w-full">
              <BarcodeIcon className="size-4 shrink-0" />
              Scan a barcode
            </Button>
          </div>
          {error && <p className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <Button disabled={!valid || saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save food'}
          </Button>
        </div>
      ) : (
        <button onClick={() => setManual(true)} className="mt-3 w-full py-2 text-sm font-bold text-accent">
          Enter values manually
        </button>
      )}

      {scanning && (
        <BarcodeScanner
          onDetected={(found) => {
            setBarcode(found)
            setError('')
            setScanning(false)
          }}
          onClose={() => setScanning(false)}
        />
      )}
    </Sheet>
  )
}

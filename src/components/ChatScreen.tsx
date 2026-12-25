import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import LoadingWords from './LoadingWords.tsx'
import MenuSheet, { MenuButton } from './MenuSheet.tsx'
import { CoachedRow } from './HealthCoach.tsx'
import { BigButton, Button, LinkButton, ScreenHeader } from './ui.tsx'
import { useVoice, VoiceStatus } from './Voice.tsx'
import { ArrowUpIcon, BarcodeIcon, CameraIcon, CheckIcon, DownIcon, ImageIcon, LabelIcon, LinkIcon, MicIcon, NumbersIcon, PencilIcon, SearchIcon, StarIcon } from './icons.tsx'
import { useScanner } from './ScanButtons.tsx'
import { db, MEALS, type ChatMessage, type DraftRow, type Meal } from '../services/db.ts'
import { todayStr } from '../services/dates.ts'
import { dayLeft, draftTotal, editDraft, greetingWords, greetOnce, logDraft, myName, oldGreeting, MAX_CHAT_TEXT, mealName, preparePhoto, scanMissed, scannedDraft, send, setDraftMeal, swapDraftFood, undoLogged } from '../services/chat.ts'
import FoodPicker from './FoodPicker.tsx'
import AssumedNote from './AssumedNote.tsx'
import { foodById } from '../services/myFoods.ts'
import { mealForNow } from '../services/mealTimes.ts'

const num = (n: number): string => Math.round(n).toLocaleString('en-US')

/** "3 pieces", "2 slices", "1 cup"; short units such as g, oz and tbsp stay as they are. */
const unitWord = (unit: string, amount: number): string => (amount !== 1 && /^(piece|slice|serving|egg|cup|small|medium|large)$/.test(unit) ? (unit === 'small' || unit === 'medium' || unit === 'large' ? unit : `${unit}s`) : unit)

/** Small words under a draft row saying where its numbers came from. */
function RowTags({ r }: { r: DraftRow }) {
  const tag = 'ml-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium'
  if ((!r.usual || r.assumed) && !r.estimate && !r.via && !r.unfinished) return null
  return (
    <span className="-ml-1 block">
      {r.usual && !r.assumed && <span className={`${tag} bg-blue text-blue-ink`}>Your usual{r.usualAmount ? ', usual amount' : ''}</span>}
      {r.estimate && <span className={`${tag} bg-yellow text-yellow-ink`}>AI estimate</span>}
      {r.unfinished && <span className={`${tag} bg-yellow text-yellow-ink`}>Recipe not finished</span>}
      {r.via && <span className={`${tag} bg-soft text-muted`}>Closest match</span>}
    </span>
  )
}

function DraftCard({ message }: { message: ChatMessage }) {
  const draft = message.draft!
  const open = draft.status === 'open'
  const [picking, setPicking] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [grams, setGrams] = useState<(string | null)[]>([])
  const [busy, setBusy] = useState(false)
  const total = draftTotal(draft.rows)
  const startEdit = () => {
    setGrams(draft.rows.map((r) => String(r.grams)))
    setEditing(true)
  }
  const saveEdit = async () => {
    setBusy(true)
    await editDraft(message.id!, grams.map((g) => (g === null ? null : Number(g) > 0 ? Number(g) : undefined)) as (number | null)[], draft.meal)
    setBusy(false)
    setEditing(false)
  }
  return (
    <section aria-label="Draft" className={`on-card w-full rounded-card bg-card px-5 py-4 ${open ? '' : 'opacity-70'}`}>
      <header className="mb-1 flex items-center justify-between gap-2">
        {open ? (
          <span className="relative flex h-11 items-center rounded-full bg-teal pr-2.5 pl-4.5 text-sm font-medium text-teal-ink">
            {mealName(draft.meal)}
            <DownIcon />
            <select aria-label="Meal" value={draft.meal} onChange={(e) => void setDraftMeal(message.id!, e.target.value as Meal)} className="absolute inset-0 w-full cursor-pointer appearance-none bg-raised text-ink opacity-0">
              {MEALS.map((m) => (
                <option key={m} value={m}>
                  {mealName(m)}
                </option>
              ))}
            </select>
          </span>
        ) : (
          <span className="text-sm font-medium">
            {mealName(draft.meal)}, {draft.status === 'logged' ? 'logged' : 'older draft'}
          </span>
        )}
        {open && !editing && (
          <LinkButton onClick={startEdit} disabled={!draft.rows.length} className="text-base! disabled:opacity-40">
            Edit
          </LinkButton>
        )}
      </header>
      {open && <p className="sr-only">Not logged yet</p>}
      {message.text && <p className="pb-1 text-sm">{message.text}</p>}
      <ul>
        {draft.rows.map((r, i) => (
          <li key={i} data-changed={r.changed ? 'yes' : undefined} className={`flex items-start justify-between gap-3 py-2 ${r.changed ? '-mx-3 rounded-2xl bg-yellow px-3 text-yellow-ink' : ''}`}>
            <div className="min-w-0 flex-1">
              {open && !editing ? (
                <button onClick={() => setPicking(i)} aria-label={`Change ${r.food ?? r.name}`} className="block text-left text-name font-medium">
                  {r.food ?? r.name}
                  <RowTags r={r} />
                </button>
              ) : (
                <span className="block text-name font-medium">
                  {r.food ?? r.name}
                  <RowTags r={r} />
                </span>
              )}
              {editing ? (
                <span className="mt-1 flex items-center gap-2">
                  <input aria-label={`Grams of ${r.food ?? r.name}`} inputMode="decimal" value={grams[i] ?? ''} disabled={grams[i] === null} onChange={(e) => setGrams(grams.map((g, k) => (k === i ? e.target.value.replace(/[^\d.]/g, '') : g)))} className="h-11 w-24 rounded-full bg-soft px-4 text-base text-(--g-text)" />
                  <span className="text-sm">g</span>
                  <button onClick={() => setGrams(grams.map((g, k) => (k === i ? (g === null ? String(r.grams) : null) : g)))} className="h-11 px-2 text-sm font-medium text-danger">
                    {grams[i] === null ? 'Keep' : 'Remove'}
                  </button>
                </span>
              ) : (
                <span className={`block text-sm ${r.changed ? '' : 'text-muted'}`}>
                  {r.unit === 'g' ? `${num(r.grams)} g` : `${r.amount} ${unitWord(r.unit, r.amount)}, ${num(r.grams)} g`}
                  {r.macros ? `, ${num(r.macros.protein)} g protein` : open ? '. No numbers yet. Tap the name to pick a food or type the numbers' : '. No numbers, not counted'}
                </span>
              )}
              {r.assumed && !editing && (
                <AssumedNote
                  assumed={r.assumed}
                  {...(open && {
                    onSecond: async () => {
                      const food = r.assumed?.second && (await foodById(r.assumed.second.foodId))
                      if (food) await swapDraftFood(message.id!, i, food)
                    },
                    onSearch: () => setPicking(i),
                    onAmount: startEdit,
                  })}
                />
              )}
            </div>
            <span className="shrink-0 pt-0.5 font-medium tabular-nums">{r.macros ? num(r.macros.calories) : '–'}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between gap-3 pt-2 font-strong tabular-nums">
        <span>Total</span>
        <span className="text-right">
          {num(total.calories)} calories, {num(total.protein)} g protein
        </span>
      </p>
      {open && draft.rows.some((r) => r.unfinished) && (
        <p data-testid="unfinished-note" className="pt-2 text-sm text-muted">
          <span className="font-medium text-ink">Recipe not finished</span> means the recipe isn't marked finished in My foods, often because an ingredient isn't linked to a food yet. That doesn't change its numbers here: its saved calories per serving are used as they are. You can finish it in My foods.
        </p>
      )}
      {editing && open && (
        <div className="flex gap-2 pt-3">
          <Button onClick={() => void saveEdit()} disabled={busy}>
            Done
          </Button>
          <Button variant="soft" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      )}
      {picking !== null && draft.rows[picking] && (
        <FoodPicker
          title={`Change ${draft.rows[picking].food ?? draft.rows[picking].name}`}
          onPick={(food) => {
            const index = picking
            setPicking(null)
            void swapDraftFood(message.id!, index, food)
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </section>
  )
}

function LoggedCard({ message }: { message: ChatMessage }) {
  const l = message.logged!
  return (
    <section aria-label="Logged" className={`flex w-full items-center justify-between gap-3 rounded-card px-5 py-3 ${l.undone ? 'bg-soft text-muted' : 'on-green bg-card text-ink'}`}>
      <p className={`text-base font-medium ${l.undone ? 'line-through' : ''}`}>
        Logged to {mealName(l.meal)}, {l.count} {l.count === 1 ? 'item' : 'items'}, {num(l.calories)} cal
      </p>
      {l.undone ? (
        <span className="shrink-0 text-sm">Taken back</span>
      ) : (
        <Button size="md" variant="soft" onClick={() => void undoLogged(message.id!)}>
          Undo
        </Button>
      )}
    </section>
  )
}

function TodayCard() {
  const entries = useLiveQuery(() => db.entries.where('date').equals(todayStr()).sortBy('createdAt'), []) ?? []
  const total = entries.reduce((a, e) => ({ calories: a.calories + e.calories, protein: a.protein + e.protein }), { calories: 0, protein: 0 })
  return (
    <section aria-label="Today so far" className="w-full rounded-card bg-card px-5 py-4">
      <p className="text-sm font-strong">Today so far</p>
      {!entries.length && <p className="mt-1 text-sm">Nothing logged yet today.</p>}
      {MEALS.map((m) => {
        const these = entries.filter((e) => e.meal === m)
        if (!these.length) return null
        return (
          <div key={m} className="mt-2">
            <p className="text-xs font-bold text-muted">{mealName(m)}</p>
            <ul className="text-sm">
              {these.map((e) => (
                <li key={e.id} className="flex justify-between gap-2 py-0.5">
                  <span className="min-w-0 truncate">{e.name}</span>
                  <span className="shrink-0 tabular-nums text-muted">{num(e.calories)} cal</span>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
      {!!entries.length && (
        <p className="mt-2 pt-2 text-sm font-extrabold">
          {num(total.calories)} cal, {num(total.protein)} g protein
        </p>
      )}
    </section>
  )
}

/** What the buttons under a message can do: open the camera, or scan the label for a barcode. */
const Offers = createContext<{ takePhoto: () => void; scanLabel: (barcode?: string) => void } | null>(null)

function OfferButtons({ offer }: { offer: NonNullable<ChatMessage['offer']> }) {
  const act = useContext(Offers)
  if (!act) return null
  const pill = 'h-11 rounded-full bg-accent-soft px-4.5 text-sm font-medium text-blue-ink'
  return (
    <div className="flex flex-wrap gap-2">
      {offer.photo && (
        <button onClick={act.takePhoto} className={pill}>
          Take a photo
        </button>
      )}
      {offer.label && (
        <button onClick={() => act.scanLabel(offer.barcode)} className={pill}>
          Scan the label
        </button>
      )}
    </div>
  )
}

/** The day's hello, drawn live from the same "left today" as the bars at the top. */
function Greeting({ message, hello }: { message: ChatMessage; hello: string }) {
  const day = useLiveQuery(() => dayLeft(message.date), [message.date])
  const name = useLiveQuery(() => myName(), [], null)
  const text = day && name !== null ? greetingWords(hello, name, day) : message.text
  return <p className="max-w-[85%] rounded-card rounded-bl-lg bg-card px-4 py-3 text-base whitespace-pre-wrap">{text}</p>
}

function Message({ message }: { message: ChatMessage }) {
  const hello = message.greeting ?? oldGreeting(message)
  if (hello) return <Greeting message={message} hello={hello} />
  if (message.draft) return <DraftCard message={message} />
  if (message.logged) return <LoggedCard message={message} />
  if (message.today) return <TodayCard />
  if (message.from === 'me')
    return (
      <div className="ml-auto flex max-w-[85%] flex-col items-end gap-1">
        {message.photo && <img src={message.photo} alt="Photo I sent" className="max-h-48 rounded-card object-cover" />}
        {message.text && <p className="rounded-card rounded-br-lg bg-bubble px-4 py-3 text-base whitespace-pre-wrap text-on-brand">{message.text}</p>}
      </div>
    )
  const bubble = <p className="max-w-[85%] rounded-card rounded-bl-lg bg-card px-4 py-3 text-base whitespace-pre-wrap">{message.text}</p>
  if (!message.offer) return bubble
  return (
    <div className="flex w-full flex-col items-start gap-2">
      {bubble}
      <OfferButtons offer={message.offer} />
    </div>
  )
}

const chipsFor = (meal: Meal, canUndo: boolean): string[] => [`Log my usual ${meal}`, "What's left today?", 'Show today', ...(canUndo ? ['Undo'] : [])]

interface Props {
  onClose: () => void
  /** Put the cursor in the message box at once, so typing can start straight away. */
  focusOnOpen?: boolean
  onUsuals: () => void
  onSearch: () => void
  onRecipe: () => void
  onQuickAdd: () => void
  /** Log food, with the box for a list to check. */
  onWays: () => void
}

/** Log food by talking: type it, say it, or point the camera at it. It opens from Log food. */
export default function ChatScreen({ onClose, focusOnOpen = false, onUsuals, onSearch, onRecipe, onQuickAdd, onWays }: Props) {
  const today = todayStr()
  const messages = useLiveQuery(() => db.chat.where('date').equals(today).sortBy('at'), [today])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [photoProblem, setPhotoProblem] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const messageBox = useRef<HTMLTextAreaElement>(null)
  const [logging, setLogging] = useState(false)
  const voice = useVoice((said) => setText((now) => (now.trim() ? `${now.trim()} ${said}` : said).slice(0, MAX_CHAT_TEXT)))
  const [moreOpen, setMoreOpen] = useState(false)
  const scanner = useScanner((food, via) => void scannedDraft(food, via), {
    barcode: (code) => void scanMissed('barcode', code),
    label: () => void scanMissed('label'),
  })

  useEffect(() => void greetOnce(today), [today])

  // Opened from the chat bar: the bar's own box already has the keyboard up, and moving the cursor from one
  // box to another keeps it up, on Android and in a browser. A second try covers a slow first paint.
  useEffect(() => {
    if (!focusOnOpen) return
    const go = () => messageBox.current?.focus({ preventScroll: true })
    go()
    const again = requestAnimationFrame(go)
    return () => cancelAnimationFrame(again)
  }, [focusOnOpen])

  // The message box grows with the words: one line when empty, up to about five, then it scrolls.
  useLayoutEffect(() => {
    const box = messageBox.current
    if (!box) return
    box.style.height = 'auto'
    // Empty, it is one line, even when the hint inside would need two.
    if (!text) return void (box.style.height = '')
    box.style.height = `${Math.min(box.scrollHeight + 2, 128)}px`
  }, [text])

  // Always stay at the newest message: when one arrives, and when a card grows or the window changes size.
  const atBottom = useRef(true)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    atBottom.current = true
  }, [messages?.length, messages?.at(-1)?.id, busy])
  useEffect(() => {
    const el = scroller.current
    const content = el?.firstElementChild
    if (!el || !content) return
    const onScroll = () => void (atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40)
    const keep = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight
    })
    keep.observe(content)
    keep.observe(el)
    el.addEventListener('scroll', onScroll)
    return () => {
      keep.disconnect()
      el.removeEventListener('scroll', onScroll)
    }
  }, [])

  const draft = messages?.filter((m) => m.draft?.status === 'open').at(-1)
  const hasDraft = !!draft
  const canUndo = !!messages?.some((m) => m.logged && !m.logged.undone)

  const go = async (words: string, photo?: File) => {
    if (busy) return
    setBusy(true)
    setPhotoProblem('')
    try {
      const prepared = photo ? await preparePhoto(photo) : undefined
      await send(words, prepared)
    } catch {
      setPhotoProblem("That photo couldn't be opened. Try another one.")
    } finally {
      setBusy(false)
    }
  }

  const onPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) void go(text.trim(), file).then(() => setText(''))
  }

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    const words = text.trim()
    if (!words) return
    setText('')
    void go(words)
  }

  return (
    <Offers.Provider value={{ takePhoto: () => cameraInput.current?.click(), scanLabel: (barcode) => scanner.openLabel(barcode) }}>
    <div className="on-page fixed inset-0 z-40 mx-auto flex flex-col bg-page text-ink md:max-w-app desk:left-rail desk:mx-0 desk:max-w-none!" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <ScreenHeader title="Chat" onBack={onClose} right={<MenuButton label="More ways" onClick={() => setMoreOpen(true)} />} />
      {/* For someone with a health coach: who set the macros, the day's plan and Log weight. */}
      <div className="px-page pb-1 empty:hidden">
        <CoachedRow line />
      </div>

      <div ref={scroller} role="log" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto px-page py-2">
        <div className="mx-auto flex min-h-full max-w-2xl flex-col items-start justify-end gap-3">
          {messages?.map((m) => <Message key={m.id} message={m} />)}
          {busy && (
            <p className="rounded-card rounded-bl-lg bg-card px-4 py-3 text-base">
              <LoadingWords label="Working on it" variant="inline" />
            </p>
          )}
        </div>
      </div>

      <div className="bg-page" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="mx-auto max-w-2xl">
          <div aria-label="Suggestions" className="flex gap-2 overflow-x-auto px-page pt-1 pb-2 short:hidden">
            <button onClick={onUsuals} className="h-11 shrink-0 rounded-full bg-accent-soft px-4.5 text-sm font-medium text-blue-ink">
              Your usuals
            </button>
            {chipsFor(mealForNow(), canUndo).map((c) => (
              <button key={c} onClick={() => void go(c)} disabled={busy} className="h-11 shrink-0 rounded-full bg-soft px-4.5 text-sm font-medium disabled:opacity-40">
                {c}
              </button>
            ))}
          </div>
          {photoProblem && (
            <p role="alert" className="mx-page mb-2 rounded-control bg-danger-soft px-4 py-2 text-sm text-pink-ink">
              {photoProblem}
            </p>
          )}
          <div className="px-page empty:hidden">
            <VoiceStatus state={voice.state} />
          </div>
          {draft && (
            <div className="px-page py-2 short:py-1">
              <BigButton
                disabled={logging || busy || !draft.draft!.rows.some((r) => r.macros)}
                onClick={async () => {
                  setLogging(true)
                  await logDraft(draft.id!)
                  setLogging(false)
                }}
              >
                <CheckIcon />
                Log it
              </BigButton>
            </div>
          )}
          <form onSubmit={submit} className="px-page pt-1 pb-4 short:pb-2">
            <input ref={photoInput} type="file" accept="image/*" aria-label="Photo file" className="hidden" onChange={onPhoto} />
            {/* Opens the camera itself, for a meal photo. */}
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" aria-label="Camera photo" className="hidden" onChange={onPhoto} />
            {/* Grows with the words, up to about five lines, then scrolls (asked Dec 15 2026). Enter sends. */}
            <div className="flex min-h-14 items-end rounded-[1.75rem] bg-soft py-1.5 pr-1.5 pl-5">
              <textarea
                ref={messageBox}
                value={text}
                rows={1}
                onChange={(e) => setText(e.target.value.slice(0, MAX_CHAT_TEXT))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    submit()
                  }
                }}
                placeholder={hasDraft ? 'Change something' : 'What did you eat?'}
                aria-label="Message"
                enterKeyHint="send"
                className="block h-11 max-h-32 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-2.5 text-base leading-6 outline-none placeholder:text-muted"
              />
              {text.trim() ? (
                <button type="submit" disabled={busy} aria-label="Send" className="ml-1 flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand disabled:opacity-40">
                  <ArrowUpIcon />
                </button>
              ) : (
                <>
                  <button type="button" onClick={voice.toggle} disabled={busy || voice.state.kind === 'working'} aria-label="Speak" aria-pressed={voice.state.kind === 'listening'} className={`${boxButton} ${voice.state.kind === 'listening' ? 'bg-accent-soft text-blue-ink' : 'text-muted'}`}>
                    <MicIcon />
                  </button>
                  <button type="button" onClick={scanner.openBarcode} disabled={busy} aria-label="Scan a barcode" className={`${boxButton} text-muted`}>
                    <BarcodeIcon />
                  </button>
                  <button type="button" onClick={() => cameraInput.current?.click()} disabled={busy} aria-label="Take a photo" className={`${boxButton} text-muted`}>
                    <CameraIcon />
                  </button>
                </>
              )}
            </div>
          </form>
        </div>
      </div>
      {moreOpen && (
        <MenuSheet
          label="More ways"
          onClose={() => setMoreOpen(false)}
          items={[
            { label: 'Your usuals and saved meals', icon: <StarIcon />, onPick: onUsuals },
            { label: 'Find a food', icon: <SearchIcon />, onPick: onSearch },
            { label: 'Choose from photos', icon: <ImageIcon />, onPick: () => photoInput.current?.click() },
            { label: 'Scan a label', icon: <LabelIcon />, onPick: () => scanner.openLabel() },
            { label: 'Recipe from a link', icon: <LinkIcon />, onPick: onRecipe },
            { label: 'Type just the numbers', icon: <NumbersIcon />, onPick: onQuickAdd },
            { label: 'Write a list and check it', icon: <PencilIcon />, onPick: onWays },
          ]}
        />
      )}
      {scanner.layer}
    </div>
    </Offers.Provider>
  )
}

const boxButton = 'flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40'

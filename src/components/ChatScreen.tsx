import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AppLogo } from './MacroRing.tsx'
import LoadingWords from './LoadingWords.tsx'
import UpdateBanner from './UpdateBanner.tsx'
import { PlusIcon } from './icons.tsx'
import ChatMoreSheet, { type MoreChoice } from './ChatMoreSheet.tsx'
import { useScanner } from './ScanButtons.tsx'
import { ClientsSwitch, CoachedRow } from './HealthCoach.tsx'
import { db, MEALS, saveSettings, type ChatMessage, type DraftRow, type Meal, type UiMode } from '../services/db.ts'
import { todayStr } from '../services/dates.ts'
import { dayLeft, draftTotal, editDraft, greetingWords, greetOnce, logDraft, myName, oldGreeting, MAX_CHAT_TEXT, mealName, preparePhoto, scanMissed, scannedDraft, send, setDraftMeal, swapDraftFood, undoLogged } from '../services/chat.ts'
import FoodPicker from './FoodPicker.tsx'
import AssumedNote from './AssumedNote.tsx'
import { foodById } from '../services/myFoods.ts'
import { mealForNow } from '../services/mealTimes.ts'

const num = (n: number): string => Math.round(n).toLocaleString('en-US')

/** "3 pieces", "2 slices", "1 cup"; short units such as g, oz and tbsp stay as they are. */
const unitWord = (unit: string, amount: number): string => (amount !== 1 && /^(piece|slice|serving|egg|cup|small|medium|large)$/.test(unit) ? (unit === 'small' || unit === 'medium' || unit === 'large' ? unit : `${unit}s`) : unit)

/** Chat | Classic. The choice is saved with the person's profile, so it follows them to every device. */
export function ModeSwitch({ mode, onChange }: { mode: UiMode; onChange?: (mode: UiMode) => void }) {
  const pick = (m: UiMode) => {
    onChange?.(m)
    void saveSettings({ uiMode: m })
  }
  const item = (m: UiMode, label: string) => (
    <button onClick={() => pick(m)} aria-pressed={mode === m} className={`rounded-full px-3 py-1 text-xs font-bold ${mode === m ? 'bg-brand text-card' : 'text-muted'}`}>
      {label}
    </button>
  )
  return (
    <div role="group" aria-label="How the app looks" className="flex shrink-0 rounded-full border border-line bg-card p-0.5">
      {item('chat', 'Chat')}
      {item('classic', 'Classic')}
    </div>
  )
}

function Bar({ label, left, goal, eaten, unit }: { label: string; left: number; goal: number; eaten: number; unit: string }) {
  const share = goal > 0 ? Math.min(1, Math.max(0, eaten / goal)) : 0
  return (
    <div className="min-w-0 flex-1" aria-label={`${label}: ${left >= 0 ? `${num(left)}${unit} left` : `${num(-left)}${unit} over`} of ${num(goal)}${unit}`}>
      <div className="flex justify-between text-[11px] text-muted">
        <span className="font-bold text-ink">{label}</span>
        <span>{left >= 0 ? `${num(left)}${unit} left` : `${num(-left)}${unit} over`}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-soft">
        <div className={`h-full rounded-full ${left < 0 ? 'bg-chart-over' : 'bg-accent'}`} style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  )
}

/** Small words under a draft row saying where its numbers came from. */
function RowTags({ r }: { r: DraftRow }) {
  const tag = 'ml-1 inline-block rounded-full px-1.5 py-px text-[10px] font-bold'
  if ((!r.usual || r.assumed) && !r.estimate && !r.via && !r.unfinished) return null
  return (
    <span className="-ml-1 block">
      {r.usual && !r.assumed && <span className={`${tag} bg-soft text-brand`}>Your usual{r.usualAmount ? ' · usual amount' : ''}</span>}
      {r.estimate && <span className={`${tag} bg-highlight text-warn`}>AI estimate</span>}
      {r.unfinished && <span className={`${tag} bg-highlight text-warn`}>Recipe not finished</span>}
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
    <section aria-label="Draft" className={`w-full rounded-card border bg-card shadow-card ${open ? 'border-line' : 'border-line opacity-70'}`}>
      <header className="flex items-center justify-between gap-2 px-card pt-3">
        <div>
          <p className="text-eyebrow font-bold uppercase tracking-wider text-warn">{draft.status === 'logged' ? 'Logged' : draft.status === 'replaced' ? 'Older draft' : 'Draft · Not logged yet'}</p>
        </div>
        {open ? (
          <select aria-label="Meal" value={draft.meal} onChange={(e) => void setDraftMeal(message.id!, e.target.value as Meal)} className="rounded-control border border-line bg-card px-2 py-1 text-xs font-bold">
            {MEALS.map((m) => (
              <option key={m} value={m}>
                {mealName(m)}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-xs font-bold text-muted">{mealName(draft.meal)}</span>
        )}
      </header>
      {message.text && <p className="px-card pt-1 text-sm">{message.text}</p>}
      <table className="mt-2 w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] text-muted">
            <th className="py-1 pl-card font-medium">Food</th>
            <th className="py-1 text-right font-medium">Cal</th>
            <th className="py-1 pr-card text-right font-medium">Protein</th>
          </tr>
        </thead>
        <tbody>
          {draft.rows.map((r, i) => (
            <tr key={i} data-changed={r.changed ? 'yes' : undefined} className={`border-t border-line align-top ${r.changed ? 'bg-highlight' : ''}`}>
              <td className="py-2 pl-card">
                {open && !editing ? (
                  <button onClick={() => setPicking(i)} aria-label={`Change ${r.food ?? r.name}`} className="block text-left font-bold underline decoration-line decoration-dotted underline-offset-4">
                    {r.food ?? r.name}
                    <RowTags r={r} />
                  </button>
                ) : (
                  <span className="block font-bold">
                    {r.food ?? r.name}
                    <RowTags r={r} />
                  </span>
                )}
                {editing ? (
                  <span className="mt-1 flex items-center gap-2">
                    <input aria-label={`Grams of ${r.food ?? r.name}`} inputMode="decimal" value={grams[i] ?? ''} disabled={grams[i] === null} onChange={(e) => setGrams(grams.map((g, k) => (k === i ? e.target.value.replace(/[^\d.]/g, '') : g)))} className="w-20 rounded-control border border-line px-2 py-1 text-sm" />
                    <span className="text-xs text-muted">g</span>
                    <button onClick={() => setGrams(grams.map((g, k) => (k === i ? (g === null ? String(r.grams) : null) : g)))} className="text-xs font-bold text-danger">
                      {grams[i] === null ? 'Keep' : 'Remove'}
                    </button>
                  </span>
                ) : (
                  <span className="block text-xs text-muted">
                    {r.unit === 'g' ? `${num(r.grams)} g` : `${r.amount} ${unitWord(r.unit, r.amount)} · ${num(r.grams)} g`}
                    {!r.macros && (open ? ' · no numbers yet. Tap the name to pick a food or type the numbers' : ' · no numbers, not counted')}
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
              </td>
              <td className="py-2 text-right tabular-nums">{r.macros ? num(r.macros.calories) : '–'}</td>
              <td className="py-2 pr-card text-right tabular-nums">{r.macros ? `${num(r.macros.protein)} g` : '–'}</td>
            </tr>
          ))}
          <tr className="border-t border-line font-extrabold">
            <td className="py-2 pl-card">Total</td>
            <td className="py-2 text-right tabular-nums">{num(total.calories)}</td>
            <td className="py-2 pr-card text-right tabular-nums">{num(total.protein)} g</td>
          </tr>
        </tbody>
      </table>
      {open && draft.rows.some((r) => r.unfinished) && (
        <p data-testid="unfinished-note" className="px-card pb-2 text-xs text-muted">
          <span className="font-bold text-warn">Recipe not finished</span> means the recipe isn't marked finished in My Foods, often because an ingredient isn't linked to a food yet. That doesn't change its numbers here: its saved calories per serving are used as they are. You can finish it in My Foods.
        </p>
      )}
      {open && (
        <div className="flex gap-2 px-card pt-1 pb-3">
          {editing ? (
            <>
              <button onClick={() => void saveEdit()} disabled={busy} className="h-10 flex-1 rounded-control bg-brand text-sm font-bold text-card disabled:opacity-40">
                Done
              </button>
              <button onClick={() => setEditing(false)} className="h-10 flex-1 rounded-control border border-line text-sm font-bold">
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                onClick={async () => {
                  setBusy(true)
                  await logDraft(message.id!)
                  setBusy(false)
                }}
                disabled={busy || !draft.rows.some((r) => r.macros)}
                className="h-10 flex-1 rounded-control bg-brand text-sm font-bold text-card disabled:opacity-40"
              >
                Log it
              </button>
              <button onClick={startEdit} disabled={!draft.rows.length} className="h-10 flex-1 rounded-control bg-soft text-sm font-bold text-brand disabled:opacity-40">
                Edit
              </button>
            </>
          )}
        </div>
      )}
      {!open && <div className="pb-2" />}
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
    <section aria-label="Logged" className="flex w-full items-center justify-between gap-3 rounded-card border border-line bg-soft px-card py-3">
      <p className={`text-sm font-bold ${l.undone ? 'text-muted line-through' : 'text-brand'}`}>
        Logged to {mealName(l.meal)} · {l.count} {l.count === 1 ? 'item' : 'items'} · {num(l.calories)} cal
      </p>
      {l.undone ? <span className="text-xs text-muted">Taken back</span> : (
        <button onClick={() => void undoLogged(message.id!)} className="rounded-control border border-line bg-card px-3 py-1.5 text-xs font-bold">
          Undo
        </button>
      )}
    </section>
  )
}

function TodayCard() {
  const entries = useLiveQuery(() => db.entries.where('date').equals(todayStr()).sortBy('createdAt'), []) ?? []
  const total = entries.reduce((a, e) => ({ calories: a.calories + e.calories, protein: a.protein + e.protein }), { calories: 0, protein: 0 })
  return (
    <section aria-label="Today so far" className="w-full rounded-card border border-line bg-card px-card py-3 shadow-card">
      <p className="text-eyebrow font-bold uppercase tracking-wider text-muted">Today so far</p>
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
        <p className="mt-2 border-t border-line pt-2 text-sm font-extrabold">
          {num(total.calories)} cal · {num(total.protein)} g protein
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
  const pill = 'rounded-full border border-line bg-card px-3 py-1.5 text-xs font-bold text-brand'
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
  return <p className="max-w-[85%] rounded-card border border-line bg-card px-3.5 py-2 text-sm whitespace-pre-wrap">{text}</p>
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
        {message.photo && <img src={message.photo} alt="Photo I sent" className="max-h-48 rounded-card border border-line object-cover" />}
        {message.text && <p className="rounded-card bg-bubble px-3.5 py-2 text-sm whitespace-pre-wrap text-ink">{message.text}</p>}
      </div>
    )
  const bubble = <p className="max-w-[85%] rounded-card border border-line bg-card px-3.5 py-2 text-sm whitespace-pre-wrap">{message.text}</p>
  if (!message.offer) return bubble
  return (
    <div className="flex w-full flex-col items-start gap-2">
      {bubble}
      <OfferButtons offer={message.offer} />
    </div>
  )
}

const chipsFor = (meal: Meal, hasDraft: boolean, canUndo: boolean): string[] => [
  ...(hasDraft ? ['Log it'] : []),
  `Log my usual ${meal}`,
  "What's left today?",
  'Show today',
  ...(canUndo ? ['Undo'] : []),
]

interface Props {
  mode: UiMode
  onMode: (mode: UiMode) => void
  /** shown over the Classic tabs, with a way to close it */
  onClose?: () => void
  /** Put the cursor in the message box at once, so typing can start straight away. */
  focusOnOpen?: boolean
}

/** Log food by talking. The default way to use the app. */
export default function ChatScreen({ mode, onMode, onClose, focusOnOpen = false }: Props) {
  const today = todayStr()
  const messages = useLiveQuery(() => db.chat.where('date').equals(today).sortBy('at'), [today])
  // Anything logged anywhere moves the bars at once.
  const left = useLiveQuery(() => dayLeft(today), [today])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [photoProblem, setPhotoProblem] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const messageBox = useRef<HTMLTextAreaElement>(null)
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

  const hasDraft = !!messages?.some((m) => m.draft?.status === 'open')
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

  /** Each choice runs straight from the tap, so Android lets the camera and photo picker open. */
  const pick = (choice: MoreChoice) => {
    setMoreOpen(false)
    if (choice === 'barcode') scanner.openBarcode()
    else if (choice === 'label') scanner.openLabel()
    else if (choice === 'camera') cameraInput.current?.click()
    else photoInput.current?.click()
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
    <div className="relative flex h-full flex-col bg-page" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <header className="border-b border-line bg-page px-page pt-3 pb-3">
        <div className="mx-auto flex max-w-2xl items-center gap-2">
          <AppLogo className="size-7 shrink-0" />
          <h1 className="min-w-0 flex-1 truncate text-title font-extrabold tracking-tight">Fuel Log</h1>
          {/* Opened from the floating button, this is plainly the chat: only the ×, no switch that reads "Classic". */}
          {!onClose && <ModeSwitch mode={mode} onChange={onMode} />}
          {onClose && (
            <button onClick={onClose} aria-label="Close chat" className="ml-1 flex size-8 items-center justify-center rounded-full text-xl text-muted">
              ×
            </button>
          )}
        </div>
        {left && (
          <div className="mx-auto mt-3 flex max-w-2xl gap-4">
            <Bar label="Calories" left={left.left.calories} goal={left.goal.calories} eaten={left.eaten.calories} unit="" />
            <Bar label="Protein" left={left.left.protein} goal={left.goal.protein} eaten={left.eaten.protein} unit=" g" />
          </div>
        )}
        {!onClose && (
          <div className="mx-auto mt-2 max-w-2xl space-y-2 empty:hidden">
            <CoachedRow line />
            <ClientsSwitch />
            <UpdateBanner />
          </div>
        )}
      </header>

      <div ref={scroller} role="log" aria-label="Conversation" className="flex-1 overflow-y-auto px-page py-4">
        <div className="mx-auto flex max-w-2xl flex-col items-start gap-3">
          {messages?.map((m) => <Message key={m.id} message={m} />)}
          {busy && (
            <p className="rounded-card border border-line bg-card px-3.5 py-2 text-sm shadow-card">
              <LoadingWords label="Working on it" variant="inline" />
            </p>
          )}
        </div>
      </div>

      <div className="border-t border-line bg-page" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="mx-auto max-w-2xl">
          <div aria-label="Suggestions" className="flex gap-2 overflow-x-auto px-page pt-2 pb-1">
            {chipsFor(mealForNow(), hasDraft, canUndo).map((c) => (
              <button key={c} onClick={() => void go(c)} disabled={busy} className="shrink-0 rounded-full border border-line bg-card px-3 py-1.5 text-xs font-bold text-brand disabled:opacity-40">
                {c}
              </button>
            ))}
          </div>
          {photoProblem && <p role="alert" className="mx-page mt-1 rounded-control bg-danger-soft px-3 py-2 text-xs text-danger">{photoProblem}</p>}
          <form onSubmit={submit} className="flex items-end gap-2 px-page pt-1 pb-3">
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              aria-label="Photo file"
              className="hidden"
              onChange={onPhoto}
            />
            {/* Opens the camera itself, for a meal photo. */}
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" aria-label="Camera photo" className="hidden" onChange={onPhoto} />
            <button type="button" onClick={() => setMoreOpen(true)} disabled={busy} aria-label="More options" aria-haspopup="menu" aria-expanded={moreOpen} className="flex size-10 shrink-0 items-center justify-center rounded-full bg-soft text-brand disabled:opacity-40">
              <PlusIcon className="size-5" />
            </button>
            {/* Grows with the words, up to about five lines, then scrolls (asked Dec 15 2026). Enter sends. */}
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
              placeholder={hasDraft ? 'Change it, or say "log it"' : 'What did you eat?'}
              aria-label="Message"
              enterKeyHint="send"
              className="block max-h-32 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto h-10 rounded-[1.25rem] border border-line bg-card px-4 py-[7px] text-base leading-6 outline-none focus:border-accent"
            />
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="flex h-10 shrink-0 items-center justify-center rounded-full bg-brand px-4 text-sm font-bold text-card disabled:opacity-40">
              Send
            </button>
          </form>
          {onClose && (
            <p className="px-page pb-3 text-center">
              <button
                type="button"
                onClick={() => {
                  void saveSettings({ uiMode: 'chat' })
                  onMode('chat')
                }}
                className="text-xs font-bold text-accent underline underline-offset-4"
              >
                Open in Chat every time
              </button>
            </p>
          )}
        </div>
      </div>
      {moreOpen && <ChatMoreSheet onPick={pick} onClose={() => setMoreOpen(false)} />}
      {scanner.layer}
    </div>
    </Offers.Provider>
  )
}

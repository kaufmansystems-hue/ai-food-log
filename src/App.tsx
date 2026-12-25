import { useEffect, useRef, useState } from 'react'
import LoadingWords from './components/LoadingWords.tsx'
import Sidebar from './components/Sidebar.tsx'
import TabBar, { type Tab } from './components/TabBar.tsx'
import TodayScreen from './components/TodayScreen.tsx'
import SearchScreen from './components/SearchScreen.tsx'
import MyFoodsScreen from './components/MyFoodsScreen.tsx'
import SettingsScreen from './components/SettingsScreen.tsx'
import ProgressScreen from './components/ProgressScreen.tsx'
import FastingScreen, { type FastingView } from './components/FastingScreen.tsx'
import FastWatcher from './components/FastWatcher.tsx'
import CoachScreen from './components/Coach.tsx'
import ClientsScreen from './components/ClientsScreen.tsx'
import NutrientsScreen from './components/NutrientsScreen.tsx'
import { onOpenClients } from './services/coaching.ts'
import { keepMicrosFilled, onOpenNutrients } from './services/micros.ts'
import { onOpenCoach, type CoachView } from './services/coachNav.ts'
import { DotsContext } from './components/FoodDot.tsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { getSettings, type UiMode } from './services/db.ts'
import ChatScreen from './components/ChatScreen.tsx'
import { ArrowUpIcon, GearIcon, SearchIcon } from './components/icons.tsx'
import { TroubleDot, useBackupTrouble } from './services/backupHealth.tsx'
import { FamilyChoice, SignIn } from './components/Gate.tsx'
import { isDesktop, useDesktop } from './services/desktop.ts'
import { openProfileId } from './services/db.ts'
import { anyWindowOpen, closeTopWindow, listenForBackButton } from './services/native.ts'
import { useGate } from './services/session.ts'

/** The main screens that get the slim top bar once scrolled down. */
const SLIM_TITLES: Partial<Record<Tab, string>> = { today: 'Today', fasting: 'Fasting', progress: 'Progress', foods: 'My Foods' }

/** How the app opens. Test copies open on Classic, so the older tests still find the tabs; the chat tests add ?chat. */
const DEFAULT_MODE: UiMode = import.meta.env.MODE === 'test' && !/[?&]chat\b/.test(location.search) ? 'classic' : 'chat'

/** Signing in comes first. Each person gets a fresh copy of the screens, so nothing of anyone else's can stay on them. */
export default function App() {
  const gate = useGate()
  if (gate === 'signin') return <SignIn />
  if (gate === 'family') return <FamilyChoice />
  if (gate === 'loading') return <Opening />
  return <Screens key={openProfileId()} />
}

/** While the app opens, or switches person. */
export function Opening() {
  return (
    <div className="flex h-full items-center justify-center px-page">
      <LoadingWords label="Opening the app" className="max-w-sm" />
    </div>
  )
}

function Screens() {
  const [tab, setTab] = useState<Tab>('today')
  /** Words from Search to hand to the AI on Today. */
  const [describe, setDescribe] = useState<string | null>(null)
  const [fastingView, setFastingView] = useState<FastingView>('main')
  const [coachView, setCoachView] = useState<CoachView>('setup')
  /** Where Back goes from a coach screen. */
  const coachFrom = useRef<Tab>('today')
  /** Words to search for when Search opens, such as a food from the guide. */
  const [searchFor, setSearchFor] = useState<{ text: string; at: number } | null>(null)
  const desktop = useDesktop()
  const settings = useLiveQuery(getSettings)
  const dots = { on: settings?.foodDots === true, fat: settings?.fatFastMode === true }
  /** Where Back goes from the Log screen. */
  const cameFrom = useRef<Tab>('today')
  /** Chat is how the app opens, unless this person picked Classic. Shown at once, before their choice loads. */
  const [mode, setMode] = useState<UiMode | null>(null)
  const savedMode = settings?.uiMode ?? DEFAULT_MODE
  const shownMode = mode ?? (settings ? savedMode : DEFAULT_MODE)
  useEffect(() => setMode(null), [savedMode])
  /** The chat opened from Classic with the floating button. */
  const [chatOpen, setChatOpen] = useState(false)
  /** My clients, for people who coach. It covers everything, in the chat and in Classic. */
  const [clientsOpen, setClientsOpen] = useState(false)
  useEffect(() => onOpenClients(() => setClientsOpen(true)), [])
  /** Vitamins and minerals, over everything too. */
  const [nutrientsOpen, setNutrientsOpen] = useState(false)
  useEffect(keepMicrosFilled, [])
  useEffect(() => onOpenNutrients(() => setNutrientsOpen(true)), [])
  const chatBar = useRef<HTMLInputElement>(null)
  /** Scrolled past the big header: show the slim bar at the top, with search and settings. */
  const [slim, setSlim] = useState(false)
  const backupTrouble = useBackupTrouble()
  const chatOpenNow = useRef(chatOpen)
  chatOpenNow.current = chatOpen

  // The phone's Back button: leave the Log screen, then return to Today, then leave the app.
  const tabNow = useRef(tab)
  tabNow.current = tab
  const viewNow = useRef(fastingView)
  viewNow.current = fastingView
  const coachNow = useRef(coachView)
  coachNow.current = coachView

  // Coach screens open from Settings, Today, Progress and a food's amount box.
  useEffect(
    () =>
      onOpenCoach((view) => {
        if (tabNow.current !== 'coach') coachFrom.current = tabNow.current === 'log' ? 'today' : tabNow.current
        setCoachView(view)
        setTab('coach')
      }),
    [],
  )
  useEffect(() => {
    const stop = listenForBackButton(() => {
      if (chatOpenNow.current) {
        setChatOpen(false)
        return true
      }
      if (tabNow.current === 'today') return false
      // In the fasting tab: a guide page goes back to the Guide list, anything else back to Now, then Now to Today.
      if (tabNow.current === 'fasting' && viewNow.current !== 'main') {
        setFastingView(typeof viewNow.current === 'object' && 'page' in viewNow.current ? 'guide' : 'main')
        return true
      }
      if (tabNow.current === 'coach') {
        if (coachNow.current === 'history' && coachFrom.current !== 'settings') setCoachView('checkin')
        else setTab(coachFrom.current)
        return true
      }
      setTab(tabNow.current === 'log' ? cameFrom.current : 'today')
      return true
    })
    return () => void stop.then((run) => run())
  }, [])

  // Keyboard shortcuts on a computer: Escape closes, "/" goes to search. Enter is handled by each screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isDesktop()) return
      if (e.key === 'Escape') {
        if (chatOpenNow.current && !anyWindowOpen()) {
          setChatOpen(false)
          return
        }
        if (!closeTopWindow() && tabNow.current === 'log') setTab(cameFrom.current)
        return
      }
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || anyWindowOpen()) return
      if ((e.target as Element).closest?.('input, textarea, select')) return
      e.preventDefault()
      if (tabNow.current === 'foods' || tabNow.current === 'search') document.querySelector<HTMLInputElement>('main input')?.focus()
      else setTab('search')
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const openLog = () => {
    if (tab !== 'log') cameFrom.current = tab
    setTab('log')
  }

  const openFasting = (view: FastingView = 'main') => {
    setFastingView(view)
    setTab('fasting')
  }

  if (shownMode === 'chat')
    return (
      <div className="h-full">
        <ChatScreen mode="chat" onMode={setMode} />
        {clientsOpen && <ClientsScreen onClose={() => setClientsOpen(false)} />}
        {nutrientsOpen && <NutrientsScreen onClose={() => setNutrientsOpen(false)} />}
        <FastWatcher />
      </div>
    )

  return (
    <DotsContext.Provider value={dots}>
    <div className="mx-auto flex h-full md:max-w-app flex-col desk:max-w-none! desk:flex-row">
      {desktop && <Sidebar active={tab} onChange={(t) => (t === 'fasting' ? openFasting() : setTab(t))} onLog={openLog} />}
      <main onScroll={(e) => setSlim(e.currentTarget.scrollTop > 72)} className="flex-1 overflow-y-auto desk:min-w-0 desk:pb-28!" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: tab === 'log' ? 'calc(6.5rem + env(safe-area-inset-bottom))' : 'calc(10rem + env(safe-area-inset-bottom))' }}>
        <div>
          {(tab === 'today' || tab === 'log') && (
            <TodayScreen describe={describe} onDescribed={() => setDescribe(null)} logOpen={tab === 'log'} onBackFromLog={() => setTab(cameFrom.current)} onLogged={() => setTab('today')} onOpenSearch={() => setTab('search')} onOpenSettings={() => setTab('settings')} onOpenFasting={() => openFasting()} />
          )}
          {tab === 'search' && (
            <SearchScreen
              key={searchFor?.at ?? 0}
              initial={searchFor?.text}
              onDescribe={(text) => {
                setDescribe(text)
                setTab('today')
              }}
            />
          )}
          {tab === 'progress' && <ProgressScreen />}
          {tab === 'fasting' && (
            <FastingScreen
              view={fastingView}
              onView={setFastingView}
              onLog={openLog}
              onSearch={(text) => {
                setSearchFor({ text, at: Date.now() })
                setTab('search')
              }}
            />
          )}
          {tab === 'foods' && <MyFoodsScreen />}
          {tab === 'settings' && <SettingsScreen />}
          {tab === 'coach' && <CoachScreen view={coachView} onView={setCoachView} onBack={() => setTab(coachFrom.current)} />}
        </div>
      </main>
      {!desktop && slim && SLIM_TITLES[tab] && (
        <header
          aria-label="Top bar"
          className="fixed inset-x-0 top-0 z-30 border-b border-line bg-page/95 backdrop-blur"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <div className="mx-auto flex h-12 items-center justify-between gap-3 px-page md:max-w-app">
            <span className="min-w-0 truncate text-sm font-bold">{SLIM_TITLES[tab]}</span>
            <span className="flex shrink-0 items-center gap-1">
              <button aria-label="Search foods" onClick={() => setTab('search')} className="flex size-10 items-center justify-center rounded-control text-ink">
                <SearchIcon className="size-5" />
              </button>
              <button aria-label="Open settings" onClick={() => setTab('settings')} className="relative flex size-10 items-center justify-center rounded-control text-ink">
                <GearIcon className="size-5" />
                {backupTrouble && <TroubleDot className="absolute top-2 right-2" />}
              </button>
            </span>
          </div>
        </header>
      )}
      {!desktop && <TabBar active={tab} onChange={(t) => (t === 'fasting' ? openFasting() : setTab(t))} onLog={openLog} />}
      {tab !== 'log' && (
        <div
          className="pointer-events-none fixed inset-x-0 z-40 mx-auto md:max-w-app px-page desk:right-0 desk:left-rail desk:max-w-3xl! desk:px-6"
          style={{ bottom: desktop ? '1.5rem' : 'calc(var(--spacing-nav) + 0.5rem + env(safe-area-inset-bottom))' }}
        >
          {/* The chat bar: a real text box, so a tap brings up the keyboard at once. The chat then opens over it
              and the cursor moves into the chat's own box, which keeps the keyboard up. */}
          <div className="pointer-events-auto flex h-12 w-full items-center gap-3 rounded-full border border-line bg-card pr-1.5 pl-4 shadow-toast">
            <input
              ref={chatBar}
              value=""
              onChange={() => undefined}
              aria-label="Ask Fuel Log anything"
              placeholder="Ask Fuel Log anything"
              inputMode="text"
              enterKeyHint="send"
              onFocus={() => setChatOpen(true)}
              onClick={() => setChatOpen(true)}
              className="h-full min-w-0 flex-1 cursor-text bg-transparent text-base text-ink outline-none placeholder:text-muted"
            />
            <button
              type="button"
              aria-label="Open chat"
              onClick={() => {
                // Focusing the bar's box during the tap is what lets Android show the keyboard.
                chatBar.current?.focus({ preventScroll: true })
                setChatOpen(true)
              }}
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-fast-fill text-card"
            >
              <ArrowUpIcon className="size-5" />
            </button>
          </div>
        </div>
      )}
      {chatOpen && (
        <div className="fixed inset-0 z-50 desk:flex desk:justify-end desk:bg-scrim" onClick={(e) => e.target === e.currentTarget && setChatOpen(false)}>
          <div className="h-full desk:w-[28rem] desk:shadow-toast">
            <ChatScreen
              mode="classic"
              onMode={(m) => {
                setMode(m)
                if (m === 'chat') setChatOpen(false)
              }}
              onClose={() => setChatOpen(false)}
              focusOnOpen
            />
          </div>
        </div>
      )}
      {clientsOpen && <ClientsScreen onClose={() => setClientsOpen(false)} />}
      {nutrientsOpen && <NutrientsScreen onClose={() => setNutrientsOpen(false)} />}
      <FastWatcher />
    </div>
    </DotsContext.Provider>
  )
}

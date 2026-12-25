import { useEffect, useRef, useState, type CSSProperties } from 'react'
import LoadingWords from './components/LoadingWords.tsx'
import Sidebar from './components/Sidebar.tsx'
import TabBar, { isMainTab, type Tab } from './components/TabBar.tsx'
import TodayScreen from './components/TodayScreen.tsx'
import SearchScreen from './components/SearchScreen.tsx'
import MyFoodsScreen from './components/MyFoodsScreen.tsx'
import SettingsScreen, { type SettingsPage } from './components/SettingsScreen.tsx'
import ProgressScreen from './components/ProgressScreen.tsx'
import FastingScreen, { type FastingView } from './components/FastingScreen.tsx'
import FastWatcher from './components/FastWatcher.tsx'
import CoachScreen from './components/Coach.tsx'
import ClientsScreen from './components/ClientsScreen.tsx'
import NutrientsScreen from './components/NutrientsScreen.tsx'
import { onOpenClients } from './services/coaching.ts'
import { keepMicrosFilled, onOpenNutrients } from './services/micros.ts'
import { onOpenCoach, type CoachView } from './services/coachNav.ts'
import { onOpenScreen } from './services/screens.ts'
import { DotsContext } from './components/FoodDot.tsx'
import { useLiveQuery } from 'dexie-react-hooks'
import { getSettings, openProfileId, type Settings } from './services/db.ts'
import { FamilyChoice, SignIn } from './components/Gate.tsx'
import { isDesktop, useDesktop } from './services/desktop.ts'
import { anyWindowOpen, closeTopWindow, listenForBackButton, matchBrowserBack } from './services/native.ts'
import { useGate } from './services/session.ts'

/** Test copies can open on the chat by adding ?chat to the address. */
const TEST_CHAT = import.meta.env.MODE === 'test' && /[?&]chat\b/.test(location.search)

/** The app opens on Today, unless this person chose to open it on the chat. */
const firstScreens = (settings: Settings): Tab[] => (settings.uiMode === 'chat' || (TEST_CHAT && !settings.uiMode) ? ['today', 'chat'] : ['today'])

/** Signing in comes first. Each person gets a fresh copy of the screens, so nothing of anyone else's can stay on them. */
export default function App() {
  const gate = useGate()
  if (gate === 'signin') return <SignIn />
  if (gate === 'family') return <FamilyChoice />
  if (gate === 'loading') return <Opening />
  return <Start key={openProfileId()} />
}

/** While the app opens, or switches person. */
export function Opening() {
  return (
    <div className="flex h-full items-center justify-center px-page">
      <LoadingWords label="Opening the app" className="max-w-sm" />
    </div>
  )
}

/** How many times Back can go back before it reaches Today and leaves the app. */
function screensBack(open: Tab[], view: FastingView, coach: CoachView): number {
  const now = open.at(-1)
  const inside = now === 'fasting' && view !== 'main' ? (typeof view === 'object' && 'page' in view ? 2 : 1) : now === 'coach' && coach === 'history' && open.at(-2) !== 'settings' ? 1 : 0
  return (open[0] === 'today' ? open.length - 1 : open.length) + inside
}

/** Reads which screen to open on first, which takes a moment too short to see. */
function Start() {
  const settings = useLiveQuery(getSettings)
  return settings ? <Screens settings={settings} /> : null
}

function Screens({ settings }: { settings: Settings }) {
  /** The screens open now, oldest first: a tab, then whatever was opened on top of it. Back closes the newest. */
  const [open, setOpen] = useState<Tab[]>(() => firstScreens(settings))
  const tab = open.at(-1)!
  const go = (to: Tab) => setOpen((now) => (isMainTab(to) ? [to] : [...now.filter((t) => t !== to), to]))
  const back = () => setOpen((now) => (now.length > 1 ? now.slice(0, -1) : ['today']))
  /** The chat was opened with a tap, so the keyboard may come up at once. */
  const [tapped, setTapped] = useState(false)
  /** Words from Find a food to hand to the AI on Today. */
  const [describe, setDescribe] = useState<string | null>(null)
  const [fastingView, setFastingView] = useState<FastingView>('main')
  /** The page open inside Settings; kept while a coach screen is on top of it. */
  const [settingsPage, setSettingsPage] = useState<SettingsPage | null>(null)
  const [coachView, setCoachView] = useState<CoachView>('setup')
  /** Words to search for when Find a food opens, such as a food from the guide. */
  const [searchFor, setSearchFor] = useState<{ text: string; at: number } | null>(null)
  const desktop = useDesktop()
  const dots = { on: settings.foodDots === true, fat: settings.fatFastMode === true }
  /** My clients, for people who coach. It covers everything. */
  const [clientsOpen, setClientsOpen] = useState(false)
  useEffect(() => onOpenClients(() => setClientsOpen(true)), [])
  /** Vitamins and minerals, over everything too. */
  const [nutrientsOpen, setNutrientsOpen] = useState(false)
  useEffect(keepMicrosFilled, [])
  useEffect(() => onOpenNutrients(() => setNutrientsOpen(true)), [])

  const main = useRef<HTMLElement>(null)
  useEffect(() => void main.current?.scrollTo(0, 0), [tab])

  const openNow = useRef(open)
  openNow.current = open
  const viewNow = useRef(fastingView)
  viewNow.current = fastingView
  const coachNow = useRef(coachView)
  coachNow.current = coachView

  const openLog = () => go('log')
  const openChat = () => {
    setTapped(true)
    go('chat')
  }
  const openFasting = (view: FastingView = 'main') => {
    setFastingView(view)
    go('fasting')
  }
  const openTab = (to: Tab) => {
    if (to === 'fasting') openFasting()
    else if (to === 'chat') openChat()
    else {
      if (to === 'search') setSearchFor(null)
      if (to === 'settings') setSettingsPage(null)
      go(to)
    }
  }

  useEffect(() => onOpenScreen(openTab))
  // Coach screens open from Settings, Today, Progress and a food's amount box.
  useEffect(
    () =>
      onOpenCoach((view) => {
        setCoachView(view)
        go('coach')
      }),
    [],
  )

  /** Back from a coach screen: past check-ins return to the check-in, unless they were opened from Settings. */
  const backFromCoach = () => {
    if (coachNow.current === 'history' && openNow.current.at(-2) !== 'settings') setCoachView('checkin')
    else back()
  }

  // The phone's Back button goes back one screen, then to Today, and only then leaves the app.
  useEffect(() => {
    const stop = listenForBackButton(() => {
      const now = openNow.current.at(-1)
      if (now === 'coach') backFromCoach()
      // In Fasting: a guide page goes back to the Guide list, anything else back to Now, then Now to Today.
      else if (now === 'fasting' && viewNow.current !== 'main') setFastingView(typeof viewNow.current === 'object' && 'page' in viewNow.current ? 'guide' : 'main')
      else if (now === 'today') return false
      else back()
      return true
    }, () => screensBack(openNow.current, viewNow.current, coachNow.current))
    return () => void stop.then((run) => run())
  }, [])
  // On the website, the browser's Back button follows along.
  useEffect(matchBrowserBack, [open, fastingView, coachView])

  // Keyboard shortcuts on a computer: Escape closes, "/" goes to search. Enter is handled by each screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isDesktop()) return
      const now = openNow.current.at(-1)!
      if (e.key === 'Escape') {
        if (!closeTopWindow() && (now === 'log' || now === 'chat')) back()
        return
      }
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || anyWindowOpen()) return
      if ((e.target as Element).closest?.('input, textarea, select')) return
      e.preventDefault()
      if (now === 'foods' || now === 'search') document.querySelector<HTMLInputElement>('main input')?.focus()
      else go('search')
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const onTop = !isMainTab(tab)
  /** Fasting and Progress keep one big button above the tabs, so the page and its short notes leave room for it. */
  const bigButton = tab === 'fasting' || tab === 'progress'
  const overTabs = tab === 'today' || tab === 'foods' || tab === 'log'

  return (
    <DotsContext.Provider value={dots}>
      <div className="mx-auto flex h-full flex-col md:max-w-app desk:max-w-none! desk:flex-row" style={overTabs ? ({ '--toast-up': 'calc(var(--spacing-nav) + 1rem)' } as CSSProperties) : undefined}>
        {desktop && <Sidebar active={tab} onChange={openTab} onLog={openLog} />}
        <main
          ref={main}
          className={`flex-1 overflow-y-auto desk:min-w-0 desk:pb-16! ${tab === 'settings' ? 'on-settings bg-page' : ''}`}
          style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: onTop ? 'calc(2rem + env(safe-area-inset-bottom))' : `calc(var(--spacing-nav) + ${bigButton ? 7 : 2}rem + env(safe-area-inset-bottom))` }}
        >
          {(tab === 'today' || tab === 'log' || tab === 'chat') && (
            <TodayScreen
              describe={describe}
              onDescribed={() => setDescribe(null)}
              logOpen={tab === 'log'}
              chatOpen={tab === 'chat'}
              typeNow={tapped}
              onLog={openLog}
              onChat={openChat}
              onBack={back}
              onLogged={() => setOpen(['today'])}
              onOpenSearch={() => openTab('search')}
              onOpenSettings={() => openTab('settings')}
              onOpenFasting={() => openFasting()}
            />
          )}
          {tab === 'search' && (
            <SearchScreen
              key={searchFor?.at ?? 0}
              initial={searchFor?.text}
              onBack={back}
              onDescribe={(text) => {
                setDescribe(text)
                go('today')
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
                go('search')
              }}
            />
          )}
          {tab === 'foods' && <MyFoodsScreen />}
          {tab === 'settings' && <SettingsScreen onBack={back} page={settingsPage} onPage={setSettingsPage} />}
          {tab === 'coach' && <CoachScreen view={coachView} onView={setCoachView} onBack={back} />}
        </main>
        {!desktop && (!onTop || tab === 'log') && <TabBar active={tab} onChange={openTab} onLog={openLog} />}
        {clientsOpen && <ClientsScreen onClose={() => setClientsOpen(false)} />}
        {nutrientsOpen && <NutrientsScreen onClose={() => setNutrientsOpen(false)} />}
        <FastWatcher />
      </div>
    </DotsContext.Provider>
  )
}

/*
 * The landing page's buttons (landing.html). The page itself is the owner's approved design ("Slate" colors, Dec 2026); its motion is in landing-motion.ts.
 * - "Get it for Android": the Android app file, from the same feed the app's own updates use.
 * - "Sign in", "Continue with Google", the big message box at the top and its suggestion chips: open Google sign-in
 *   in a window on this page (the owner asked for sign-in on the landing page, Dec 2026). Then the app opens.
 *   Someone already signed in goes straight to the app.
 * - The Chat | Classic switch in "Prefer tabs?": a small demo that flips between the two, like the one in the app.
 * - "Send my idea": saved by the Worker, with who sent it if they're signed in on this device.
 *   An empty box says "Type your idea first." instead.
 */
import { workerFetch } from './services/ai.ts'
import { shared } from './services/db.ts'
import { keepGoogleLogin, showGoogleButton } from './services/google.ts'
import { problemText } from './services/problems.ts'
import { androidAppLink } from './services/updates.ts'
import { startMotion } from './landing-motion.ts'

startMotion()

const all = (action: string) => [...document.querySelectorAll<HTMLElement>(`[data-action="${action}"]`)]

// ---------- Signing in, right here on the landing page ----------

const signedIn = async () => {
  const d = await shared.device.get('main').catch(() => undefined)
  return !!d?.token && d.signedIn === 'google'
}

/** After signing in: the app. It shows moving the old profile, or the family, the first time. */
const openApp = () => location.replace('/')

let dialog: HTMLDialogElement | undefined
let status: HTMLElement | undefined
let drawn = false
const say = (words: string, problem = false) => {
  if (!status) return
  status.textContent = words
  status.style.color = problem ? '#b3402f' : '#5b6b80'
}

async function finishSignIn(idToken: string): Promise<void> {
  say('Signing in…')
  try {
    await keepGoogleLogin(idToken)
    openApp()
  } catch (e) {
    say(problemText(e), true)
  }
}
if (import.meta.env.MODE === 'test') (window as unknown as { __testGoogleSignIn: typeof finishSignIn }).__testGoogleSignIn = async (t) => {
    openSignIn()
    await finishSignIn(t)
  }

function makeDialog(): HTMLDialogElement {
  const d = document.createElement('dialog')
  d.className = 'signin'
  d.setAttribute('aria-labelledby', 'signin-title')
  d.innerHTML = `
    <button type="button" class="signin-close" aria-label="Close">×</button>
    <div class="signin-mark"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#386d57" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c3 4 6 6.5 6 10a6 6 0 0 1-12 0c0-2 1-3.5 2.5-5 .5 2 1.5 3 2.5 3 0-3 0-5 1-8z"></path></svg></div>
    <h2 id="signin-title" tabindex="-1" autofocus>Sign in to Fuel Log</h2>
    <p class="signin-lead">Use your Google account. You only do this once on each device.</p>
    <div class="signin-google" aria-label="Sign in with Google"></div>
    <p class="signin-status" role="status" aria-live="polite"></p>
    <div class="signin-notes"><p class="signin-note">Used Fuel Log before? After signing in, enter your old PIN once and everything you saved comes with you.</p>
    <p class="signin-note">Your diary, targets and weight stay private to you. Your family shares only foods and recipes.</p></div>`
  const style = document.createElement('style')
  style.textContent = `
    dialog.signin { border: 0; border-radius: 24px; padding: 32px 28px 26px; width: min(420px, calc(100vw - 32px)); box-sizing: border-box;
      background: #ffffff; color: #0f172a; box-shadow: 0 30px 60px -20px rgba(15,23,42,.45); text-align: center; position: fixed;
      font-family: Geist, system-ui, sans-serif; }
    dialog.signin h2:focus { outline: none; }
    .signin-close:focus-visible { outline: 2px solid #386d57; outline-offset: 2px; }
    dialog.signin::backdrop { background: rgba(15, 23, 42, .62); }
    .signin-close { position: absolute; top: 10px; right: 12px; width: 40px; height: 40px; border: 0; border-radius: 999px; background: transparent;
      font-size: 26px; line-height: 1; color: #5b6b80; cursor: pointer; outline: none; }
    .signin-close:hover { background: #f1f5f9; }
    .signin-mark { width: 48px; height: 48px; margin: 0 auto 14px; border-radius: 14px; background: #e8efe8; border: 0;
      display: flex; align-items: center; justify-content: center; }
    dialog.signin h2 { font-family: Geist, system-ui, sans-serif; font-size: 28px; font-weight: 600; letter-spacing: -0.02em; margin: 0 0 8px; }
    .signin-lead { font-size: 16px; line-height: 1.5; color: #5b6b80; margin: 0 0 22px; }
    .signin-google { display: flex; justify-content: center; min-height: 44px; }
    .signin-status { font-size: 14px; color: #5b6b80; margin: 10px 0 0; }
    .signin-status:empty { display: none; }
    .signin-notes { margin-top: 18px; padding-top: 14px; border-top: 1px solid #e2e8f0; }
    .signin-note { font-size: 13px; line-height: 1.5; color: #5b6b80; margin: 8px 0 0; }`
  document.head.append(style)
  document.body.append(d)
  status = d.querySelector<HTMLElement>('.signin-status')!
  d.querySelector('.signin-close')!.addEventListener('click', () => d.close())
  // A tap on the dimmed page around it closes it too.
  d.addEventListener('click', (e) => {
    if (e.target === d) {
      const r = d.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close()
    }
  })
  d.addEventListener('close', () => {
    if (location.hash === '#signin') history.replaceState(null, '', location.pathname + location.search)
  })
  return d
}

function openSignIn(): void {
  dialog ??= makeDialog()
  if (!dialog.open) dialog.showModal()
  if (drawn) return
  drawn = true
  say("Loading Google's sign-in…")
  showGoogleButton(dialog.querySelector<HTMLElement>('.signin-google')!, (token) => void finishSignIn(token))
    .then(() => say(''))
    .catch((e: Error) => {
      drawn = false
      say(e.message === 'not_set_up' ? "Google sign-in isn't set up yet." : "Couldn't load Google's sign-in. Check the internet connection and try again.", true)
    })
}

for (const a of all('signin') as HTMLAnchorElement[]) {
  a.href = '/?signin'
  a.addEventListener('click', (e) => {
    e.preventDefault()
    void signedIn().then((yes) => (yes ? openApp() : openSignIn()))
  })
}
if (location.hash === '#signin') void signedIn().then((yes) => (yes ? openApp() : openSignIn()))

void androidAppLink().then((url) => {
  for (const a of all('android') as HTMLAnchorElement[]) {
    a.href = url
    a.setAttribute('download', 'food-log.apk')
  }
})

// The Chat | Classic demo switch.
const modes = [...document.querySelectorAll<HTMLButtonElement>('.mode button')]
for (const b of modes) {
  b.addEventListener('click', () => {
    for (const other of modes) other.setAttribute('aria-pressed', String(other === b))
  })
}

const box = document.getElementById('idea') as HTMLTextAreaElement | null
const send = all('send-idea')[0] as HTMLButtonElement | undefined
const form = all('idea')[0] as HTMLFormElement | undefined
const note = all('idea-note')[0]
if (box && send) {
  const label = send.textContent ?? 'Send my idea'
  const say = (words: string) => {
    send.textContent = words
    window.setTimeout(() => (send.textContent = label), 4000)
  }
  const submit = async () => {
    const text = box.value.trim()
    if (!text) {
      if (note) note.textContent = 'Type your idea first.'
      box.focus()
      return
    }
    if (note) note.textContent = ''
    send.disabled = true
    try {
      const profileId = (await shared.device.get('main').catch(() => undefined))?.profileId
      await workerFetch('/ideas', { text, profileId })
      box.value = ''
      say('Thank you! Sent.')
    } catch {
      say("Couldn't send. Try again.")
    } finally {
      send.disabled = false
    }
  }
  box.addEventListener('input', () => {
    if (note && box.value.trim()) note.textContent = ''
  })
  send.addEventListener('click', () => void submit())
  form?.addEventListener('submit', (e) => {
    e.preventDefault()
    void submit()
  })
}

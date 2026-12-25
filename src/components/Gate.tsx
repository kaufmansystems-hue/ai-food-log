/*
 * Before the app opens: sign in with Google, then be in a family. A person who used the old app moves their old profile
 * across once, with their old PIN, and keeps everything.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { AppLogo } from './MacroRing.tsx'
import { ConnectCoach } from './HealthCoach.tsx'
import { Button, Card, LinkButton, inputClass, labelClass } from './ui.tsx'
import { claimOldProfile, createFamily, device, hasOldLogin, joinFamily, oldProfiles, signInWithGoogle, signOut, type OldProfile } from '../services/session.ts'
import { hasNativeGoogle, nativeGoogleToken, newFamiliesOpen, showGoogleButton } from '../services/google.ts'
import { isApp } from '../services/native.ts'
import { problemText } from '../services/problems.ts'
import { checkForUpdates } from '../services/updates.ts'

function Page({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="mx-auto h-full md:max-w-app overflow-y-auto px-page pb-10" style={{ paddingTop: 'calc(2rem + env(safe-area-inset-top))' }}>
      <AppLogo className="mb-3 size-12" />
      <p className="text-eyebrow font-bold uppercase tracking-wider text-muted">Fuel Log</p>
      <h1 className="text-hero font-extrabold tracking-tight">{title}</h1>
      <p className="mt-1 mb-5 text-sm text-muted">{subtitle}</p>
      {children}
    </main>
  )
}

function Field({ label, value, onChange, type = 'text', digits, autoFocus }: { label: string; value: string; onChange: (v: string) => void; type?: string; digits?: boolean; autoFocus?: boolean }) {
  return (
    <label className={labelClass}>
      {label}
      <input value={value} type={type} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} autoComplete="off" inputMode={digits ? 'numeric' : undefined} className={`${inputClass} mt-1`} />
    </label>
  )
}

function useBusy() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = (work: () => Promise<void>) => (e?: FormEvent) => {
    e?.preventDefault()
    setBusy(true)
    setError('')
    work()
      .catch((problem) => setError(problemText(problem)))
      .finally(() => setBusy(false))
  }
  return { busy, error, setError, run }
}

const Problem = ({ text }: { text: string }) => (text ? <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{text}</p> : null)

// ---------- Sign in ----------

/** First: sign in with Google. In the app, the phone's account picker; on the website, Google's own button. */
export function SignIn() {
  const box = useRef<HTMLDivElement>(null)
  const { busy, error, setError, run } = useBusy()
  const [ready, setReady] = useState(false)
  const app = isApp()
  const native = hasNativeGoogle()

  useEffect(() => {
    if (app || !box.current) return
    showGoogleButton(box.current, (token) => run(() => signInWithGoogle(token))())
      .then(() => setReady(true))
      .catch((e: Error) => setError(e.message === 'not_set_up' ? "Google sign-in isn't set up yet. It needs a step on Google's website and on Cloudflare." : "Couldn't load Google's sign-in button. Check the internet connection and try again."))
    // Once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <Page title="Sign in." subtitle="Sign in with your Google account. You only do this once on each device.">
      <div className="space-y-4">
        {app ? (
          native ? (
            <Button
              disabled={busy}
              onClick={run(async () => {
                try {
                  await signInWithGoogle(await nativeGoogleToken())
                } catch (e) {
                  if ((e as Error).message === 'cancelled') return
                  throw e
                }
              })}
            >
              {busy ? 'Signing in…' : 'Sign in with Google'}
            </Button>
          ) : (
            <OldAppFile />
          )
        ) : (
          <>
            <div ref={box} aria-label="Sign in with Google" className="flex min-h-11 justify-center" />
            {!ready && !error && <p className="text-center text-sm text-muted">Loading Google's sign-in…</p>}
          </>
        )}
        {busy && !app && <p className="text-center text-sm text-muted">Signing in…</p>}
        <Problem text={error} />
        <p className="text-xs text-muted">Your diary, targets and weight stay private to you. Your family shares only foods and recipes.</p>
      </div>
    </Page>
  )
}

/** An app file from before Google sign-in can't show the account picker, so it asks for the update. */
function OldAppFile() {
  const [note, setNote] = useState('')
  return (
    <Card className="space-y-3 p-card">
      <p className="font-bold">This app needs an update to sign in with Google.</p>
      <p className="text-sm text-muted">Everything on this phone is safe. Update the app, then sign in.</p>
      <Button
        onClick={() =>
          void checkForUpdates().then((r) => setNote(r.kind === 'full' ? 'An update is ready: tap "Update available" when it appears.' : "No update yet. It'll show up here when it's ready."))
        }
      >
        Check for the update
      </Button>
      {note && <p className="text-sm text-muted">{note}</p>}
    </Card>
  )
}

// ---------- Your family ----------

type Step = 'choose' | 'old' | 'create' | 'join' | 'coach'

/** Signed in, but in no family yet: move the old profile across, start a family, or join one. */
export function FamilyChoice() {
  const d = useLiveQuery(device)
  const [step, setStep] = useState<Step | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => void newFamiliesOpen().then(setOpen), [])
  const old = (d?.oldProfiles ?? 0) > 0
  const shown = step ?? (old ? 'old' : 'choose')
  if (!d) return null
  const name = d.account?.name?.split(' ')[0]
  if (shown === 'old') return <MoveOld onOther={() => setStep('choose')} />
  if (shown === 'create') return <CreateFamily onBack={() => setStep('choose')} />
  if (shown === 'join') return <JoinFamily onBack={() => setStep('choose')} />
  if (shown === 'coach')
    return (
      <Page title="Your health coach." subtitle="Type the code your coach sent you.">
        <ConnectCoach onDone={() => setStep('choose')} />
        <LinkButton className="mt-3" onClick={() => setStep('choose')}>
          Back
        </LinkButton>
      </Page>
    )
  return (
    <Page title={name ? `Hi, ${name}.` : 'Your family.'} subtitle="Your family shares foods and recipes. Everything else stays your own.">
      <div className="space-y-3">
        {old && (
          <Button variant="soft" onClick={() => setStep('old')}>
            I used the app before: move my profile
          </Button>
        )}
        <Button onClick={() => setStep('join')}>Join a family with a code</Button>
        {open && (
          <Button variant="soft" onClick={() => setStep('create')}>
            Start a new family
          </Button>
        )}
        <Button variant="soft" onClick={() => setStep('coach')}>
          I have a health coach's code
        </Button>
        <SignedInAs />
      </div>
    </Page>
  )
}

function SignedInAs() {
  const d = useLiveQuery(device)
  if (!d?.account) return null
  return (
    <p className="pt-2 text-center text-sm text-muted">
      Signed in as {d.account.email} · <LinkButton onClick={() => void signOut()}>Use another account</LinkButton>
    </p>
  )
}

function CreateFamily({ onBack }: { onBack: () => void }) {
  const [name, setName] = useState('')
  const { busy, error, run } = useBusy()
  return (
    <Page title="Start a family." subtitle="You'll own it, and get a join code to share with the others.">
      <form onSubmit={run(() => createFamily(name.trim()))} className="space-y-3">
        <Field label="Family name" value={name} onChange={setName} autoFocus />
        <Problem text={error} />
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy ? 'Starting…' : 'Start family'}
        </Button>
        <LinkButton onClick={onBack}>Back</LinkButton>
      </form>
    </Page>
  )
}

function JoinFamily({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState('')
  const { busy, error, run } = useBusy()
  return (
    <Page title="Join a family." subtitle="Ask the family's owner for the join code. It's in their Settings.">
      <form onSubmit={run(() => joinFamily(code))} className="space-y-3">
        <Field label="Join code" value={code} onChange={setCode} autoFocus />
        <Problem text={error} />
        <Button type="submit" disabled={busy || code.trim().length < 6}>
          {busy ? 'Checking…' : 'Join'}
        </Button>
        <LinkButton onClick={onBack}>Back</LinkButton>
      </form>
    </Page>
  )
}

/** Move an old PIN profile to this Google login, once, with its old PIN. Nothing is lost. */
function MoveOld({ onOther }: { onOther: () => void }) {
  const [profiles, setProfiles] = useState<OldProfile[] | null>(null)
  const [needCode, setNeedCode] = useState(false)
  const [code, setCode] = useState('')
  const [picked, setPicked] = useState<OldProfile | null>(null)
  const [pin, setPin] = useState('')
  const { busy, error, setError, run } = useBusy()

  useEffect(() => {
    void hasOldLogin().then((has) => {
      if (!has) return setNeedCode(true)
      oldProfiles()
        .then(setProfiles)
        .catch(() => setNeedCode(true))
    })
  }, [])

  if (picked)
    return (
      <Page title={`Hi, ${picked.name}.`} subtitle="Enter the PIN you used in the old app, one last time. Your diary and everything else moves to your Google account.">
        <form onSubmit={run(() => claimOldProfile(picked.id, pin, code || undefined))} className="space-y-3">
          <Field label="Old PIN" value={pin} onChange={(v) => setPin(v.replace(/\D/g, '').slice(0, 6))} type="password" digits autoFocus />
          <Problem text={error} />
          <Button type="submit" disabled={busy || pin.length < 4}>
            {busy ? 'Moving…' : 'Move my profile'}
          </Button>
          <LinkButton
            onClick={() => {
              setPicked(null)
              setPin('')
              setError('')
            }}
          >
            Back
          </LinkButton>
        </form>
      </Page>
    )

  return (
    <Page title="Move your profile." subtitle="Used the app before? Pick your old profile to bring your diary, targets and everything else to your Google account.">
      <div className="space-y-3">
        {needCode && !profiles && (
          <form onSubmit={run(async () => setProfiles(await oldProfiles(code)))} className="space-y-3">
            <p className="text-sm text-muted">This device wasn't in the old family, so enter the old family code (it looks like MAPLE-1234-RIVER).</p>
            <Field label="Old family code" value={code} onChange={setCode} autoFocus />
            <Button type="submit" disabled={busy || code.trim().length < 6}>
              {busy ? 'Checking…' : 'Show the old profiles'}
            </Button>
          </form>
        )}
        {profiles && (
          <Card className="px-card">
            {profiles.length ? (
              <ul aria-label="Old profiles" className="divide-y divide-line">
                {profiles.map((p) => (
                  <li key={p.id}>
                    <button onClick={() => setPicked(p)} className="flex w-full items-center justify-between py-3 text-left font-bold">
                      {p.name}
                      <span className="text-xs font-normal text-muted">PIN</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-3 text-sm text-muted">Every old profile has been moved already.</p>
            )}
          </Card>
        )}
        <Problem text={error} />
        <Button variant="outline" onClick={onOther}>
          I'm new here
        </Button>
        <SignedInAs />
      </div>
    </Page>
  )
}

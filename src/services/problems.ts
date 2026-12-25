import { WorkerError } from './ai.ts'

/** Why something failed and what to do, in plain words. */
export interface Problem {
  title: string
  detail: string
  /** The fix is in Settings. */
  settings?: boolean
  /** Trying again may work. */
  retry?: boolean
}

const PROBLEMS: Record<string, Problem> = {
  offline: { title: 'No internet', detail: "You're offline. Connect and try again, or enter the food by hand.", retry: true },
  unreachable: { title: "Can't reach your AI Worker", detail: "It didn't answer. Try again in a minute. If it keeps happening, check the Worker URL in Settings.", retry: true, settings: true },
  timeout: { title: 'That took too long', detail: 'The AI took too long to answer. Try again, or enter the food by hand.', retry: true },
  no_password: { title: 'App password missing', detail: 'Add your app password under Shared secret in Settings.', settings: true },
  bad_password: { title: 'Wrong app password', detail: "This password doesn't match your Worker. Check it under Shared secret in Settings.", settings: true },
  origin: { title: 'This app is not allowed', detail: "Your Worker doesn't accept requests from this address. Its allowed addresses need updating." },
  no_secret: { title: 'Your Worker is not set up', detail: 'It has no app password yet. Add APP_SECRET to the Worker on Cloudflare.' },
  ai_key: { title: 'AI key problem', detail: 'Anthropic refused the key saved on your Worker, or it is missing. Add a new key to the Worker on Cloudflare.' },
  ai_credit: { title: 'AI credit has run out', detail: 'Add credit at console.anthropic.com, then try again. You can enter the food by hand for now.' },
  ai_busy: { title: 'The AI is busy', detail: 'Too many requests right now. Wait a minute and try again.', retry: true },
  bad_code: { title: "That code isn't right", detail: 'Check it with whoever gave it to you, and try again.' },
  bad_coach_code: { title: "That code isn't right", detail: 'It may be mistyped, used already, or more than a week old. Ask your coach for a new one.' },
  own_code: { title: "That's your own code", detail: 'Send it to the person you want to coach.' },
  has_coach: { title: 'You already have a health coach', detail: 'Stop sharing with them first in Settings, then try again.' },
  bad_plan: { title: "That plan couldn't be saved", detail: 'Check each food has an amount, then try again.' },
  not_client: { title: "They aren't sharing with you now", detail: 'They may have stopped sharing. To start again, send them a new code.' },
  too_many_tries: { title: 'Too many wrong codes', detail: 'Wait an hour, then try again.' },
  password_wait: { title: 'Too many wrong app passwords', detail: 'Wait an hour, then try again. Check the app password under Shared secret in Settings.', settings: true },
  bad_pin: { title: "That PIN isn't right", detail: 'This is the PIN you used in the old app. Check it and try again.' },
  name_taken: { title: 'That name is taken', detail: 'Someone in the family already has that name. Choose another.' },
  removed: { title: 'This device was removed', detail: 'It was removed from the family in the old app. Sign in with Google to carry on.' },
  not_joined: { title: 'Sign in first', detail: 'Sign in with Google to carry on.' },
  not_signed_in: { title: 'Sign in again', detail: 'This device is no longer signed in. Sign in with Google to carry on. Nothing on it was lost.' },
  locked: { title: "That isn't yours", detail: 'Only the person signed in can see their own data.' },
  no_family: { title: 'Join a family first', detail: 'Ask the family owner for their join code.' },
  in_family: { title: "You're already in a family", detail: 'Leave it first in Settings, then try again.' },
  not_owner: { title: 'Only the family owner can do that', detail: 'Ask whoever owns the family.' },
  owner_with_members: { title: 'Others are still in the family', detail: 'Remove them first, or ask them to leave.' },
  no_new_families: { title: "New families can't be started here", detail: 'Ask the family owner for a join code instead.' },
  bad_google: { title: "Google sign-in didn't work", detail: 'Try again. If it keeps happening, make sure the date and time on this device are right.' },
  no_google: { title: "Google sign-in isn't ready", detail: "It hasn't been set up on the Worker yet." },
  google_unreachable: { title: "Couldn't reach Google", detail: 'Try again in a minute.' },
  already_claimed: { title: "You've already moved your old profile", detail: 'Each Google account takes one old profile.' },
  no_profile: { title: 'That profile was already moved', detail: 'Someone else already claimed it with their Google account.' },
  has_data: { title: 'This account already has its own diary', detail: "An old profile can only be moved to a Google account that hasn't logged anything yet." },
  no_database: { title: 'Family sync is not ready', detail: 'The family database is not set up on your Worker yet.' },
  bad_reply: { title: "Couldn't read the AI's answer", detail: 'Try again, or describe the food a little differently.', retry: true },
}

export const NOTHING_FOUND: Problem = { title: 'No food found', detail: "The AI couldn't find a food in that. Try describing it differently, or enter it by hand." }

const OTHER: Problem = { title: 'Something went wrong', detail: 'Try again, or enter the food by hand.', retry: true }

const kindOf = (e: WorkerError): string | undefined => {
  if (e.code) return e.code
  if (e.status === 401) return 'bad_password'
  if (/Anthropic API error 40[13]|ANTHROPIC_API_KEY/.test(e.message)) return 'ai_key'
  if (/Anthropic API error (429|5\d\d)/.test(e.message)) return 'ai_busy'
  if (/APP_SECRET is not configured/.test(e.message)) return 'no_secret'
  if (/Model returned/.test(e.message)) return 'bad_reply'
  return undefined
}

/** The server's daily limit starts over at midnight UTC: the time here. */
export const limitOver = (now = Date.now()): string => new Date(Math.ceil((now + 1) / 86_400_000) * 86_400_000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export function explainProblem(e: unknown): Problem {
  if (!(e instanceof WorkerError)) return OTHER
  if (e.code === 'daily_limit') return { title: "The app's server has reached its limit for today", detail: `It starts again at ${limitOver()}. Food you log is safe on this device and will be sent then.` }
  if (e.code === 'pin_wait') return { title: 'Too many wrong PINs', detail: e.message }
  return PROBLEMS[kindOf(e) ?? ''] ?? { ...OTHER, detail: e.message || OTHER.detail }
}

/** One line, for places that show a message inside a form. */
export function problemText(e: unknown): string {
  const { title, detail } = explainProblem(e)
  return `${title}. ${detail}`
}

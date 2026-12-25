import { checkOrigin, checkSecret, corsHeaders, HttpError, type Env } from './http.ts'
import { authConfig, callerFor, claimProfile, createFamily, getMe, inFamily, joinFamily, leaveFamily, newCode, oldProfiles, removeMember, signInWithGoogle, signOut, type Caller } from './family.ts'
import { pull, push, recentlyDeleted } from './sync.ts'
import { acceptCoach, inviteClient, listClients, lookAtInvite, removeClient, savePlan, seeClient, seePlan, setSharing, setTargets, stopCoach } from './coaching.ts'
import { listIdeas, sendIdea } from './ideas.ts'
import { backupNow, backupPreview, backupRestore, backupHealth, backupStatus, backupTestNight, nightly } from './backups.ts'
import { parseFood } from './routes/parseFood.ts'
import { parseFoodStream } from './routes/parseFoodStream.ts'
import { compareModels } from './routes/compareModels.ts'
import { readLabel } from './routes/readLabel.ts'
import { readPill } from './routes/readPill.ts'
import { estimateMicros } from './routes/estimateMicros.ts'
import { readFront } from './routes/readFront.ts'
import { estimateMeal } from './routes/estimateMeal.ts'
import { chat } from './routes/chat.ts'
import { usualBrands } from './routes/usualBrands.ts'
import { importRecipe } from './routes/recipeImport.ts'
import { usdaPortions, usdaSearch } from './routes/usda.ts'
import { offSearch } from './routes/offSearch.ts'
import { voice } from './routes/voice.ts'

type Handler = (request: Request, env: Env) => Promise<Response>

type FamilyHandler = (request: Request, env: Env, caller: Caller | null) => Promise<Response>

/** Open to anyone: each one checks for itself (Google's own sign-in, or the test switch). */
const OPEN: Record<string, Handler> = {
  'POST /auth/google': signInWithGoogle,
  'GET /auth/config': authConfig,
  'POST /backups/test-night': backupTestNight,
  'POST /ideas': sendIdea,
}

/** These need the device's own login, from signing in with Google. */
const FAMILY: Record<string, FamilyHandler> = {
  'GET /me': getMe,
  'POST /auth/signout': signOut,
  'POST /family/create': createFamily,
  'POST /family/join': joinFamily,
  'POST /family/code': newCode,
  'POST /family/remove': removeMember,
  'POST /family/leave': leaveFamily,
  'POST /coaching/invite': inviteClient,
  'POST /coaching/look': lookAtInvite,
  'POST /coaching/accept': acceptCoach,
  'POST /coaching/stop': stopCoach,
  'POST /coaching/remove': removeClient,
  'POST /coaching/clients': listClients,
  'POST /coaching/client': seeClient,
  'POST /coaching/targets': setTargets,
  'POST /coaching/share': setSharing,
  'POST /coaching/plan': seePlan,
  'POST /coaching/plan/save': savePlan,
  'GET /ideas': listIdeas,
  'POST /old/profiles': oldProfiles,
  'POST /old/claim': claimProfile,
  'POST /sync/push': push,
  'POST /sync/pull': pull,
  'GET /sync/deleted': recentlyDeleted,
  'GET /backups': backupStatus,
  'GET /backups/health': backupHealth,
  'POST /backups/preview': backupPreview,
  'POST /backups/restore': backupRestore,
  'POST /backups/now': backupNow,
}

/** Everyone uses the AI through the Worker: signed in and in a family, or with the app password (for scripts). */
const ROUTES: Record<string, Handler> = {
  'POST /ai/parse-food': parseFood,
  'POST /ai/parse-food-stream': parseFoodStream,
  'POST /ai/compare': compareModels,
  'POST /ai/read-label': readLabel,
  'POST /ai/read-front': readFront,
  'POST /ai/read-pill': readPill,
  'POST /ai/estimate-micros': estimateMicros,
  'POST /ai/estimate-meal': estimateMeal,
  'POST /ai/chat': chat,
  'POST /ai/usual-brands': usualBrands,
  'POST /ai/voice': voice,
  'POST /recipe/import': importRecipe,
  'GET /usda/search': usdaSearch,
  'GET /usda/portions': usdaPortions,
  'GET /off/search': offSearch,
}

/** What sort of fault it was, for a screenshot to show. Never the fault's own words, which could hold someone's data. */
function kindOf(e: unknown): string {
  const text = String(e).toLowerCase()
  if (/exceeded|limit|quota/.test(text)) return 'database limit'
  if (/no such (table|column)/.test(text)) return 'database setup'
  if (/malformed|json/.test(text)) return 'unreadable record'
  if (/overload|timeout|timed out|network|connection|reset|storage/.test(text)) return 'database busy'
  return /d1_|sqlite/.test(text) ? 'database' : 'server'
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(request, env)
    const respond = (res: Response): Response => {
      const out = new Response(res.body, res)
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v)
      return out
    }
    try {
      const url = new URL(request.url)
      if (request.method === 'OPTIONS') {
        if (!Object.keys(cors).length) throw new HttpError(403, 'Origin not allowed', 'origin')
        return respond(new Response(null, { status: 204 }))
      }
      if (request.method === 'GET' && url.pathname === '/health') return respond(Response.json({ ok: true }))
      checkOrigin(request, env)
      const route = `${request.method} ${url.pathname}`
      if (OPEN[route]) return respond(await OPEN[route](request, env))
      const caller = await callerFor(request, env)
      if (FAMILY[route]) return respond(await FAMILY[route](request, env, caller))
      if (caller) inFamily(caller)
      else await checkSecret(request, env)
      const handler = ROUTES[route]
      if (!handler) throw new HttpError(404, 'Not found')
      return respond(await handler(request, env))
    } catch (e) {
      if (e instanceof HttpError) return respond(Response.json({ error: e.message, code: e.code }, { status: e.status }))
      console.error(e)
      // Cloudflare's free plan stops saving (or reading) for the rest of the day; it starts again at midnight UTC.
      if (/daily|free tier/i.test(String(e)) && /exceeded/i.test(String(e))) return respond(Response.json({ error: 'The database reached its daily limit', code: 'daily_limit' }, { status: 503 }))
      return respond(Response.json({ error: `Internal error (${kindOf(e)})` }, { status: 500 }))
    }
  },
  /** The nightly timer. It fires twice so one run lands on 2 am New York time, summer or winter; the other does nothing. */
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(nightly(env, event.scheduledTime))
  },
} satisfies ExportedHandler<Env>

// Push one person's Coach Trainer calendar, or drain the retry queue.
// verify_jwt is off so a cron secret can call this. A user JWT is checked
// with supabase.auth.getUser(jwt). A service-role or GCAL_SYNC_SECRET bearer
// may sync a named user or the due queue. The 15-minute job may also send
// x-gcal-sync-secret, checked with gcal_sync_secret_ok. Do not deploy until
// William says so.
import { withSupabase } from 'npm:@supabase/server@1'
import { createClient } from 'npm:@supabase/supabase-js@2.119.0'
import { bridgeServiceRole } from '../_shared/stripe-env.ts'
import { applyCors, preflightResponse } from '../_shared/billing-cors.mjs'
import { handleSync, supabaseDb } from '../_shared/gcal-handlers.mjs'

bridgeServiceRole()

function envOf(): Record<string, string> {
  return {
    GOOGLE_CLIENT_ID: Deno.env.get('GOOGLE_CLIENT_ID') || '',
    GOOGLE_CLIENT_SECRET: Deno.env.get('GOOGLE_CLIENT_SECRET') || '',
    GCAL_TOKEN_KEY: Deno.env.get('GCAL_TOKEN_KEY') || ''
  }
}

function bearer(req: Request): string {
  const header = req.headers.get('authorization') || ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return match ? match[1].trim() : ''
}

function isService(token: string): boolean {
  if (!token) return false
  const service = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  const sync = Deno.env.get('GCAL_SYNC_SECRET') || ''
  if (service && token.length === service.length && token === service) return true
  if (sync && token.length === sync.length && token === sync) return true
  return false
}

async function userIdFromJwt(jwt: string): Promise<string> {
  if (!jwt) return ''
  const url = Deno.env.get('SUPABASE_URL') || ''
  const key = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  if (!url || !key) return ''
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false }
  })
  const { data, error } = await supabase.auth.getUser(jwt)
  if (error || !data || !data.user || !data.user.id) return ''
  return data.user.id
}

const open = withSupabase({ auth: 'none' }, async (req, ctx) => {
  const token = bearer(req)
  const db = Object.assign(supabaseDb(ctx.supabaseAdmin), {
    async syncSecretOk(secret: string): Promise<boolean> {
      try {
        const { data, error } = await ctx.supabaseAdmin.rpc('gcal_sync_secret_ok', { p_secret: secret })
        if (error) return false
        return data === true
      } catch (_err) {
        return false
      }
    }
  })
  let service = isService(token)
  if (!service) {
    const headerSecret = (req.headers.get('x-gcal-sync-secret') || '').trim()
    if (/^[0-9a-f]{64}$/.test(headerSecret)) service = await db.syncSecretOk(headerSecret)
  }
  const userId = service ? '' : await userIdFromJwt(token)
  return handleSync(req, {
    db: db,
    env: envOf(),
    fetchImpl: fetch,
    userId: userId,
    service: service
  })
})

export default {
  fetch: async (req: Request, ctx?: unknown) => {
    if (req.method === 'OPTIONS') return preflightResponse(req.headers.get('origin'))
    const response = await open(req, ctx)
    return applyCors(req, response)
  }
}

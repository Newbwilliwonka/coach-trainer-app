// Self-service account deletion for the signed-in person.
// The browser sends a password and the word DELETE. Do not deploy until William says so.
// No Stripe key and no service-role key belong in this file.
import { withSupabase } from 'npm:@supabase/server@1'
import { bridgeServiceRole } from '../_shared/stripe-env.ts'
import { readStripeEnv, stripeClient } from '../_shared/stripe-client.ts'
import { DeleteAccountError, deleteAccount, removeStorageFolder } from '../_shared/delete-account.mjs'
import { applyCors, preflightResponse } from '../_shared/billing-cors.mjs'
import { disconnectUser, googleClient, tokenKeyMaterial } from '../_shared/gcal.mjs'
import { supabaseDb } from '../_shared/gcal-handlers.mjs'

bridgeServiceRole()

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  })
}

function messageOf(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message || '')
  return ''
}

function publicDeleteMessage(err: unknown): string {
  if (err instanceof DeleteAccountError && err.status >= 400 && err.status < 500) return err.message
  return 'Could not delete the account.'
}

async function verifyPassword(
  admin: { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> },
  userId: string,
  password: string
): Promise<boolean> {
  const { data, error } = await admin.rpc('verify_user_password', {
    p_user: userId,
    p_password: password
  })
  if (error || typeof data !== 'boolean') {
    throw new DeleteAccountError('Could not delete the account.', 500)
  }
  return data
}

const authed = withSupabase({ auth: 'user', cors: 'disabled' }, async (req, ctx) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' })
  const userId = ctx.userClaims && ctx.userClaims.id
  if (!userId) return json(401, { error: 'Sign in first.' })
  const env = readStripeEnv()
  let body: unknown = {}
  try {
    body = await req.json()
  } catch (_err) {
    body = {}
  }
  const admin = ctx.supabaseAdmin
  try {
    const userRes = await admin.auth.admin.getUserById(userId)
    const email = userRes && userRes.data && userRes.data.user && userRes.data.user.email
    if (!email) return json(401, { error: 'Sign in first.' })
    const result = await deleteAccount({
      userId: userId,
      email: email,
      body: body,
      openStripe: function () { return stripeClient(env.key, env.testMode) },
      verifyPassword: function (_email: string, password: string) {
        return verifyPassword(admin, userId, password)
      },
      db: {
        isAdmin: async function (address: string) {
          const { data, error } = await admin.from('admins').select('email').eq('email', String(address || '').toLowerCase()).maybeSingle()
          if (error) throw new DeleteAccountError('Could not delete the account.', 500)
          return !!(data && data.email)
        },
        loadProfile: async function (id: string) {
          const { data, error } = await admin
            .from('profiles')
            .select('id, membership, stripe_subscription_id, stripe_customer_id')
            .eq('id', id)
            .maybeSingle()
          if (error) throw new DeleteAccountError('Could not delete the account.', 500)
          return data
        },
        markDeletionStarted: async function (id: string) {
          const { error } = await admin.rpc('mark_account_deletion_started', { p_user: id })
          if (error) throw new Error(messageOf(error))
        },
        prepareDeletion: async function (id: string) {
          const { error } = await admin.rpc('prepare_account_deletion', { p_user: id })
          if (error) throw new Error(messageOf(error))
        },
        rollbackDeparture: async function (id: string) {
          const { error } = await admin.rpc('rollback_trainer_departure', { p_user: id })
          if (error) throw new Error(messageOf(error))
        },
        deleteHubEvents: async function (id: string) {
          const { error } = await admin.schema('private').from('hub_events').delete().eq('user_id', id)
          if (!error) return
          // prepare_account_deletion already removed these rows. A private
          // schema that is not on the Data API must not block the delete.
          if (/schema|not exposed|permission|PGRST|could not find/i.test(messageOf(error))) return
          throw new Error(messageOf(error))
        },
        deleteAvatar: async function (id: string) {
          const { error } = await admin.storage.from('avatars').remove([id + '/avatar.jpg'])
          if (error && !/not found|does not exist/i.test(messageOf(error))) {
            throw new Error(messageOf(error))
          }
        },
        deleteExerciseImages: async function (id: string) {
          await removeStorageFolder(admin.storage, 'exercise-images', id)
        },
        deleteAuthUser: async function (id: string) {
          const { error } = await admin.auth.admin.deleteUser(id)
          if (error) throw new Error(messageOf(error))
        }
      },
      disconnectGoogle: async function (id: string) {
        await disconnectUser({
          db: supabaseDb(admin),
          google: googleClient({
            fetch: fetch,
            clientId: Deno.env.get('GOOGLE_CLIENT_ID') || '',
            clientSecret: Deno.env.get('GOOGLE_CLIENT_SECRET') || ''
          }),
          userId: id,
          material: tokenKeyMaterial({
            GCAL_TOKEN_KEY: Deno.env.get('GCAL_TOKEN_KEY') || '',
            GOOGLE_CLIENT_SECRET: Deno.env.get('GOOGLE_CLIENT_SECRET') || ''
          })
        })
      }
    })
    return json(result.status, result.body)
  } catch (err) {
    const status = err instanceof DeleteAccountError ? err.status : 500
    return json(status || 500, { error: publicDeleteMessage(err) })
  }
})

export default {
  fetch: async (req: Request, ctx?: unknown) => {
    if (req.method === 'OPTIONS') return preflightResponse(req.headers.get('origin'))
    const response = await authed(req, ctx)
    return applyCors(req, response)
  }
}

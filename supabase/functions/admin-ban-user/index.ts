// Admin permanent ban and 1-click unban for Coach Trainer App (v1 Admin Moderation).
// Self-contained Edge Function (verify_jwt: true). No secrets are stored in code.
import { withSupabase } from 'npm:@supabase/server@1'
import Stripe from 'npm:stripe@23.2.0'

const SITE = 'https://coachtrainerapp.com'
const ADMIN_EMAIL = 'kinisiathletics@gmail.com'
const FROM_EMAIL = 'Coach Trainer App <noreply@mail.coachtrainerapp.com>'
const APPEAL_EMAIL = 'support@coachtrainerapp.com'
const BAN_SUBJECT = 'Your Coach Trainer App account has been permanently banned'
const STRIPE_API_VERSION = '2026-11-18.endive'
const BAN_DURATION = '876000h' // 100 years (permanent Auth-level ban)
const TEST_MODE_ON = /^(1|true|yes|on)$/i
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const COMMUNITY_RULES: Record<number, string> = {
  1: 'Be respectful',
  2: 'Stay on topic',
  3: 'No spam or unsolicited pitching',
  4: 'Protect privacy',
  5: 'Keep content safe for work (SFW)',
  6: 'No scams or misleading claims',
  7: 'Follow moderator guidance',
}

function bridgeServiceRole(): void {
  try {
    const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (legacy && !Deno.env.get('SUPABASE_SECRET_KEY')) {
      Deno.env.set('SUPABASE_SECRET_KEY', legacy)
    }
    const anon = Deno.env.get('SUPABASE_ANON_KEY')
    if (anon && !Deno.env.get('SUPABASE_PUBLISHABLE_KEY')) {
      Deno.env.set('SUPABASE_PUBLISHABLE_KEY', anon)
    }
  } catch (_err) {
    // Host may lock env once SUPABASE_SECRET_KEY is provided.
  }
}

bridgeServiceRole()

function allowedOrigin(origin: string | null): string | null {
  if (!origin || typeof origin !== 'string') return null
  if (origin === SITE) return origin
  let url: URL
  try {
    url = new URL(origin)
  } catch (_err) {
    return null
  }
  if (url.protocol !== 'http:') return null
  if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return null
  if (url.username || url.password) return null
  return origin
}

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = { vary: 'Origin' }
  const allowed = allowedOrigin(origin)
  if (!allowed) return headers
  headers['access-control-allow-origin'] = allowed
  headers['access-control-allow-methods'] = 'POST, OPTIONS'
  headers['access-control-allow-headers'] = 'authorization, apikey, content-type, x-client-info'
  headers['access-control-max-age'] = '86400'
  return headers
}

function preflightResponse(origin: string | null): Response {
  const allowed = allowedOrigin(origin)
  return new Response(null, {
    status: allowed ? 204 : 403,
    headers: corsHeaders(origin),
  })
}

function applyCors(request: Request, response: Response): Response {
  const origin = request.headers.get('origin')
  const headers = new Headers(response.headers)
  const extra = corsHeaders(origin)
  for (const key of Object.keys(extra)) {
    headers.set(key, extra[key])
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function cleanText(value: unknown, maxLen = 4000): string {
  const s = String(value == null ? '' : value).trim()
  return s.length > maxLen ? s.slice(0, maxLen) : s
}

function firstNameOf(displayName: unknown): string {
  const t = String(displayName == null ? '' : displayName).replace(/\s+/g, ' ').trim()
  if (!t) return 'there'
  return t.split(' ')[0] || 'there'
}

function validEmail(value: unknown): string {
  const email = String(value == null ? '' : value).trim()
  if (!email || email.length > 320 || /[\r\n]/.test(email)) return ''
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return ''
  return email
}

function createStripeClient(): Stripe {
  const key = Deno.env.get('STRIPE_SECRET_KEY') || ''
  const testMode = Deno.env.get('TEST_MODE') || ''
  if (!key) throw new Error('Stripe is not configured.')
  if (TEST_MODE_ON.test(testMode.trim()) && (key.startsWith('sk_live_') || key.startsWith('rk_live_'))) {
    throw new Error('Live Stripe keys are refused while TEST_MODE is on.')
  }
  return new Stripe(key, {
    apiVersion: STRIPE_API_VERSION,
    httpClient: Stripe.createFetchHttpClient(),
  })
}

async function cancelSubscriptionNow(stripe: Stripe, subId: string): Promise<boolean> {
  if (!subId) return false
  let status = ''
  try {
    const loaded = await stripe.subscriptions.retrieve(subId)
    status = loaded && loaded.status ? loaded.status : ''
  } catch (err: unknown) {
    const e = err as { code?: string; statusCode?: number }
    if (e && (e.code === 'resource_missing' || e.statusCode === 404)) return false
    throw err
  }
  if (status === 'canceled' || status === 'incomplete_expired') return false
  try {
    await stripe.subscriptions.cancel(
      subId,
      { prorate: false, invoice_now: false },
      { idempotencyKey: 'admin-ban-' + subId + '-' + crypto.randomUUID() },
    )
    return true
  } catch (err: unknown) {
    const e = err as { code?: string; statusCode?: number }
    if (e && (e.code === 'resource_missing' || e.statusCode === 404)) return false
    try {
      const again = await stripe.subscriptions.retrieve(subId)
      const after = again && again.status ? again.status : ''
      if (after === 'canceled' || after === 'incomplete_expired') return true
    } catch (readErr: unknown) {
      const re = readErr as { code?: string; statusCode?: number }
      if (re && (re.code === 'resource_missing' || re.statusCode === 404)) return false
    }
    throw err
  }
}

function buildBanTemplate(params: {
  displayName: unknown
  ruleNumber: number | null
  ruleName: string
  reason: string
}): string {
  const name = firstNameOf(params.displayName)
  const rulePart = params.ruleNumber
    ? `Rule #${params.ruleNumber} (${params.ruleName || COMMUNITY_RULES[params.ruleNumber] || 'Community Rules'})`
    : (params.ruleName ? params.ruleName : 'our Community Rules')
  return `Hi ${name}, your Coach Trainer App account has been permanently banned for violating ${rulePart}: ${params.reason}. This decision was made to protect the safety and integrity of the community. If you believe this was a mistake, you may submit an appeal at ${APPEAL_EMAIL}.`
}

async function sendBanEmail(params: {
  to: string
  text: string
  idempotencyKey: string
}): Promise<{ sent: boolean; error: string }> {
  const apiKey = (Deno.env.get('RESEND_API_KEY') || '').trim()
  if (!apiKey) return { sent: false, error: 'Email is not configured.' }
  const address = validEmail(params.to)
  if (!address) return { sent: false, error: 'No valid email address on file.' }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + apiKey,
        'content-type': 'application/json',
        'Idempotency-Key': params.idempotencyKey,
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: [address],
        subject: BAN_SUBJECT,
        text: params.text,
      }),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      return { sent: false, error: `Resend returned ${res.status}${detail ? ': ' + detail.slice(0, 160) : ''}` }
    }
    await res.text().catch(() => '')
    return { sent: true, error: '' }
  } catch (_err) {
    return { sent: false, error: 'Email send failed.' }
  }
}

async function isProtectedAdminEmail(
  adminClient: { from: (t: string) => any },
  email: string,
): Promise<boolean> {
  const lower = email.trim().toLowerCase()
  if (!lower) return false
  if (lower === ADMIN_EMAIL) return true
  const { data, error } = await adminClient
    .from('admins')
    .select('email')
    .eq('email', lower)
    .maybeSingle()
  if (error) throw new Error('Could not verify admin status.')
  return !!(data && data.email)
}

const authed = withSupabase({ auth: 'user', cors: 'disabled' }, async (req, ctx) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' })

  const callerId = ctx.userClaims && ctx.userClaims.id
  if (!callerId) return json(401, { error: 'Sign in first.' })

  const admin = ctx.supabaseAdmin
  const callerRes = await admin.auth.admin.getUserById(callerId)
  const callerEmail = callerRes?.data?.user?.email || ''
  if (!callerEmail) return json(401, { error: 'Sign in first.' })

  const callerIsAdmin = await isProtectedAdminEmail(admin, callerEmail)
  if (!callerIsAdmin) return json(403, { error: 'Not authorized.' })

  let body: Record<string, unknown> = {}
  try {
    const parsed = await req.json()
    if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>
  } catch (_err) {
    body = {}
  }

  const action = cleanText(body.action, 20).toLowerCase()
  const targetId = cleanText(body.userId, 64)
  if (action !== 'ban' && action !== 'unban') {
    return json(400, { error: 'Choose action "ban" or "unban".' })
  }
  if (!UUID_RE.test(targetId)) {
    return json(400, { error: 'Provide a valid userId.' })
  }
  if (targetId === callerId) {
    return json(403, { error: 'Admin accounts cannot be moderated.' })
  }

  const targetAuthRes = await admin.auth.admin.getUserById(targetId)
  const targetAuthUser = targetAuthRes?.data?.user
  if (!targetAuthUser) {
    return json(404, { error: 'That account was not found.' })
  }
  const targetEmail = targetAuthUser.email || ''
  if (await isProtectedAdminEmail(admin, targetEmail)) {
    return json(403, { error: 'Admin accounts cannot be moderated.' })
  }

  const { data: profile, error: profErr } = await admin
    .from('profiles')
    .select('id, email, display_name, membership, stripe_subscription_id, stripe_customer_id, billing_status, access_approved, pre_ban_access_approved, banned_at, ban_reason, plan_end_email_kind')
    .eq('id', targetId)
    .maybeSingle()

  if (profErr) return json(500, { error: 'Could not load that account.' })
  if (!profile) return json(404, { error: 'That account was not found.' })

  if (action === 'unban') {
    const reason = cleanText(body.reason, 1000) || null

    const { error: authErr } = await admin.auth.admin.updateUserById(targetId, {
      ban_duration: 'none',
    })
    if (authErr) return json(500, { error: 'Could not unban that account in Auth.' })

    const nextEmailKind = profile.plan_end_email_kind === 'banned' ? null : profile.plan_end_email_kind
    const restoredApproved = typeof profile.pre_ban_access_approved === 'boolean'
      ? profile.pre_ban_access_approved
      : false
    const { error: updErr } = await admin
      .from('profiles')
      .update({
        banned_at: null,
        ban_reason: null,
        access_approved: restoredApproved,
        pre_ban_access_approved: null,
        plan_end_email_kind: nextEmailKind,
      })
      .eq('id', targetId)
    if (updErr) return json(500, { error: 'Could not update profile after unban.' })

    const { data: actRow, error: actErr } = await admin
      .from('moderation_actions')
      .insert({
        user_id: targetId,
        actor_id: callerId,
        action: 'unban',
        reason,
      })
      .select('id, created_at')
      .single()

    return json(200, {
      ok: true,
      unbanned: true,
      userId: targetId,
      actionId: actErr ? null : actRow?.id || null,
    })
  }

  // action === 'ban'
  const rawRuleNum = body.ruleNumber != null && body.ruleNumber !== '' ? Number(body.ruleNumber) : null
  const ruleNumber = rawRuleNum != null && Number.isInteger(rawRuleNum) && rawRuleNum >= 1 && rawRuleNum <= 7
    ? rawRuleNum
    : null
  const ruleName = cleanText(body.ruleName, 160) || (ruleNumber ? COMMUNITY_RULES[ruleNumber] : '')
  const reason = cleanText(body.reason, 1000)
  if (!reason) {
    return json(400, { error: 'Enter a ban reason.' })
  }

  const customBody = cleanText(body.messageBody, 4000)
  const messageBody = customBody || buildBanTemplate({
    displayName: profile.display_name,
    ruleNumber,
    ruleName,
    reason,
  })

  const bannedAt = new Date().toISOString()
  const priorApproved = profile.banned_at != null && typeof profile.pre_ban_access_approved === 'boolean'
    ? profile.pre_ban_access_approved
    : Boolean(profile.access_approved)

  // 1. Mark banned_at + access_approved=false + plan_end_email_kind='banned' BEFORE Stripe cancel so any
  //    racing customer.subscription.deleted webhook skips plan-ended email and live sessions are locked.
  const { error: preMarkErr } = await admin
    .from('profiles')
    .update({
      banned_at: bannedAt,
      ban_reason: reason,
      access_approved: false,
      pre_ban_access_approved: priorApproved,
      plan_end_email_kind: 'banned',
    })
    .eq('id', targetId)
  if (preMarkErr) {
    return json(500, { error: 'Could not start account ban.' })
  }

  // 2. Cancel active Stripe subscription immediately with no refund.
  const subId = profile.stripe_subscription_id ? String(profile.stripe_subscription_id) : ''
  let stripeCanceled = false
  if (subId) {
    try {
      const stripe = createStripeClient()
      stripeCanceled = await cancelSubscriptionNow(stripe, subId)
    } catch (_err) {
      // Roll back pre-mark if Stripe cancel failed so the admin can retry cleanly.
      await admin
        .from('profiles')
        .update({
          banned_at: profile.banned_at,
          ban_reason: profile.ban_reason,
          access_approved: profile.access_approved,
          pre_ban_access_approved: profile.pre_ban_access_approved,
          plan_end_email_kind: profile.plan_end_email_kind,
        })
        .eq('id', targetId)
      return json(502, { error: 'Could not cancel the active Stripe subscription. Ban was rolled back.' })
    }
  }

  // 3. Apply 7-day grace window to solo Free Clients, end links, and revoke active sessions.
  const { data: prepData, error: prepErr } = await admin.rpc('prepare_account_ban', {
    p_user: targetId,
  })
  if (prepErr) {
    return json(500, { error: 'Could not finalize ban cleanup.' })
  }
  const freeClientsGraced = Number((prepData as { free_clients?: number } | null)?.free_clients || 0)

  // 4. Finalize profile ban state.
  const profilePatch: Record<string, unknown> = {
    banned_at: bannedAt,
    ban_reason: reason,
    access_approved: false,
    pre_ban_access_approved: priorApproved,
    listed: false,
    beta_locked: false,
    muted_until: null,
    plan_end_email_kind: 'banned',
  }
  if (subId) {
    profilePatch.membership = 'none'
    profilePatch.billing_status = 'canceled'
    profilePatch.stripe_subscription_id = null
    profilePatch.cancel_at = null
    profilePatch.plan_ended_at = bannedAt
  }
  const { error: finalProfErr } = await admin
    .from('profiles')
    .update(profilePatch)
    .eq('id', targetId)
  if (finalProfErr) {
    return json(500, { error: 'Could not save banned profile state.' })
  }

  // 5. Hard-ban in Supabase Auth (blocks sign-in & re-signup with the same email).
  const { error: authBanErr } = await admin.auth.admin.updateUserById(targetId, {
    ban_duration: BAN_DURATION,
  })
  if (authBanErr) {
    return json(500, { error: 'Profile was banned, but Auth ban failed. Retry to lock Auth.' })
  }

  // 6. Log moderation action.
  const { data: actRow, error: actErr } = await admin
    .from('moderation_actions')
    .insert({
      user_id: targetId,
      actor_id: callerId,
      action: 'ban',
      rule_number: ruleNumber,
      rule_name: ruleName || null,
      reason,
      message_body: messageBody,
    })
    .select('id, created_at')
    .single()
  const actionId = !actErr && actRow?.id ? String(actRow.id) : crypto.randomUUID()

  // 7. Send Template #4 email via Resend (non-fatal if delivery fails).
  const recipientEmail = targetEmail || (profile.email ? String(profile.email) : '')
  const mail = await sendBanEmail({
    to: recipientEmail,
    text: messageBody,
    idempotencyKey: `admin-ban/${targetId}/${actionId}`,
  })

  return json(200, {
    ok: true,
    banned: true,
    userId: targetId,
    actionId,
    bannedAt,
    stripeCanceled,
    freeClientsGraced,
    emailSent: mail.sent,
    emailError: mail.error || null,
  })
})

export default {
  fetch: async (req: Request, ctx?: unknown) => {
    if (req.method === 'OPTIONS') return preflightResponse(req.headers.get('origin'))
    const response = await authed(req, ctx)
    return applyCors(req, response)
  },
}

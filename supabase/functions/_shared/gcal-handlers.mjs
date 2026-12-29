// HTTP handlers for gcal-oauth and gcal-sync.
// The Edge Function verifies the Supabase JWT before calling these.
// Do not deploy until William says so.

import {
  CALENDAR_SUMMARY,
  STATE_TTL_MS,
  authUrl,
  decryptSecret,
  disconnectUser,
  encryptSecret,
  googleClient,
  returnUrl,
  runSync,
  safeOrigin,
  tokenKeyMaterial
} from './gcal.mjs'

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  })
}

function redirect(origin, flag) {
  return new Response(null, {
    status: 302,
    headers: { location: returnUrl(origin, flag), 'cache-control': 'no-store' }
  })
}

function clip(value) {
  return String(value || '').slice(0, 500)
}

function rpcJson(data) {
  if (typeof data === 'string') {
    try { return JSON.parse(data) } catch (_err) { return {} }
  }
  if (data && typeof data === 'object') return data
  return {}
}

function dirtyMoved(current, claimed) {
  if (current == null) return false
  if (claimed == null || claimed === '') return true
  const left = Date.parse(current)
  const right = Date.parse(claimed)
  if (isFinite(left) && isFinite(right)) return left > right
  return String(current) !== String(claimed)
}

async function randomState(randomBytes) {
  const bytes = new Uint8Array(32)
  if (typeof randomBytes === 'function') {
    const next = await randomBytes(32)
    for (let i = 0; i < 32; i++) bytes[i] = next[i]
  } else {
    crypto.getRandomValues(bytes)
  }
  let hex = ''
  for (let i = 0; i < bytes.length; i++) hex += ('0' + bytes[i].toString(16)).slice(-2)
  return hex
}

export function supabaseDb(admin) {
  function fail(error, fallback) {
    if (!error) return
    throw new Error(clip(error.message || error.details || fallback))
  }
  return {
    async insertState(row) {
      const { error } = await admin.from('gcal_oauth_states').insert(row)
      fail(error, 'Could not start Google Calendar.')
    },
    async consumeState(state) {
      const now = new Date().toISOString()
      const { data, error } = await admin.from('gcal_oauth_states')
        .update({ used_at: now })
        .eq('state', state)
        .is('used_at', null)
        .gt('expires_at', now)
        .select('user_id, return_origin')
        .maybeSingle()
      fail(error, 'Could not connect Google Calendar.')
      return data || null
    },
    async approved(userId) {
      // Full access is the same rule the database uses: admin, or not banned
      // and paid (including an active trial), complimentary, or Free Client.
      const mode = await admin.rpc('access_allowed', { p_user: userId })
      fail(mode.error, 'Could not connect Google Calendar.')
      const data = rpcJson(mode.data)
      return data.allowed === true
    },
    async getConnection(userId) {
      const { data, error } = await admin.from('gcal_connections').select('*').eq('user_id', userId).maybeSingle()
      fail(error, 'Could not read Google Calendar.')
      return data || null
    },
    async saveConnection(row) {
      const { error } = await admin.from('gcal_connections').upsert(row, { onConflict: 'user_id' })
      fail(error, 'Could not save Google Calendar.')
    },
    async saveTokens(userId, fields) {
      const { error } = await admin.from('gcal_connections').update(Object.assign({ updated_at: new Date().toISOString() }, fields)).eq('user_id', userId)
      fail(error, 'Could not save Google Calendar.')
    },
    async saveCalendar(userId, calendarId, summary) {
      const { error } = await admin.from('gcal_connections').update({
        calendar_id: calendarId,
        calendar_summary: summary || CALENDAR_SUMMARY,
        status: 'connected',
        last_error: null,
        updated_at: new Date().toISOString()
      }).eq('user_id', userId)
      fail(error, 'Could not save Google Calendar.')
    },
    async listEvents(userId) {
      const { data, error } = await admin.rpc('gcal_events_for_user', { p_user: userId })
      fail(error, 'Could not read workouts.')
      if (typeof data === 'string') {
        try { return JSON.parse(data) } catch (_err) { return { timezone: 'UTC', events: [] } }
      }
      return data || { timezone: 'UTC', events: [] }
    },
    async listMap(userId) {
      const { data, error } = await admin.from('gcal_event_map').select('source_key, google_event_id, payload_hash').eq('user_id', userId)
      fail(error, 'Could not read Google Calendar.')
      return data || []
    },
    async upsertMap(row) {
      const { error } = await admin.from('gcal_event_map').upsert(Object.assign({ updated_at: new Date().toISOString() }, row), { onConflict: 'user_id,source_key' })
      fail(error, 'Could not save Google Calendar.')
    },
    async deleteMap(userId, sourceKey) {
      const { error } = await admin.from('gcal_event_map').delete().eq('user_id', userId).eq('source_key', sourceKey)
      fail(error, 'Could not save Google Calendar.')
    },
    async clearMap(userId) {
      const { error } = await admin.from('gcal_event_map').delete().eq('user_id', userId)
      fail(error, 'Could not save Google Calendar.')
    },
    async claimSync(userId) {
      const { data, error } = await admin.rpc('gcal_claim_sync', { p_user: userId })
      fail(error, 'Could not sync Google Calendar.')
      const row = rpcJson(data)
      return {
        claimed: !!row.claimed,
        dirty_at: row.dirty_at || null,
        lock_token: row.lock_token || null
      }
    },
    async markReconnect(userId, message) {
      const { error } = await admin.from('gcal_connections').update({
        status: 'needs_reconnect',
        access_token: null,
        token_expires_at: null,
        last_error: clip(message),
        sync_locked_until: null,
        sync_lock_token: null,
        updated_at: new Date().toISOString()
      }).eq('user_id', userId)
      fail(error, 'Could not save Google Calendar.')
      await admin.from('gcal_sync_queue').delete().eq('user_id', userId)
    },
    async markSynced(userId, dirtyAt) {
      const { data, error } = await admin.rpc('gcal_finish_sync', {
        p_user: userId,
        p_dirty_at: dirtyAt || null,
        p_ok: true
      })
      fail(error, 'Could not save Google Calendar.')
      const row = rpcJson(data)
      return { kept: !!row.kept, dirty_at: row.dirty_at || null }
    },
    async releaseSync(userId, token) {
      if (!userId || !token) return
      const { error } = await admin.rpc('gcal_release_sync', { p_user: userId, p_token: token })
      fail(error, 'Could not save Google Calendar.')
    },
    async queueSync(userId) {
      const now = Date.now()
      const { error } = await admin.from('gcal_sync_queue').upsert({
        user_id: userId,
        dirty_at: new Date(now).toISOString(),
        attempts: 0,
        next_retry_at: new Date(now + 5 * 60 * 1000).toISOString()
      }, { onConflict: 'user_id', ignoreDuplicates: true })
      fail(error, 'Could not sync Google Calendar.')
    },
    async failQueue(userId, message, claimedDirtyAt) {
      const { data, error: readError } = await admin.from('gcal_sync_queue').select('attempts, dirty_at').eq('user_id', userId).maybeSingle()
      fail(readError, 'Could not sync Google Calendar.')
      const attempts = Math.min(1000, ((data && data.attempts) || 0) + 1)
      const delayMin = Math.min(60, Math.pow(2, Math.min(attempts, 6)))
      const next = new Date(Date.now() + delayMin * 60 * 1000).toISOString()
      const errorText = clip(message)
      if (!data) {
        const { error } = await admin.from('gcal_sync_queue').insert({
          user_id: userId,
          dirty_at: new Date().toISOString(),
          attempts: attempts,
          next_retry_at: next,
          last_error: errorText
        })
        if (!error || error.code !== '23505') fail(error, 'Could not sync Google Calendar.')
      } else if (dirtyMoved(data.dirty_at, claimedDirtyAt)) {
        const { error } = await admin.from('gcal_sync_queue').update({
          attempts: attempts,
          last_error: errorText
        }).eq('user_id', userId).eq('dirty_at', data.dirty_at)
        fail(error, 'Could not sync Google Calendar.')
      } else {
        let update = admin.from('gcal_sync_queue').update({
          attempts: attempts,
          next_retry_at: next,
          last_error: errorText
        }).eq('user_id', userId)
        if (claimedDirtyAt) update = update.eq('dirty_at', claimedDirtyAt)
        const { error } = await update
        fail(error, 'Could not sync Google Calendar.')
      }
      const { error } = await admin.from('gcal_connections').update({
        last_error: clip(message),
        updated_at: new Date().toISOString()
      }).eq('user_id', userId)
      fail(error, 'Could not sync Google Calendar.')
    },
    async deleteUserRows(userId) {
      await admin.from('gcal_event_map').delete().eq('user_id', userId)
      await admin.from('gcal_sync_queue').delete().eq('user_id', userId)
      await admin.from('gcal_oauth_states').delete().eq('user_id', userId)
      const { error } = await admin.from('gcal_connections').delete().eq('user_id', userId)
      fail(error, 'Could not disconnect Google Calendar.')
    },
    async dueUsers(limit) {
      const now = new Date().toISOString()
      const cap = limit || 20
      const { data, error } = await admin.from('gcal_sync_queue').select('user_id').lte('next_retry_at', now).order('next_retry_at', { ascending: true }).limit(cap)
      fail(error, 'Could not sync Google Calendar.')
      return (data || []).map(function (row) { return row.user_id })
    },
    async status(userId) {
      const row = await this.getConnection(userId)
      if (!row) {
        return { connected: false, calendar_summary: CALENDAR_SUMMARY, needs_reconnect: false }
      }
      return {
        connected: row.status === 'connected' && !!row.calendar_id,
        calendar_summary: row.calendar_summary || CALENDAR_SUMMARY,
        needs_reconnect: row.status === 'needs_reconnect'
      }
    },
    async syncSecretOk(secret) {
      try {
        const { data, error } = await admin.rpc('gcal_sync_secret_ok', { p_secret: secret })
        if (error) return false
        return data === true
      } catch (_err) {
        return false
      }
    }
  }
}

export async function hasSyncSecret(db, header) {
  if (!header || !/^[0-9a-f]{64}$/.test(header)) return false
  try {
    return (await db.syncSecretOk(header)) === true
  } catch (_err) {
    return false
  }
}

function client(env, fetchImpl) {
  return googleClient({
    fetch: fetchImpl,
    clientId: env.GOOGLE_CLIENT_ID || '',
    clientSecret: env.GOOGLE_CLIENT_SECRET || ''
  })
}

export async function startOauth(ctx) {
  const env = ctx.env || {}
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json(500, { error: 'Could not connect Google Calendar.' })
  if (!tokenKeyMaterial(env)) return json(500, { error: 'Could not connect Google Calendar.' })
  const userId = ctx.userId
  if (!userId) return json(401, { error: 'Sign in first.' })
  const approved = await ctx.db.approved(userId)
  if (!approved) return json(403, { error: 'Choose a plan to continue.' })
  const state = await randomState(ctx.randomBytes)
  const origin = safeOrigin(ctx.origin)
  await ctx.db.insertState({
    state: state,
    user_id: userId,
    return_origin: origin,
    expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString()
  })
  return json(200, { url: authUrl(state, env.GOOGLE_CLIENT_ID) })
}

export async function finishOauth(ctx) {
  const env = ctx.env || {}
  const url = new URL(ctx.url)
  const googleError = url.searchParams.get('error') || ''
  const code = url.searchParams.get('code') || ''
  const state = url.searchParams.get('state') || ''
  const consumed = state ? await ctx.db.consumeState(state) : null
  const origin = consumed && consumed.return_origin
  if (googleError || !code || !consumed || !consumed.user_id) return redirect(origin, 'error')
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !tokenKeyMaterial(env)) return redirect(origin, 'error')
  const google = client(env, ctx.fetchImpl)
  const exchanged = await google.exchange(code)
  if (!exchanged.ok || !exchanged.json || !exchanged.json.refresh_token) return redirect(origin, 'error')
  const material = tokenKeyMaterial(env)
  const seconds = Number(exchanged.json.expires_in) || 3600
  const existing = await ctx.db.getConnection(consumed.user_id)
  await ctx.db.saveConnection({
    user_id: consumed.user_id,
    refresh_token: await encryptSecret(exchanged.json.refresh_token, material),
    access_token: exchanged.json.access_token ? await encryptSecret(exchanged.json.access_token, material) : null,
    token_expires_at: new Date(Date.now() + seconds * 1000).toISOString(),
    calendar_id: existing && existing.calendar_id ? existing.calendar_id : null,
    calendar_summary: CALENDAR_SUMMARY,
    status: 'connected',
    last_error: null,
    updated_at: new Date().toISOString()
  })
  try {
    if (!existing || !existing.calendar_id) {
      const zoneFeed = await ctx.db.listEvents(consumed.user_id)
      const zone = zoneFeed && zoneFeed.timezone ? zoneFeed.timezone : 'UTC'
      const created = await google.createCalendar(exchanged.json.access_token, zone)
      if (!created.ok || !created.json || !created.json.id) return redirect(origin, 'error')
      await ctx.db.saveCalendar(consumed.user_id, created.json.id, created.json.summary || CALENDAR_SUMMARY)
    }
    try {
      await ctx.db.queueSync(consumed.user_id)
    } catch (_queue) {
      console.error('gcal queue write failed')
    }
    await syncOne(ctx, consumed.user_id)
  } catch (_err) {
    // The calendar row is saved. The queue retries the push.
    if (!existing || !existing.calendar_id) {
      const still = await ctx.db.getConnection(consumed.user_id)
      if (!still || !still.calendar_id) return redirect(origin, 'error')
    }
  }
  return redirect(origin, 'connected')
}

export async function disconnectOauth(ctx) {
  if (!ctx.userId) return json(401, { error: 'Sign in first.' })
  await disconnectUser({
    db: ctx.db,
    google: client(ctx.env || {}, ctx.fetchImpl),
    userId: ctx.userId,
    material: tokenKeyMaterial(ctx.env || {})
  })
  return json(200, { ok: true })
}

export async function statusOauth(ctx) {
  if (!ctx.userId) return json(401, { error: 'Sign in first.' })
  const row = await ctx.db.status(ctx.userId)
  return json(200, {
    connected: !!row.connected,
    calendar_summary: row.calendar_summary || CALENDAR_SUMMARY,
    needs_reconnect: !!row.needs_reconnect
  })
}

export async function handleOauth(req, ctx) {
  if (req.method === 'GET') {
    return finishOauth(Object.assign({}, ctx, { url: req.url }))
  }
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' })
  if (!ctx.userId) return json(401, { error: 'Sign in first.' })
  let body = {}
  try { body = await req.json() } catch (_err) { body = {} }
  const action = body && body.action
  if (action === 'start') return startOauth(Object.assign({}, ctx, { origin: body.origin || '' }))
  if (action === 'disconnect') return disconnectOauth(ctx)
  if (action === 'status') return statusOauth(ctx)
  return json(400, { error: 'Could not connect Google Calendar.' })
}

export async function syncOne(ctx, userId) {
  try {
    const result = await runSync({
      db: ctx.db,
      google: client(ctx.env || {}, ctx.fetchImpl),
      userId: userId,
      material: tokenKeyMaterial(ctx.env || {})
    })
    return result
  } catch (err) {
    try { await ctx.db.failQueue(userId, err && err.message, err && err.gcalDirtyAt) } catch (_queue) {
      console.error('gcal queue write failed')
    }
    return { ok: false, error: clip(err && err.message) }
  }
}

const DRAIN_LIMIT = 10

export async function handleSync(req, ctx) {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' })
  let body = {}
  try { body = await req.json() } catch (_err) { body = {} }
  if (ctx.userId && !ctx.service) {
    const result = await syncOne(ctx, ctx.userId)
    const ids = await ctx.db.dueUsers(DRAIN_LIMIT)
    let drained = 0
    for (let i = 0; i < ids.length && drained < DRAIN_LIMIT; i++) {
      if (ids[i] === ctx.userId) continue
      await syncOne(ctx, ids[i])
      drained += 1
    }
    const failed = result && result.ok === false && result.error
    return json(failed ? 502 : 200, Object.assign({}, result || { ok: true }, { drained: drained }))
  }
  if (!ctx.service) return json(401, { error: 'Sign in first.' })
  if (body && body.user_id) {
    const result = await syncOne(ctx, String(body.user_id))
    return json(200, result || { ok: true })
  }
  const ids = await ctx.db.dueUsers()
  const results = []
  for (let i = 0; i < ids.length; i++) results.push(await syncOne(ctx, ids[i]))
  return json(200, { ok: true, count: results.length })
}

export async function readRefresh(stored, env) {
  return decryptSecret(stored, tokenKeyMaterial(env))
}

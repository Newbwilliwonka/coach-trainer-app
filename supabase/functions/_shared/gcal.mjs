// Google Calendar push sync. No secrets belong in this file.
// Scope is calendar.app.created only. calendarList.list is not used.
// Do not deploy until William says so.

export const SCOPE = 'https://www.googleapis.com/auth/calendar.app.created'
export const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
export const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
export const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke'
export const CALENDAR_API = 'https://www.googleapis.com/calendar/v3'
export const REDIRECT_URI = 'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-oauth'
export const CALENDAR_SUMMARY = 'Coach Trainer'
export const SITE = 'https://coachtrainerapp.com'
export const STATE_TTL_MS = 10 * 60 * 1000
export const DESCRIPTION = 'https://coachtrainerapp.com'

export function safeOrigin(value) {
  if (!value || typeof value !== 'string') return SITE
  let url
  try { url = new URL(value) } catch (_err) { return SITE }
  if (url.origin === SITE) return SITE
  if (url.protocol !== 'http:') return SITE
  if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return SITE
  if (url.username || url.password) return SITE
  return url.origin
}

export function returnUrl(origin, flag) {
  const which = flag === 'connected' ? 'connected' : 'error'
  return safeOrigin(origin) + '/#/programs?gcal=' + which
}

export function authUrl(state, clientId) {
  const params = new URLSearchParams()
  params.set('client_id', String(clientId || ''))
  params.set('redirect_uri', REDIRECT_URI)
  params.set('response_type', 'code')
  params.set('scope', SCOPE)
  params.set('access_type', 'offline')
  params.set('prompt', 'consent')
  params.set('state', String(state || ''))
  const url = AUTH_ENDPOINT + '?' + params.toString()
  if (params.get('scope') !== SCOPE) throw new Error('Google Calendar scope was not limited.')
  return url
}

export function scopeIsAppCreatedOnly(url) {
  const params = new URL(url).searchParams
  if (params.get('scope') !== SCOPE) return false
  if (params.get('response_type') !== 'code') return false
  if (params.get('access_type') !== 'offline') return false
  if (params.get('prompt') !== 'consent') return false
  if (params.get('redirect_uri') !== REDIRECT_URI) return false
  const scope = params.get('scope')
  if (scope.indexOf('calendar.events') !== -1) return false
  if (scope.indexOf('calendar.calendars') !== -1) return false
  if (scope === 'https://www.googleapis.com/auth/calendar') return false
  return true
}

export function safeTitle(title) {
  let text = String(title == null ? '' : title).replace(/\s+/g, ' ').trim()
  if (!text) return 'Workout'
  text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, 'Client')
  text = text.replace(/\s+/g, ' ').trim()
  text = text.replace(/(\s[–-]\s*)+$/g, '').trim()
  if (!text || text.indexOf('@') !== -1) return 'Workout'
  return text.slice(0, 180)
}

function pad(n) {
  return (n < 10 ? '0' : '') + n
}

function nextDay(day) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''))
  if (!parts) return day
  const dt = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])))
  dt.setUTCDate(dt.getUTCDate() + 1)
  return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate())
}

function addMinutes(day, time, minutes) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''))
  const clock = /^(\d{2}):(\d{2})/.exec(String(time || ''))
  if (!parts || !clock) return { day: day, time: time || '00:00' }
  const dt = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), Number(clock[1]), Number(clock[2])))
  dt.setUTCMinutes(dt.getUTCMinutes() + minutes)
  return {
    day: dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate()),
    time: pad(dt.getUTCHours()) + ':' + pad(dt.getUTCMinutes())
  }
}

export function googleEvent(event, zone) {
  const title = safeTitle(event && event.title)
  const day = String(event && event.day || '')
  const start = event && event.start ? String(event.start).slice(0, 5) : ''
  const end = event && event.end ? String(event.end).slice(0, 5) : ''
  const useZone = zone && /^[A-Za-z0-9_+-]{1,64}(\/[A-Za-z0-9_+-]{1,64}){0,3}$/.test(zone) ? zone : 'UTC'
  const body = {
    summary: title,
    description: DESCRIPTION
  }
  if (!start) {
    body.start = { date: day }
    body.end = { date: nextDay(day) }
    return body
  }
  let endDay = day
  let endTime = end
  if (!end || end <= start) {
    const plus = addMinutes(day, start, 60)
    endDay = plus.day
    endTime = plus.time
  }
  body.start = { dateTime: day + 'T' + start + ':00', timeZone: useZone }
  body.end = { dateTime: endDay + 'T' + endTime + ':00', timeZone: useZone }
  return body
}

function hex(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += ('0' + bytes[i].toString(16)).slice(-2)
  return out
}

function b64(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

function fromB64(text) {
  const bin = atob(String(text || ''))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function importKey(material) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(material)))
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export function tokenKeyMaterial(env) {
  env = env || {}
  return String(env.GCAL_TOKEN_KEY || env.GOOGLE_CLIENT_SECRET || '')
}

export async function encryptSecret(plain, material) {
  if (!material) throw new Error('Missing token key.')
  const key = await importKey(material)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv },
    key,
    new TextEncoder().encode(String(plain))
  ))
  return 'v1.' + b64(iv) + '.' + b64(cipher)
}

export async function decryptSecret(stored, material) {
  const parts = String(stored || '').split('.')
  if (parts.length !== 3 || parts[0] !== 'v1' || !material) throw new Error('Token could not be read.')
  const key = await importKey(material)
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(parts[1]) },
    key,
    fromB64(parts[2])
  )
  return new TextDecoder().decode(plain)
}

export async function payloadHash(event, zone) {
  const body = googleEvent(event, zone)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body)))
  return hex(new Uint8Array(digest))
}

export function sourceKey(event) {
  return String(event && (event.source_key || event.id) || '')
}

const EVENT_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuv'

// Google event ids are base32hex: [a-v0-9], 5 to 1024 characters.
// The same calendar and source key always produce the same id, so a retry
// that already inserted the event gets 409 and patches instead of duplicating.
export async function googleEventId(calendarId, sourceKeyValue) {
  const digest = new Uint8Array(await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(String(calendarId || '') + ':' + String(sourceKeyValue || ''))
  ))
  let value = 0
  let bits = 0
  let out = ''
  for (let i = 0; i < digest.length; i++) {
    value = (value << 8) | digest[i]
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += EVENT_ID_ALPHABET[(value >> bits) & 31]
    }
  }
  if (bits > 0) out += EVENT_ID_ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function validGoogleEventId(id) {
  return /^[a-v0-9]{5,1024}$/.test(String(id || ''))
}

export function planDiff(events, mapped) {
  const byKey = new Map()
  ;(mapped || []).forEach(function (row) {
    if (row && row.source_key) byKey.set(row.source_key, row)
  })
  const seen = new Set()
  const insert = []
  const patch = []
  const unchanged = []
  ;(events || []).forEach(function (event) {
    const key = sourceKey(event)
    if (!key) return
    seen.add(key)
    const prev = byKey.get(key)
    if (!prev) insert.push(event)
    else if (prev.payload_hash === event.hash) unchanged.push(event)
    else patch.push(Object.assign({}, event, { google_event_id: prev.google_event_id }))
  })
  const remove = []
  ;(mapped || []).forEach(function (row) {
    if (row && row.source_key && !seen.has(row.source_key)) remove.push(row)
  })
  return { insert: insert, patch: patch, unchanged: unchanged, remove: remove }
}

export function errorCode(json) {
  if (!json || typeof json !== 'object') return ''
  if (typeof json.error === 'string') return json.error
  if (json.error && typeof json.error === 'object') {
    if (typeof json.error.status === 'string') return json.error.status
    const errors = json.error.errors
    if (Array.isArray(errors) && errors[0] && errors[0].reason) return String(errors[0].reason)
    if (typeof json.error.message === 'string' && /invalid_grant/i.test(json.error.message)) return 'invalid_grant'
  }
  return ''
}

export function isInvalidGrant(json) {
  return errorCode(json) === 'invalid_grant'
}

export function isNotFound(status) {
  return Number(status) === 404
}

export function isConflict(status) {
  return Number(status) === 409
}

function clipError(value) {
  return String(value || 'Google Calendar sync failed.').slice(0, 500)
}

async function readJson(res) {
  const text = await res.text()
  if (!text) return {}
  try { return JSON.parse(text) } catch (_err) { return { error: text.slice(0, 180) } }
}

export function googleClient(opts) {
  const fetchImpl = opts && opts.fetch
  const clientId = opts && opts.clientId
  const clientSecret = opts && opts.clientSecret
  if (typeof fetchImpl !== 'function') throw new Error('Missing fetch.')

  async function form(url, body) {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString()
    })
    const json = await readJson(res)
    return { status: res.status, ok: res.ok, json: json }
  }

  async function api(access, method, path, body) {
    const headers = { authorization: 'Bearer ' + access }
    let payload
    if (body !== undefined) {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(body)
    }
    const res = await fetchImpl(CALENDAR_API + path, { method: method, headers: headers, body: payload })
    const json = await readJson(res)
    return { status: res.status, ok: res.ok, json: json }
  }

  return {
    exchange: function (code) {
      return form(TOKEN_ENDPOINT, {
        code: code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: REDIRECT_URI,
        grant_type: 'authorization_code'
      })
    },
    refresh: function (refreshToken) {
      return form(TOKEN_ENDPOINT, {
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token'
      })
    },
    revoke: function (token) {
      return form(REVOKE_ENDPOINT, { token: token })
    },
    createCalendar: function (access, zone) {
      return api(access, 'POST', '/calendars', {
        summary: CALENDAR_SUMMARY,
        timeZone: zone || 'UTC'
      })
    },
    getCalendar: function (access, calendarId) {
      return api(access, 'GET', '/calendars/' + encodeURIComponent(calendarId))
    },
    removeCalendar: function (access, calendarId) {
      return api(access, 'DELETE', '/calendars/' + encodeURIComponent(calendarId))
    },
    insertEvent: function (access, calendarId, body) {
      return api(access, 'POST', '/calendars/' + encodeURIComponent(calendarId) + '/events', body)
    },
    patchEvent: function (access, calendarId, eventId, body) {
      return api(access, 'PATCH', '/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId), body)
    },
    deleteEvent: function (access, calendarId, eventId) {
      return api(access, 'DELETE', '/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId))
    }
  }
}

async function accessFor(connection, google, material, db) {
  const refreshToken = await decryptSecret(connection.refresh_token, material)
  const expires = connection.token_expires_at ? Date.parse(connection.token_expires_at) : 0
  if (connection.access_token && expires > Date.now() + 60 * 1000) {
    try {
      return { access: await decryptSecret(connection.access_token, material), refreshToken: refreshToken }
    } catch (_err) {}
  }
  const refreshed = await google.refresh(refreshToken)
  if (isInvalidGrant(refreshed.json)) {
    await db.markReconnect(connection.user_id, 'Google Calendar needs to be connected again.')
    return { needsReconnect: true }
  }
  if (!refreshed.ok || !refreshed.json || !refreshed.json.access_token) {
    throw new Error(clipError(refreshed.json && (refreshed.json.error_description || refreshed.json.error)))
  }
  const access = refreshed.json.access_token
  const nextRefresh = refreshed.json.refresh_token || refreshToken
  const seconds = Number(refreshed.json.expires_in) || 3600
  await db.saveTokens(connection.user_id, {
    refresh_token: await encryptSecret(nextRefresh, material),
    access_token: await encryptSecret(access, material),
    token_expires_at: new Date(Date.now() + seconds * 1000).toISOString()
  })
  return { access: access, refreshToken: nextRefresh }
}

async function hashedEvents(feed, zone) {
  const events = feed && Array.isArray(feed.events) ? feed.events : []
  const out = []
  for (let i = 0; i < events.length; i++) {
    const event = events[i]
    const key = sourceKey(event)
    if (!key) continue
    out.push(Object.assign({}, event, {
      source_key: key,
      hash: await payloadHash(event, zone)
    }))
  }
  return out
}

async function rememberEvent(db, userId, sourceKeyValue, googleEventIdValue, hash) {
  await db.upsertMap({
    user_id: userId,
    source_key: sourceKeyValue,
    google_event_id: googleEventIdValue,
    payload_hash: hash
  })
}

export async function runSync(input) {
  const db = input.db
  const google = input.google
  const userId = input.userId
  const material = input.material
  const connection = await db.getConnection(userId)
  if (!connection || !connection.refresh_token) return { ok: true, skipped: true }
  if (connection.status === 'needs_reconnect') return { ok: false, needsReconnect: true, skipped: true }

  const claim = await db.claimSync(userId)
  if (!claim || !claim.claimed) return { ok: true, skipped: true, locked: true }
  const lockToken = claim.lock_token
  let seenDirty = claim.dirty_at || null

  try {
    const token = await accessFor(connection, google, material, db)
    if (token.needsReconnect) return { ok: false, needsReconnect: true }

    let recreated = false
    let calendarId = connection.calendar_id || ''
    let kept = false

    async function pushOnce() {
      const feed = await db.listEvents(userId)
      const zone = feed && feed.timezone ? feed.timezone : 'UTC'
      let events = await hashedEvents(feed, zone)
      let map = await db.listMap(userId)

      async function recreate() {
        if (recreated) throw new Error('Coach Trainer calendar could not be recreated.')
        recreated = true
        const created = await google.createCalendar(token.access, zone)
        if (!created.ok || !created.json || !created.json.id) {
          throw new Error('Coach Trainer calendar could not be recreated.')
        }
        calendarId = created.json.id
        await db.saveCalendar(userId, calendarId, CALENDAR_SUMMARY)
        await db.clearMap(userId)
        map = []
      }

      if (!calendarId) await recreate()

      for (let pass = 0; pass < 2; pass++) {
        const plan = planDiff(events, map)
        let missingCalendar = false
        const writes = []
        plan.insert.forEach(function (event) { writes.push({ op: 'insert', event: event }) })
        plan.patch.forEach(function (event) { writes.push({ op: 'patch', event: event }) })
        plan.remove.forEach(function (row) { writes.push({ op: 'delete', row: row }) })

        for (let i = 0; i < writes.length; i++) {
          const write = writes[i]
          if (write.op === 'insert') {
            const eventId = await googleEventId(calendarId, write.event.source_key)
            const body = Object.assign({ id: eventId }, googleEvent(write.event, zone))
            let res = await google.insertEvent(token.access, calendarId, body)
            if (isNotFound(res.status)) { missingCalendar = true; break }
            if (isConflict(res.status)) {
              res = await google.patchEvent(token.access, calendarId, eventId, googleEvent(write.event, zone))
            }
            if (!res.ok) throw new Error(clipError(res.json && res.json.error && (res.json.error.message || res.json.error)))
            await rememberEvent(db, userId, write.event.source_key, (res.json && res.json.id) || eventId, write.event.hash)
          } else if (write.op === 'patch') {
            const res = await google.patchEvent(token.access, calendarId, write.event.google_event_id, googleEvent(write.event, zone))
            if (isNotFound(res.status)) {
              const probe = await google.getCalendar(token.access, calendarId)
              if (isNotFound(probe.status)) { missingCalendar = true; break }
              const eventId = await googleEventId(calendarId, write.event.source_key)
              let inserted = await google.insertEvent(token.access, calendarId, Object.assign({ id: eventId }, googleEvent(write.event, zone)))
              if (isConflict(inserted.status)) {
                inserted = await google.patchEvent(token.access, calendarId, eventId, googleEvent(write.event, zone))
              }
              if (!inserted.ok) throw new Error('Could not update a workout on Google Calendar.')
              await rememberEvent(db, userId, write.event.source_key, (inserted.json && inserted.json.id) || eventId, write.event.hash)
            } else if (!res.ok) {
              throw new Error(clipError(res.json && res.json.error && res.json.error.message))
            } else {
              await rememberEvent(db, userId, write.event.source_key, write.event.google_event_id, write.event.hash)
            }
          } else {
            const res = await google.deleteEvent(token.access, calendarId, write.row.google_event_id)
            if (isNotFound(res.status)) {
              const probe = await google.getCalendar(token.access, calendarId)
              if (isNotFound(probe.status)) { missingCalendar = true; break }
            } else if (!res.ok && res.status !== 410) {
              throw new Error(clipError(res.json && res.json.error && res.json.error.message))
            }
            await db.deleteMap(userId, write.row.source_key)
          }
        }

        if (!missingCalendar) return
        await recreate()
      }
      throw new Error('Coach Trainer calendar could not be recreated.')
    }

    await pushOnce()
    let finished = await db.markSynced(userId, seenDirty)
    kept = !!(finished && finished.kept)
    if (kept) {
      seenDirty = finished.dirty_at || null
      await pushOnce()
      finished = await db.markSynced(userId, seenDirty)
      kept = !!(finished && finished.kept)
    }
    return { ok: true, recreated: recreated, calendarId: calendarId, queued: kept }
  } catch (err) {
    if (err && typeof err === 'object') err.gcalDirtyAt = seenDirty
    throw err
  } finally {
    try { await db.releaseSync(userId, lockToken) } catch (_err) {}
  }
}

export async function disconnectUser(input) {
  const db = input.db
  const google = input.google
  const userId = input.userId
  const material = input.material
  const connection = await db.getConnection(userId)
  if (connection && connection.refresh_token) {
    let refreshToken = ''
    try { refreshToken = await decryptSecret(connection.refresh_token, material) } catch (_err) {}
    let access = ''
    if (refreshToken) {
      try {
        const refreshed = await google.refresh(refreshToken)
        if (refreshed.ok && refreshed.json && refreshed.json.access_token) access = refreshed.json.access_token
      } catch (_err) {}
    }
    if (access && connection.calendar_id) {
      try { await google.removeCalendar(access, connection.calendar_id) } catch (_err) {}
    }
    if (refreshToken) {
      try { await google.revoke(refreshToken) } catch (_err) {}
    }
  }
  await db.deleteUserRows(userId)
  return { ok: true }
}

export async function prepareEvents(events, zone) {
  return hashedEvents({ events: events }, zone)
}

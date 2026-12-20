// Closes the signed-in account. No Stripe key and no service-role key belong here.
// Do not deploy until William says so.

const ADMIN_EMAIL = 'kinisiathletics@gmail.com'

export class DeleteAccountError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'DeleteAccountError'
    this.status = status
  }
}

function text(value) {
  return String(value == null ? '' : value).trim()
}

export function isProtectedAdmin(email, flagged) {
  if (text(email).toLowerCase() === ADMIN_EMAIL) return true
  return flagged === true
}

function bodyOf(body) {
  if (!body || typeof body !== 'object') return {}
  return body
}

// Cancel immediately, with no credit and no new invoice.
// A subscription that is already canceled or already gone is left alone.
export async function cancelSubscriptionNow(stripe, subId) {
  if (!subId) return
  if (!stripe || !stripe.subscriptions || !stripe.subscriptions.cancel || !stripe.subscriptions.retrieve) {
    throw new DeleteAccountError('Could not delete the account.', 502)
  }
  let status = ''
  try {
    const loaded = await stripe.subscriptions.retrieve(subId)
    status = loaded && loaded.status ? loaded.status : ''
  } catch (err) {
    if (err && (err.code === 'resource_missing' || err.statusCode === 404)) return
    throw new DeleteAccountError('Could not delete the account.', 502)
  }
  if (status === 'canceled' || status === 'incomplete_expired') return
  try {
    await stripe.subscriptions.cancel(subId, { prorate: false, invoice_now: false }, {
      idempotencyKey: 'delete-account-' + subId
    })
  } catch (err) {
    if (err && (err.code === 'resource_missing' || err.statusCode === 404)) return
    let after = ''
    try {
      const again = await stripe.subscriptions.retrieve(subId)
      after = again && again.status ? again.status : ''
    } catch (readErr) {
      if (readErr && (readErr.code === 'resource_missing' || readErr.statusCode === 404)) return
      throw new DeleteAccountError('Could not delete the account.', 502)
    }
    if (after === 'canceled' || after === 'incomplete_expired') return
    throw new DeleteAccountError('Could not delete the account.', 502)
  }
}

export async function deleteAccount(input) {
  const userId = text(input && input.userId)
  const email = text(input && input.email)
  const body = bodyOf(input && input.body)
  const db = input && input.db
  const stripe = input && input.stripe
  const verifyPassword = input && input.verifyPassword
  if (!userId || !email) throw new DeleteAccountError('Sign in first.', 401)
  if (!db || !db.isAdmin || !db.loadProfile || !db.markDeletionStarted || !db.prepareDeletion || !db.deleteHubEvents || !db.deleteAvatar || !db.deleteExerciseImages || !db.deleteAuthUser) {
    throw new DeleteAccountError('Could not delete the account.', 500)
  }

  const flagged = await db.isAdmin(email)
  if (isProtectedAdmin(email, flagged)) {
    throw new DeleteAccountError('The admin account cannot be deleted.', 403)
  }
  if (body.confirm !== 'DELETE') throw new DeleteAccountError('Type DELETE to confirm.', 400)
  if (!text(body.password)) throw new DeleteAccountError('Enter your password.', 401)
  if (typeof verifyPassword !== 'function') throw new DeleteAccountError('Could not delete the account.', 500)
  const passwordOk = await verifyPassword(email, String(body.password))
  if (!passwordOk) throw new DeleteAccountError('That password is incorrect.', 401)

  const profile = await db.loadProfile(userId)
  const subId = profile && profile.stripe_subscription_id ? String(profile.stripe_subscription_id) : ''

  // Set before the Stripe cancel. A scheduled cancel must not get the
  // plan-ended email while this account is being deleted. If marking fails,
  // stop before canceling. Any failure after this clears the marker.
  try {
    await db.markDeletionStarted(userId)
  } catch (err) {
    if (err instanceof DeleteAccountError) throw err
    throw new DeleteAccountError('Could not delete the account.', 500)
  }

  if (subId) {
    try {
      const client = typeof input.openStripe === 'function' ? input.openStripe() : stripe
      await cancelSubscriptionNow(client, subId)
    } catch (err) {
      await clearDeletionMarker(db, userId)
      if (err instanceof DeleteAccountError) throw err
      throw new DeleteAccountError('Could not delete the account.', 500)
    }
  }

  // Best-effort. A Google failure must not block the account from closing.
  if (typeof input.disconnectGoogle === 'function') {
    try { await input.disconnectGoogle(userId) } catch (_google) {}
  }

  try {
    await db.prepareDeletion(userId)
    await db.deleteHubEvents(userId)
    await db.deleteAvatar(userId)
    await db.deleteExerciseImages(userId)
    await db.deleteAuthUser(userId)
  } catch (err) {
    await clearDeletionMarker(db, userId)
    if (err instanceof DeleteAccountError) throw err
    throw new DeleteAccountError('Could not delete the account.', 500)
  }
  return { status: 200, body: { ok: true } }
}

function isMissingBucket(err) {
  if (!err) return false
  const status = err.statusCode != null ? err.statusCode : err.status
  const msg = String(err.message || err.error || '').trim()
  if (/^bucket not found\.?$/i.test(msg)) return true
  return (status === 404 || status === '404') && /bucket not found/i.test(msg)
}

// Remove every object under <user_id>/ in a Storage bucket.
// Lists from the start each time so a large folder is not skipped after deletes.
export async function removeStorageFolder(storage, bucket, folder) {
  const userFolder = text(folder)
  if (!storage || !userFolder) return
  const api = storage.from(bucket)
  const pageSize = 100
  for (let page = 0; page < 1000; page++) {
    const listed = await api.list(userFolder, { limit: pageSize, offset: 0 })
    if (listed && listed.error) {
      if (isMissingBucket(listed.error)) return
      throw listed.error
    }
    const rows = (listed && listed.data) || []
    const paths = rows
      .map(function (row) { return row && row.name ? userFolder + '/' + row.name : '' })
      .filter(Boolean)
    if (!paths.length) return
    const removed = await api.remove(paths)
    if (removed && removed.error) {
      const msg = removed.error && removed.error.message ? String(removed.error.message) : ''
      if (/not found|does not exist/i.test(msg)) {
        if (rows.length < pageSize) return
        continue
      }
      throw removed.error
    }
    if (rows.length < pageSize) return
  }
  throw new DeleteAccountError('Could not delete the account.', 500)
}

// The marker has to actually clear, or later plan emails stay off.
// A failed clear is tried again. The original delete error is still returned.
async function clearDeletionMarker(db, userId) {
  if (!db || !db.rollbackDeparture) return
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await db.rollbackDeparture(userId)
      return
    } catch (_err) {}
  }
}

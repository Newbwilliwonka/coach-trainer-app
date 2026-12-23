// Confirm a returned trial Checkout Session for the signed-in person.
// Reuses the webhook trial handlers so card fingerprints, claims, and grants
// stay on one path. Do not deploy until William says so.

import { BillingError } from './billing-guard.mjs'
import {
  handleRecordedSubscription,
  handleTrialStart,
  rejectCanceledIncoming
} from './billing-webhook.mjs'
import { TRIAL_ALREADY_USED_CODE, TRIAL_ALREADY_USED_MESSAGE } from './trial-utils.mjs'

const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]+$/
const CONFIRM_EVENT = 'confirm.checkout.session'

function idOf(value) {
  if (!value) return null
  if (typeof value === 'string') return value
  if (value.deleted) return null
  return value.id || null
}

function missingResource(err) {
  return !!(err && (err.code === 'resource_missing' || err.statusCode === 404))
}

function sessionIdOf(body) {
  if (!body || typeof body !== 'object') return ''
  return String(body.session_id || '').trim()
}

async function retrieveSession(stripe, sessionId) {
  if (!stripe || !stripe.checkout || !stripe.checkout.sessions || !stripe.checkout.sessions.retrieve) {
    throw new BillingError('Checkout could not be confirmed.', 502)
  }
  try {
    return await stripe.checkout.sessions.retrieve(sessionId)
  } catch (err) {
    if (missingResource(err)) throw new BillingError('That checkout session was not found.', 404)
    throw new BillingError('Checkout could not be confirmed.', 502)
  }
}

async function retrieveSubscription(stripe, subscriptionId) {
  if (!subscriptionId) return null
  if (!stripe || !stripe.subscriptions || !stripe.subscriptions.retrieve) {
    throw new BillingError('Checkout could not be confirmed.', 502)
  }
  try {
    return await stripe.subscriptions.retrieve(subscriptionId)
  } catch (err) {
    if (missingResource(err)) return null
    throw new BillingError('Checkout could not be confirmed.', 502)
  }
}

function assertOwner(session, userId, profile) {
  const customerId = idOf(session && session.customer)
  const meta = (session && session.metadata) || {}
  if (!session || session.client_reference_id !== userId || meta.user_id !== userId) {
    throw new BillingError('That checkout session does not belong to this account.', 403)
  }
  if (!profile || !profile.stripe_customer_id || customerId !== profile.stripe_customer_id) {
    throw new BillingError('That checkout session does not belong to this account.', 403)
  }
  if (meta.trial_flow !== '1') {
    throw new BillingError('That checkout session is not a free trial.', 400)
  }
  if (session.mode !== 'subscription') {
    throw new BillingError('That checkout session is not a free trial.', 400)
  }
}

function answerFrom(profile, subscription) {
  if (profile && profile.trial_rejected_at) {
    return {
      status: 200,
      body: {
        status: 'rejected',
        code: TRIAL_ALREADY_USED_CODE,
        error: TRIAL_ALREADY_USED_MESSAGE
      }
    }
  }
  if (profile && profile.billing_status === 'trialing') {
    return {
      status: 200,
      body: {
        status: 'activated',
        membership: profile.membership,
        trial_ends_at: profile.trial_ends_at || null
      }
    }
  }
  const membership = profile && profile.membership
  if (profile && profile.billing_status === 'active' && (membership === 'trainer' || membership === 'master_trainer')) {
    return {
      status: 200,
      body: { status: 'active', membership: membership }
    }
  }
  const subStatus = subscription && subscription.status
  if (subStatus === 'canceled' || subStatus === 'incomplete_expired' || (profile && profile.billing_status === 'canceled')) {
    return { status: 200, body: { status: 'ended' } }
  }
  return { status: 200, body: { status: 'pending' } }
}

export async function confirmCheckoutSession(input) {
  const userId = input && input.userId
  const sessionId = sessionIdOf(input && input.body)
  if (!SESSION_ID.test(sessionId)) {
    throw new BillingError('That checkout session is not valid.', 400)
  }
  if (!userId) throw new BillingError('Sign in first.', 401)

  const db = input.db
  const stripe = input.stripe
  const log = input.log
  const profile = await db.loadProfile(userId)
  if (!profile) throw new BillingError('That account was not found.', 404)

  const session = await retrieveSession(stripe, sessionId)
  if (!session) throw new BillingError('That checkout session was not found.', 404)
  assertOwner(session, userId, profile)

  if (session.status === 'open') {
    return { status: 200, body: { status: 'pending' } }
  }
  if (session.status === 'expired') {
    throw new BillingError('That checkout session has expired.', 400)
  }

  const subId = idOf(session.subscription)
  const customerId = profile.stripe_customer_id || idOf(session.customer)
  let subscription = typeof session.subscription === 'object' && session.subscription && session.subscription.id
    ? session.subscription
    : await retrieveSubscription(stripe, subId)

  if (subId && await handleRecordedSubscription(stripe, db, log, profile.id, subId, customerId, CONFIRM_EVENT)) {
    const fresh = await db.loadProfile(userId)
    const live = await retrieveSubscription(stripe, subId)
    return answerFrom(fresh || profile, live || subscription)
  }
  if (subId && await rejectCanceledIncoming(stripe, db, log, profile, subId, customerId, CONFIRM_EVENT)) {
    const fresh = await db.loadProfile(userId)
    const live = await retrieveSubscription(stripe, subId)
    return answerFrom(fresh || profile, live || subscription)
  }
  if (subscription && subscription.status === 'trialing') {
    await handleTrialStart(stripe, db, log, profile, subscription, CONFIRM_EVENT, session)
  }

  const fresh = await db.loadProfile(userId)
  const live = subId ? await retrieveSubscription(stripe, subId) : subscription
  return answerFrom(fresh || profile, live || subscription)
}

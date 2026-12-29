import { BillingError, assertStripeKeyAllowed, safeLog } from './billing-guard.mjs'
import { priceRef, resolvePricePlan } from './billing-price.mjs'
import { planLabel, sendPlanEmail, sendTrialEndingEmail } from './plan-end-email.mjs'
import {
  cardFingerprintFromPaymentMethod,
  isTrialPlan,
  normalizeTrialEmail,
  subscriptionCardFingerprint
} from './trial-utils.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function idOf(value) {
  if (!value) return null
  if (typeof value === 'string') return value
  if (value.deleted) return null
  return value.id || null
}

function isoFromUnix(seconds) {
  const n = Number(seconds)
  if (!n || !isFinite(n)) return null
  return new Date(n * 1000).toISOString()
}

function periodEndOf(subscription) {
  const items = subscription && subscription.items && subscription.items.data
  const item = items && items[0]
  const unix = (item && item.current_period_end) || (subscription && subscription.current_period_end) || (subscription && subscription.ended_at)
  return isoFromUnix(unix)
}

// Flexible portal cancels set cancel_at. Classic portal cancels set
// cancel_at_period_end. Either one means the subscription is scheduled to end.
function pendingCancelIso(subscription) {
  if (!subscription || subscription.status === 'canceled' || subscription.status === 'incomplete_expired') return null
  if (subscription.cancel_at) return isoFromUnix(subscription.cancel_at)
  if (subscription.cancel_at_period_end === true) return periodEndOf(subscription)
  return null
}

function billingStatus(status) {
  if (status === 'active' || status === 'trialing' || status === 'past_due' || status === 'unpaid' || status === 'canceled' || status === 'incomplete') {
    return status
  }
  if (status === 'incomplete_expired') return 'canceled'
  return null
}

function trialEndIsoOf(subscription) {
  if (!subscription || subscription.status !== 'trialing') return null
  return isoFromUnix(subscription.trial_end) || periodEndOf(subscription)
}

function metaUser(meta) {
  if (!meta) return null
  const id = meta.supabase_user_id || meta.user_id || null
  return id && UUID.test(String(id)) ? String(id) : null
}

function flagOn(value) {
  return value === true || value === 'true'
}

// Checkout writes lock_eligible on the subscription. A Beta price without
// that flag is floating Beta and does not become a for-life lock.
function lockEligibleOf(invoice, subscription) {
  const parent = invoice && invoice.parent && invoice.parent.subscription_details
  const sources = [
    parent && parent.metadata,
    subscription && typeof subscription === 'object' ? subscription.metadata : null
  ]
  for (let i = 0; i < sources.length; i++) {
    if (sources[i] && flagOn(sources[i].lock_eligible)) return true
  }
  return false
}

// A $0 invoice (the private 100%-off test discount or $0 trial start) never
// takes a first-100 Beta seat. A missing total is not treated as $0.
function freeInvoice(invoice) {
  const total = invoice && invoice.total
  return typeof total === 'number' && total <= 0
}

function zeroPaidInvoice(invoice) {
  if (invoice && typeof invoice.amount_paid === 'number' && invoice.amount_paid <= 0) return true
  return freeInvoice(invoice)
}

function isTrialFlow(invoice, subscription) {
  const parent = invoice && invoice.parent && invoice.parent.subscription_details
  const sources = [
    parent && parent.metadata,
    subscription && typeof subscription === 'object' ? subscription.metadata : null
  ]
  for (let i = 0; i < sources.length; i++) {
    if (sources[i] && (sources[i].trial_flow === '1' || flagOn(sources[i].trial_flow))) return true
  }
  return false
}

function testDiscountOf(invoice, subscription) {
  const parent = invoice && invoice.parent && invoice.parent.subscription_details
  const sources = [
    parent && parent.metadata,
    subscription && typeof subscription === 'object' ? subscription.metadata : null
  ]
  for (let i = 0; i < sources.length; i++) {
    if (sources[i] && flagOn(sources[i].test_discount)) return true
  }
  return false
}

async function extractTrialCardFingerprint(stripe, subscription, checkoutSession, fallbackCustomerId) {
  const fromSub = await subscriptionCardFingerprint(stripe, subscription, null)
  if (fromSub) return fromSub
  if (checkoutSession && checkoutSession.setup_intent) {
    let si = checkoutSession.setup_intent
    if (typeof si === 'string' && stripe && stripe.setupIntents && stripe.setupIntents.retrieve) {
      try {
        si = await stripe.setupIntents.retrieve(si)
      } catch (_err) {
        si = null
      }
    }
    if (si && typeof si === 'object' && si.payment_method) {
      const fromSi = await cardFingerprintFromPaymentMethod(stripe, si.payment_method)
      if (fromSi) return fromSi
    }
  }
  const customerId = fallbackCustomerId || idOf(subscription && subscription.customer)
  if (customerId) {
    return subscriptionCardFingerprint(stripe, null, customerId)
  }
  return null
}

async function cancelRepeatTrial(stripe, subId) {
  if (!subId || !stripe || !stripe.subscriptions || !stripe.subscriptions.cancel) return
  try {
    await stripe.subscriptions.cancel(subId, {}, { idempotencyKey: 'trial-repeat-cancel/' + subId })
  } catch (err) {
    const text = String(err && err.message || '')
    if (/already canceled|no such subscription/i.test(text) || (err && err.code === 'resource_missing')) return
    throw err
  }
}

export async function handleTrialStart(stripe, db, log, row, subscription, eventType, checkoutSession) {
  if (!row || !subscription || subscription.status !== 'trialing') return { handled: false }
  const parsed = await parsedPrice(stripe, subscriptionPrice(subscription))
  const metaPlan = subscription.metadata && String(subscription.metadata.plan || '').trim().toLowerCase()
  const plan = (parsed && parsed.plan) || (isTrialPlan(metaPlan) ? metaPlan : null)
  if (!plan || !isTrialPlan(plan)) return { handled: false }

  const customerId = idOf(subscription.customer) || row.stripe_customer_id
  const fingerprint = await extractTrialCardFingerprint(stripe, subscription, checkoutSession, customerId)
  const emailNormalized = normalizeTrialEmail(row.email)
  const claim = await db.rpc('trial_claim_record', {
    p_profile: row.id,
    p_email_normalized: emailNormalized,
    p_card_fingerprint: fingerprint,
    p_customer_id: customerId,
    p_subscription_id: subscription.id,
    p_plan: plan
  })

  if (claim && claim.claimed === false) {
    await cancelRepeatTrial(stripe, subscription.id)
    await db.rpc('trial_mark_rejected', { p_profile: row.id })
    safeLog(log, {
      event_type: eventType,
      customer_id: customerId,
      subscription_id: subscription.id,
      result: 'trial_rejected',
      note: String(claim.reason || 'repeat')
    })
    return { handled: true, rejected: true }
  }

  const trialEndsAt = trialEndIsoOf(subscription)
  const written = await billingWrite(db, {
    p_profile: row.id,
    p_action: 'grant',
    p_plan: plan,
    p_billing_status: 'trialing',
    p_customer_id: customerId,
    p_subscription_id: subscription.id,
    p_period_end: periodEndOf(subscription),
    p_beta: false,
    p_trial_ends_at: trialEndsAt
  })
  if (written && written.duplicate === true) {
    await settleDuplicate(stripe, db, log, row.id, written, plan, row.stripe_customer_id || customerId, periodEndOf(subscription), eventType)
  }
  return { handled: true, rejected: false, written: written }
}

function subscriptionPrice(subscription) {
  const items = subscription && subscription.items && subscription.items.data
  const item = items && items[0]
  return priceRef(item && item.price)
}

function linePrice(line) {
  if (!line) return null
  const nested = line.pricing && line.pricing.price_details && line.pricing.price_details.price
  return priceRef(nested || line.price)
}

function isProration(line) {
  if (!line) return false
  if (line.proration === true) return true
  const parent = line.parent || null
  const details = parent && (parent.subscription_item_details || parent.invoice_item_details)
  if (details && details.proration === true) return true
  if (typeof line.amount === 'number' && line.amount < 0) return true
  return false
}

function isCurrentSubscriptionLine(line) {
  if (!line || isProration(line)) return false
  const parent = line.parent || null
  const parentType = parent && parent.type
  if (line.type === 'subscription' || parentType === 'subscription_item_details') return true
  if (parent && parent.subscription_item_details && parent.subscription_item_details.proration !== true) return true
  return false
}

function invoiceChoice(invoice, subscription) {
  const lines = (invoice && invoice.lines && invoice.lines.data) || []
  const current = subscriptionPrice(subscription)
  const usable = []
  for (let i = 0; i < lines.length; i++) {
    if (isCurrentSubscriptionLine(lines[i])) usable.push(lines[i])
  }
  if (current && current.id) {
    for (let i = 0; i < usable.length; i++) {
      const ref = linePrice(usable[i])
      if (ref && ref.id === current.id) return { ref: ref, line: usable[i] }
    }
  }
  if (usable.length) {
    const ref = linePrice(usable[usable.length - 1])
    return { ref: ref, line: usable[usable.length - 1] }
  }
  if (current) return { ref: current, line: null }
  return { ref: null, line: null }
}

function linePeriodEnd(line) {
  const end = line && line.period && line.period.end
  return isoFromUnix(end)
}

function subscriptionPeriodEnd(subscription) {
  if (!subscription) return null
  if (subscription.current_period_end) return isoFromUnix(subscription.current_period_end)
  return periodEndOf(subscription)
}

function invoiceSubscription(invoice) {
  const parent = invoice && invoice.parent && invoice.parent.subscription_details
  if (parent && parent.subscription) return parent.subscription
  return invoice && invoice.subscription ? invoice.subscription : null
}

function parsedPrice(stripe, ref) {
  return resolvePricePlan(stripe, ref)
}

function paymentRefund(row) {
  const payment = row && (row.payment || row)
  if (!payment) return null
  const intent = idOf(payment.payment_intent)
  if (intent) return { payment_intent: intent }
  const charge = idOf(payment.charge)
  if (charge) return { charge: charge }
  return null
}

async function invoicePaymentRows(stripe, invoice) {
  if (stripe.invoicePayments && stripe.invoicePayments.list && invoice && invoice.id) {
    const listed = await stripe.invoicePayments.list({
      invoice: invoice.id,
      limit: 10,
      expand: ['data.payment.payment_intent']
    })
    return (listed && listed.data) || []
  }
  const embedded = invoice && invoice.payments && (invoice.payments.data || invoice.payments)
  if (Array.isArray(embedded)) return embedded
  return []
}

async function refundFirstInvoice(stripe, subscriptionId) {
  if (!stripe.invoices || !stripe.invoices.list || !stripe.refunds || !stripe.refunds.create) {
    throw new BillingError('Checkout could not be started.', 502)
  }
  const listed = await stripe.invoices.list({ subscription: subscriptionId, limit: 100 })
  const rows = (listed && listed.data) || []
  const paid = []
  for (let i = 0; i < rows.length; i++) {
    if (rows[i] && rows[i].status === 'paid' && rows[i].id) paid.push(rows[i])
  }
  if (!paid.length) throw new BillingError('Checkout could not be started.', 502)
  paid.sort(function (a, b) { return Number(a.created || 0) - Number(b.created || 0) })
  const first = paid[0]
  const payments = await invoicePaymentRows(stripe, first)
  let target = null
  for (let i = 0; i < payments.length; i++) {
    target = paymentRefund(payments[i])
    if (target) break
  }
  if (!target) throw new BillingError('Checkout could not be started.', 502)
  try {
    await stripe.refunds.create(
      Object.assign({}, target, { metadata: { duplicate_cleanup: 'true' } }),
      { idempotencyKey: 'refund-' + first.id }
    )
  } catch (err) {
    if (err && err.code === 'charge_already_refunded') return
    throw err
  }
}

function asRow(found) {
  if (found && typeof found === 'object' && found.id) return found
  if (typeof found === 'string') {
    return { id: found, complimentary: false, billing_status: null, stripe_subscription_id: null }
  }
  return null
}

async function billingRow(db, customerId, userId) {
  return asRow(await db.findProfile(customerId, userId))
}

function sameStoredSubscription(row, subscriptionId) {
  return !!(row && subscriptionId && row.stripe_subscription_id && row.stripe_subscription_id === subscriptionId)
}

// Cancel immediately, without a credit and without a new invoice.
// Stripe then sets auto_advance false on open invoices, so Smart Retries stop.
// Re-reads the live subscription first. A recovered active or trialing
// subscription is left alone. Returns true only when the stored plan should end.
async function cancelSubscriptionNow(stripe, subId, idempotencyKey) {
  if (!subId) return false
  if (!stripe || !stripe.subscriptions || !stripe.subscriptions.cancel || !stripe.subscriptions.retrieve) {
    throw new BillingError('Could not update billing.', 502)
  }
  let status = ''
  try {
    status = await subscriptionStatus(stripe, subId)
  } catch (err) {
    if (err && (err.code === 'resource_missing' || err.statusCode === 404)) return true
    throw err
  }
  if (status === 'active' || status === 'trialing') return false
  if (status === 'canceled' || status === 'incomplete_expired') return true
  if (status !== 'past_due' && status !== 'unpaid' && status !== 'incomplete') return false
  const params = { prorate: false, invoice_now: false }
  const opts = idempotencyKey ? { idempotencyKey: idempotencyKey } : undefined
  try {
    await stripe.subscriptions.cancel(subId, params, opts)
  } catch (err) {
    let after = ''
    try {
      after = await subscriptionStatus(stripe, subId)
    } catch (readErr) {
      if (readErr && (readErr.code === 'resource_missing' || readErr.statusCode === 404)) return true
      throw err
    }
    if (after === 'active' || after === 'trialing') return false
    if (after !== 'canceled' && after !== 'incomplete_expired') throw err
  }
  return true
}

function complimentaryAccount(row, written) {
  return !!((row && row.complimentary === true) || (written && written.complimentary === true))
}

function deletingAccount(row) {
  return !!(row && row.deletion_started_at)
}

function betaOn(row, written) {
  return !!((row && row.beta_locked === true) || (written && written.beta_locked === true))
}

// profiles.cancel_at is read before it is cleared. A deleted subscription has
// status canceled, so pendingCancelIso would hide cancel_at. A failed renewal
// that still has this schedule sends the plan-ended email only.
function hadScheduledCancel(row, subscription) {
  if (row && row.cancel_at) return true
  if (!subscription) return false
  if (subscription.cancel_at_period_end === true) return true
  if (subscription.cancel_at) return true
  return false
}

// The name has to be known before the plan is cleared. A later invoice, after
// a deleted event already ended the plan, reads it from that invoice.
async function endedPlanName(stripe, row, invoice) {
  const named = planLabel(row && row.membership)
  if (named) return named
  if (!invoice) return ''
  try {
    const sub = invoiceSubscription(invoice)
    const subObject = sub && typeof sub === 'object' ? sub : null
    let choice = invoiceChoice(invoice, subObject)
    if (!choice.ref) {
      const subId = typeof sub === 'string' ? sub : idOf(sub)
      if (subId && stripe && stripe.subscriptions && stripe.subscriptions.retrieve) {
        const loaded = await stripe.subscriptions.retrieve(subId)
        choice = invoiceChoice(invoice, loaded)
        if (!choice.ref) choice = { ref: subscriptionPrice(loaded), line: null }
      }
    }
    const parsed = await parsedPrice(stripe, choice.ref)
    return planLabel(parsed && parsed.plan)
  } catch (_err) {
    return ''
  }
}

function sameInstant(left, right) {
  const a = Date.parse(left)
  const b = Date.parse(right)
  return isFinite(a) && isFinite(b) && a === b
}

// profiles.plan_end_email_kind is the choice for the plan_ended_at on that
// row. A different plan end does not match. This is only a hint from the
// profile loaded at the start of the event. The claim below is the check.
function planEndedMarked(row, endedAt) {
  if (!row || row.plan_end_email_kind !== 'plan_ended') return false
  return sameInstant(row.plan_ended_at, endedAt)
}

function claimResult(found) {
  if (found && typeof found === 'object' && (found.kind === 'plan_ended' || found.kind === 'payment_failed')) {
    return found
  }
  if (typeof found === 'string') {
    try {
      return claimResult(JSON.parse(found))
    } catch (_err) {
      return null
    }
  }
  return null
}

// Locks the profile row and claims the email for this plan end. A write
// failure or a missing row throws, so the webhook returns 500 and Stripe
// retries. The Resend send after this stays non-fatal.
async function claimPlanEndEmail(db, profileId, planEndedAt, kind) {
  if (!db || !profileId || !planEndedAt) {
    throw new BillingError('Could not update billing.', 500)
  }
  const claimed = claimResult(await db.rpc('claim_plan_end_email', {
    p_profile: profileId,
    p_plan_ended_at: planEndedAt,
    p_kind: kind
  }))
  if (!claimed) throw new BillingError('Could not update billing.', 500)
  return claimed
}

async function paymentFailedDecision(db, row, written, planName, allowAlreadyEnded) {
  if (!row || !written) return null
  const newly = written.newly_ended === true
  const already = allowAlreadyEnded === true && written.membership === 'none' && !!written.plan_ended_at
  if (!newly && !already) return null
  if (complimentaryAccount(row, written)) {
    return { skip: true, kind: 'payment-failed', note: 'Complimentary account.' }
  }
  if (deletingAccount(row)) {
    return { skip: true, kind: 'payment-failed', note: 'Account deletion started.' }
  }
  const planEndedAt = written.plan_ended_at || row.plan_ended_at || ''
  const claimed = await claimPlanEndEmail(db, row.id, planEndedAt, 'payment_failed')
  if (claimed.kind !== 'payment_failed') return null
  return {
    kind: 'payment-failed',
    row: row,
    planName: planName,
    planEndedAt: planEndedAt,
    beta: betaOn(row, written)
  }
}

async function planEndedDecision(db, row, written, scheduled) {
  if (!row || !written || written.newly_ended !== true) return null
  if (!scheduled) return null
  if (complimentaryAccount(row, written)) {
    return { skip: true, kind: 'plan-ended', note: 'Complimentary account.' }
  }
  if (deletingAccount(row)) {
    return { skip: true, kind: 'plan-ended', note: 'Account deletion started.' }
  }
  const planEndedAt = written.plan_ended_at || row.plan_ended_at || ''
  const claimed = await claimPlanEndEmail(db, row.id, planEndedAt, 'plan_ended')
  if (claimed.kind !== 'plan_ended') return null
  return {
    kind: 'plan-ended',
    row: row,
    planName: planLabel(row.membership),
    planEndedAt: planEndedAt,
    beta: betaOn(row, written)
  }
}

// A failed renewal with a cancel already scheduled is one plan-ended email.
// cancel_at is the schedule, read before this handler clears it. The choice
// is claimed on the locked profile row for that plan_ended_at, right before
// the send. A later event on another worker sees that claim and does not
// send the payment-failed email after cancel_at is cleared, including when
// the other Stripe event arrives first, and including a stale profile read.
async function renewalEndDecision(db, row, written, planName, allowAlreadyEnded, subscription) {
  const endedAt = (written && written.plan_ended_at) || (row && row.plan_ended_at) || ''
  const scheduled = hadScheduledCancel(row, subscription) || planEndedMarked(row, endedAt)
  if (scheduled) {
    if (written && written.newly_ended === true) return planEndedDecision(db, row, written, true)
    return null
  }
  return paymentFailedDecision(db, row, written, planName, allowAlreadyEnded)
}

// Runs only after the membership write. A failure here must not throw.
async function notifyPlanEmail(mail, decision) {
  if (!decision) return
  const result = decision.kind === 'plan-ended' ? 'plan_ended_email' : 'payment_failed_email'
  if (decision.skip) {
    safeLog(mail && mail.log, { result: result + '_skipped', note: decision.note || '' })
    return
  }
  try {
    const outcome = await sendPlanEmail({
      kind: decision.kind,
      profile: decision.row,
      planName: decision.planName,
      planEndedAt: decision.planEndedAt,
      beta: decision.beta === true,
      apiKey: mail && mail.apiKey,
      fetch: mail && mail.fetch,
      sent: mail && mail.sent
    })
    safeLog(mail && mail.log, { result: outcome.result, note: outcome.note })
  } catch (_err) {
    safeLog(mail && mail.log, { result: result + '_failed', note: 'Send failed.' })
  }
}

async function rememberCancel(db, profileId, subscription) {
  if (!profileId || !subscription || !subscription.id) return
  await db.rpc('set_subscription_cancel', {
    p_profile: profileId,
    p_subscription_id: subscription.id,
    p_cancel_at: pendingCancelIso(subscription)
  })
}

async function endStoredPlan(db, log, row, subId, customerId, periodEnd) {
  return db.rpc('apply_stripe_membership', {
    p_profile: row.id,
    p_action: 'end',
    p_customer_id: customerId,
    p_subscription_id: subId,
    p_billing_status: 'canceled',
    p_period_end: periodEnd || null
  })
}

async function clearStoredCancel(db, row, subId) {
  if (!row || !subId) return
  await db.rpc('set_subscription_cancel', {
    p_profile: row.id,
    p_subscription_id: subId,
    p_cancel_at: null
  })
}

// Clear the cancel date before the email. The send is an outside call, and a
// new subscription stored during that wait would make this clear a no-op,
// leaving the old date on the new plan. If the clear throws, the email still
// goes out, then the error is returned so Stripe retries the clear.
async function clearThenNotify(db, mail, row, subId, decision) {
  let clearError = null
  try {
    await clearStoredCancel(db, row, subId)
  } catch (err) {
    clearError = err
  }
  await notifyPlanEmail(mail, decision)
  if (clearError) throw clearError
}

const DUPLICATE_NOTE = 'Refund the duplicate subscription. This account already has an active one.'

async function subscriptionStatus(stripe, subscriptionId) {
  const loaded = await stripe.subscriptions.retrieve(subscriptionId)
  return loaded && loaded.status ? loaded.status : ''
}

function alreadyApplied(err) {
  return String((err && err.message) || '').toLowerCase().indexOf('already applied') !== -1
}

async function cancelAndRefund(stripe, db, log, subId, customerId, eventType, profileId) {
  if (!subId) throw new BillingError('Checkout could not be started.', 502)
  if (!stripe || !stripe.subscriptions || !stripe.subscriptions.retrieve || !stripe.subscriptions.cancel) {
    throw new BillingError('Checkout could not be started.', 502)
  }
  let profile = profileId || null
  if (!profile && db && customerId) {
    const row = await billingRow(db, customerId, null)
    profile = row && row.id ? row.id : null
  }
  // Record the duplicate before canceling it. A crash or retry can then finish
  // the refund without granting that subscription or settling a later rejoin.
  if (db && profile) {
    await recordRefundedSubscription(db, profile, subId, true, false)
  }
  let status = await subscriptionStatus(stripe, subId)
  if (status !== 'canceled') {
    try {
      await stripe.subscriptions.cancel(subId)
    } catch (err) {
      let after = ''
      try {
        after = await subscriptionStatus(stripe, subId)
      } catch (_readErr) {
        throw err
      }
      if (after !== 'canceled') throw err
    }
  }
  await refundFirstInvoice(stripe, subId)
  if (db && profile) {
    await recordRefundedSubscription(db, profile, subId, true, true)
  }
  safeLog(log, {
    event_type: eventType,
    customer_id: customerId,
    subscription_id: subId,
    result: 'canceled_duplicate_refund',
    note: DUPLICATE_NOTE
  })
}

async function settleDuplicate(stripe, db, log, profileId, signal, plan, customerId, periodEnd, eventType) {
  const keptId = signal && signal.kept_subscription_id
  const incomingId = signal && signal.incoming_subscription_id
  if (!keptId || !incomingId) throw new BillingError('Checkout could not be started.', 502)
  const kept = await stripe.subscriptions.retrieve(keptId)
  const incoming = await stripe.subscriptions.retrieve(incomingId)
  const keptCreated = Number(kept && kept.created) || 0
  const incomingCreated = Number(incoming && incoming.created) || 0
  const incomingIsNewer = incomingCreated >= keptCreated
  const newerId = incomingIsNewer ? incomingId : keptId
  const olderId = incomingIsNewer ? keptId : incomingId
  if (!incomingIsNewer) {
    const switched = await db.rpc('keep_paid_subscription', {
      p_profile: profileId,
      p_subscription_id: olderId,
      p_replace_id: newerId,
      p_plan: plan || null,
      p_customer_id: customerId,
      p_period_end: periodEnd || null
    })
    if (!switched || switched.applied !== true) {
      throw new BillingError('Checkout could not be started.', 502)
    }
  }
  await cancelAndRefund(stripe, db, log, newerId, customerId, eventType, profileId)
  return olderId
}

async function billingWrite(db, args) {
  return db.rpc('billing_write', args)
}

function fullRefund(charge) {
  if (!charge) return false
  if (charge.refunded === true) return true
  const amount = Number(charge.amount)
  const refunded = Number(charge.amount_refunded)
  return amount > 0 && isFinite(amount) && isFinite(refunded) && refunded >= amount
}

function partialRefund(charge) {
  if (!charge || fullRefund(charge)) return false
  const amount = Number(charge.amount)
  const refunded = Number(charge.amount_refunded)
  return isFinite(amount) && isFinite(refunded) && refunded > 0 && refunded < amount
}

async function invoiceIdForCharge(stripe, charge) {
  const direct = idOf(charge && charge.invoice)
  if (direct) return direct
  if (!stripe || !stripe.invoicePayments || !stripe.invoicePayments.list) return null
  const intent = idOf(charge && charge.payment_intent)
  if (!intent) return null
  const listed = await stripe.invoicePayments.list({
    payment: { type: 'payment_intent', payment_intent: intent },
    limit: 10
  })
  const rows = (listed && listed.data) || []
  for (let j = 0; j < rows.length; j++) {
    const invoiceId = idOf(rows[j] && rows[j].invoice)
    if (invoiceId) return invoiceId
  }
  return null
}

async function subscriptionIdForCharge(stripe, charge) {
  const invoiceId = await invoiceIdForCharge(stripe, charge)
  if (!invoiceId) return null
  if (!stripe || !stripe.invoices || !stripe.invoices.retrieve) {
    throw new BillingError('Could not update billing.', 502)
  }
  const invoice = await stripe.invoices.retrieve(invoiceId)
  const sub = invoiceSubscription(invoice)
  return typeof sub === 'string' ? sub : idOf(sub)
}

// Cancel a refunded or disputed subscription even when it is still active.
// An already-canceled or missing subscription is left alone.
async function cancelRefundedSubscription(stripe, subId) {
  if (!subId) return
  if (!stripe || !stripe.subscriptions || !stripe.subscriptions.cancel || !stripe.subscriptions.retrieve) {
    throw new BillingError('Could not update billing.', 502)
  }
  let status = ''
  try {
    status = await subscriptionStatus(stripe, subId)
  } catch (err) {
    if (err && (err.code === 'resource_missing' || err.statusCode === 404)) return
    throw err
  }
  if (status === 'canceled' || status === 'incomplete_expired') return
  try {
    await stripe.subscriptions.cancel(subId, { prorate: false, invoice_now: false }, {
      idempotencyKey: 'cancel-refunded-' + subId
    })
  } catch (err) {
    if (err && (err.code === 'resource_missing' || err.statusCode === 404)) return
    let after = ''
    try {
      after = await subscriptionStatus(stripe, subId)
    } catch (readErr) {
      if (readErr && (readErr.code === 'resource_missing' || readErr.statusCode === 404)) return
      throw err
    }
    if (after !== 'canceled' && after !== 'incomplete_expired') throw err
  }
}

async function loadCharge(stripe, chargeOrId) {
  if (chargeOrId && typeof chargeOrId === 'object' && chargeOrId.id) return chargeOrId
  const chargeId = idOf(chargeOrId)
  if (!chargeId) return null
  if (!stripe || !stripe.charges || !stripe.charges.retrieve) {
    throw new BillingError('Could not update billing.', 502)
  }
  return stripe.charges.retrieve(chargeId)
}

async function subscriptionRefunded(db, subId) {
  if (!db || !subId) return false
  return (await db.rpc('subscription_is_refunded', { p_subscription_id: subId })) === true
}

async function subscriptionRefundState(db, subId) {
  if (!db || !subId) {
    return { recorded: false, duplicate_cleanup: false, refund_completed: false }
  }
  const state = await db.rpc('subscription_refund_state', { p_subscription_id: subId })
  if (state && typeof state === 'object') {
    return {
      recorded: state.recorded === true,
      duplicate_cleanup: state.duplicate_cleanup === true,
      refund_completed: state.refund_completed === true
    }
  }
  const recorded = await subscriptionRefunded(db, subId)
  return { recorded: recorded, duplicate_cleanup: false, refund_completed: recorded }
}

async function recordRefundedSubscription(db, profileId, subId, duplicateCleanup, refundCompleted) {
  if (!db || !profileId || !subId) return
  await db.rpc('record_refunded_subscription', {
    p_profile: profileId,
    p_subscription_id: subId,
    p_duplicate_cleanup: duplicateCleanup === true,
    p_refund_completed: refundCompleted !== false
  })
}

// A recorded duplicate must never be granted or settled. If its refund is
// still unfinished, finish cancelAndRefund and stop.
export async function handleRecordedSubscription(stripe, db, log, profileId, subId, customerId, eventType) {
  const state = await subscriptionRefundState(db, subId)
  if (!state.recorded) return false
  if (state.duplicate_cleanup && !state.refund_completed) {
    await cancelAndRefund(stripe, db, log, subId, customerId, eventType, profileId)
  }
  return true
}

// A subscription Stripe already canceled or expired must not be granted or
// settled. A duplicate this webhook canceled is already recorded, so
// handleRecordedSubscription finishes that refund on retry.
export async function rejectCanceledIncoming(stripe, db, log, row, subId, customerId, eventType) {
  if (!subId || !stripe || !stripe.subscriptions || !stripe.subscriptions.retrieve) return false
  const status = await subscriptionStatus(stripe, subId)
  if (status !== 'canceled' && status !== 'incomplete_expired') return false
  return true
}

function refundMarkedDuplicate(list) {
  const rows = list && (list.data || list)
  if (!Array.isArray(rows)) return false
  for (let i = 0; i < rows.length; i++) {
    const meta = rows[i] && rows[i].metadata
    if (meta && (meta.duplicate_cleanup === true || meta.duplicate_cleanup === 'true')) return true
  }
  return false
}

// Duplicate cleanup is identified by the recorded flag or the refund
// metadata written when cancelAndRefund runs. If neither is present yet,
// settleDuplicate always keeps the older subscription, so a refunded
// subscription created at or after the kept one is a newer duplicate.
// An earlier subscription from before a rejoin is older than the kept one.
// A Stripe read failure propagates so the webhook can retry.
async function duplicateCleanupRefund(stripe, db, charge, refundedId, keptId) {
  if (!refundedId) return false
  if (db) {
    const flagged = await db.rpc('subscription_is_duplicate_cleanup', { p_subscription_id: refundedId })
    if (flagged === true) return true
  }
  if (refundMarkedDuplicate(charge && charge.refunds)) return true
  if (stripe && stripe.refunds && stripe.refunds.list && charge && charge.id) {
    const listed = await stripe.refunds.list({ charge: charge.id, limit: 20 })
    if (refundMarkedDuplicate(listed)) return true
  }
  if (!keptId || keptId === refundedId) return false
  if (!stripe || !stripe.subscriptions || !stripe.subscriptions.retrieve) {
    throw new BillingError('Could not update billing.', 502)
  }
  const kept = await stripe.subscriptions.retrieve(keptId)
  const refunded = await stripe.subscriptions.retrieve(refundedId)
  const keptCreated = Number(kept && kept.created) || 0
  const refundedCreated = Number(refunded && refunded.created) || 0
  return refundedCreated >= keptCreated
}

// Full refund or dispute: record that subscription, end app access, clear
// the personal lifetime lock, then cancel in Stripe. Recording and ending
// happen before the cancel so a concurrent customer.subscription.deleted
// cannot restore access or send a plan-ended email. A duplicate-cleanup
// auto-refund belongs to the newer canceled sub, so the kept primary is
// left alone. An earlier subscription refunded after a rejoin clears the
// personal lock and does not cancel the newer stored subscription.
// Complimentary accounts are left alone. No billing email.
async function endPlanForRefundedCharge(stripe, db, log, charge, eventType) {
  if (!charge) return
  const customerId = idOf(charge.customer)
  const userId = metaUser(charge.metadata)
  const row = await billingRow(db, customerId, userId)
  if (!row) {
    safeLog(log, {
      event_type: eventType,
      customer_id: customerId,
      result: 'refund_ignored',
      note: 'No matching account.'
    })
    return
  }
  if (row.complimentary === true) {
    safeLog(log, {
      event_type: eventType,
      customer_id: customerId,
      subscription_id: row.stripe_subscription_id,
      result: 'refund_ignored',
      note: 'Complimentary account.'
    })
    return
  }

  const refundedSub = await subscriptionIdForCharge(stripe, charge)
  if (!refundedSub) {
    if (idOf(charge.payment_intent) || idOf(charge.invoice)) {
      throw new BillingError('Could not update billing.', 500)
    }
    safeLog(log, {
      event_type: eventType,
      customer_id: customerId,
      result: 'refund_ignored',
      note: 'Charge is not linked to a subscription.'
    })
    return
  }

  if (row.stripe_subscription_id && row.stripe_subscription_id !== refundedSub) {
    if (await duplicateCleanupRefund(stripe, db, charge, refundedSub, row.stripe_subscription_id)) {
      await recordRefundedSubscription(db, row.id, refundedSub, true)
      safeLog(log, {
        event_type: eventType,
        customer_id: customerId,
        subscription_id: refundedSub,
        result: 'refund_ignored',
        note: 'Refund belongs to a duplicate subscription.'
      })
      return
    }
    await recordRefundedSubscription(db, row.id, refundedSub, false)
    await db.rpc('clear_personal_beta_lock', { p_profile: row.id })
    safeLog(log, {
      event_type: eventType,
      customer_id: customerId,
      subscription_id: refundedSub,
      result: 'refund_cleared_lock',
      note: 'Earlier subscription refund cleared the personal lock.'
    })
    return
  }

  await recordRefundedSubscription(db, row.id, refundedSub, false)
  await clearStoredCancel(db, row, refundedSub)
  await endStoredPlan(db, log, row, refundedSub, customerId, null)
  await db.rpc('clear_personal_beta_lock', { p_profile: row.id })
  await cancelRefundedSubscription(stripe, refundedSub)
  safeLog(log, {
    event_type: eventType,
    customer_id: customerId,
    subscription_id: refundedSub,
    result: 'refund_ended_plan'
  })
}

const LIVE_SUBSCRIPTION = { active: true, trialing: true, past_due: true }

async function sweepNewerSubscriptions(stripe, db, log, keptId, customerId, eventType, profileId) {
  if (!keptId || !customerId || !stripe.subscriptions || !stripe.subscriptions.list) return
  const listed = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 })
  const data = (listed && listed.data) || []
  let keptCreated = null
  for (let i = 0; i < data.length; i++) {
    const row = data[i]
    if (!row || !row.id || row.id === keptId) continue
    if (!LIVE_SUBSCRIPTION[row.status]) continue
    if (keptCreated == null) {
      const kept = await stripe.subscriptions.retrieve(keptId)
      keptCreated = Number(kept && kept.created) || 0
    }
    const created = Number(row.created) || 0
    if (created >= keptCreated) {
      await cancelAndRefund(stripe, db, log, row.id, customerId, eventType, profileId)
    }
  }
}

async function dispatch(stripe, db, event, log, mail) {
  const type = event.type
  const object = event.data && event.data.object ? event.data.object : {}

  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') {
    if (object.payment_status === 'unpaid') return
    const userId = metaUser(object.metadata) || (UUID.test(String(object.client_reference_id || '')) ? String(object.client_reference_id) : null)
    const row = await billingRow(db, idOf(object.customer), userId)
    if (!row) {
      safeLog(log, {
        event_type: type,
        customer_id: idOf(object.customer),
        subscription_id: idOf(object.subscription),
        result: 'checkout_already_applied',
        note: 'Checkout completion did not change membership.'
      })
      return
    }
    const profile = row.id
    const paidSub = idOf(object.subscription)
    const checkoutCustomer = row.stripe_customer_id || idOf(object.customer)
    if (paidSub && await handleRecordedSubscription(stripe, db, log, profile, paidSub, checkoutCustomer, type)) return
    if (paidSub && await rejectCanceledIncoming(stripe, db, log, row, paidSub, checkoutCustomer, type)) return
    if (paidSub && object.metadata && object.metadata.trial_flow === '1' && stripe && stripe.subscriptions && stripe.subscriptions.retrieve) {
      const loadedSub = await stripe.subscriptions.retrieve(paidSub)
      if (loadedSub && loadedSub.status === 'trialing') {
        const trialRes = await handleTrialStart(stripe, db, log, row, loadedSub, type, object)
        if (trialRes.handled) return
      }
    }
    try {
      const written = await billingWrite(db, {
        p_profile: profile,
        p_action: 'attach',
        p_customer_id: idOf(object.customer),
        p_subscription_id: paidSub
      })
      if (written && written.duplicate === true) {
        await settleDuplicate(stripe, db, log, profile, written, null, checkoutCustomer, null, type)
      }
    } catch (err) {
      if (!alreadyApplied(err)) throw err
      safeLog(log, {
        event_type: type,
        customer_id: row.stripe_customer_id || idOf(object.customer),
        subscription_id: paidSub,
        result: 'checkout_already_applied',
        note: 'Checkout completion did not change membership.'
      })
    }
    return
  }

  if (type === 'checkout.session.async_payment_failed' || type === 'checkout.session.expired') {
    return
  }

  if (type === 'customer.subscription.created') {
    const userId = metaUser(object.metadata)
    const row = await billingRow(db, idOf(object.customer), userId)
    if (!row) throw new BillingError('That account was not found.', 500)
    const status = billingStatus(object.status)
    // An incomplete subscription has not been paid. Do not store its id,
    // or a later delete would remove a complimentary plan.
    if (status === 'incomplete' || status === 'canceled') return
    if (await handleRecordedSubscription(stripe, db, log, row.id, object.id, row.stripe_customer_id || idOf(object.customer), type)) return
    if (await rejectCanceledIncoming(stripe, db, log, row, object.id, row.stripe_customer_id || idOf(object.customer), type)) return
    if (object.status === 'trialing') {
      const trialRes = await handleTrialStart(stripe, db, log, row, object, type, null)
      if (trialRes.handled) return
    }
    const written = await billingWrite(db, {
      p_profile: row.id,
      p_action: 'attach',
      p_customer_id: idOf(object.customer),
      p_subscription_id: object.id,
      p_billing_status: status,
      p_period_end: periodEndOf(object)
    })
    if (written && written.duplicate === true) {
      await settleDuplicate(stripe, db, log, row.id, written, null, row.stripe_customer_id || idOf(object.customer), periodEndOf(object), type)
    }
    return
  }

  // The old price is unchanged when a pending update expires. Do not
  // read a price off that event, or a failed upgrade would stick.
  if (type === 'customer.subscription.pending_update_expired') {
    return
  }

  if (type === 'customer.subscription.updated') {
    const userId = metaUser(object.metadata)
    const row = await billingRow(db, idOf(object.customer), userId)
    if (!row) throw new BillingError('That account was not found.', 500)
    if (await handleRecordedSubscription(stripe, db, log, row.id, object.id, row.stripe_customer_id || idOf(object.customer), type)) {
      if (sameStoredSubscription(row, object.id) && (object.status === 'canceled' || object.status === 'incomplete_expired')) {
        await endStoredPlan(db, log, row, object.id, idOf(object.customer), null)
        await clearStoredCancel(db, row, object.id)
      }
      return
    }
    if ((object.status === 'canceled' || object.status === 'incomplete_expired')
        && !sameStoredSubscription(row, object.id)
        && await rejectCanceledIncoming(stripe, db, log, row, object.id, row.stripe_customer_id || idOf(object.customer), type)) {
      return
    }
    // past_due and unpaid are not an access state. Cancel so retries stop,
    // and end the stored plan. A different subscription does not end this one.
    if (object.status === 'past_due' || object.status === 'unpaid') {
      const ended = object.id
        ? await cancelSubscriptionNow(stripe, object.id, 'cancel-ended-' + object.id)
        : false
      if (ended && sameStoredSubscription(row, object.id)) {
        const written = await endStoredPlan(db, log, row, object.id, idOf(object.customer), null)
        await clearThenNotify(db, mail, row, object.id, await renewalEndDecision(db, row, written, await endedPlanName(stripe, row, null), false, object))
      }
      return
    }
    if (object.status === 'trialing') {
      const trialRes = await handleTrialStart(stripe, db, log, row, object, type, null)
      if (trialRes.handled) {
        if (!trialRes.rejected && !(trialRes.written && trialRes.written.duplicate === true)) {
          await rememberCancel(db, row.id, object)
        }
        return
      }
    }
    const scheduled = hadScheduledCancel(row, object)
    const deferClear = object.status === 'canceled' && sameStoredSubscription(row, object.id)
    const written = await syncAppliedSubscription(stripe, db, log, row, object, type, deferClear ? { skipRememberCancel: true } : null)
    if (deferClear) {
      let clearError = null
      if (!(written && written.duplicate === true)) {
        try {
          await rememberCancel(db, row.id, object)
        } catch (err) {
          clearError = err
        }
      }
      await notifyPlanEmail(mail, await planEndedDecision(db, row, written, scheduled))
      if (clearError) throw clearError
    }
    return
  }

  if (type === 'customer.subscription.deleted') {
    const userId = metaUser(object.metadata)
    const row = await billingRow(db, idOf(object.customer), userId)
    if (!row) throw new BillingError('That account was not found.', 500)
    if (!row.stripe_subscription_id || row.stripe_subscription_id !== object.id) return
    // Repeat-card rejected trials never start the 14-day purge timer or send a plan-ended email.
    if (row.trial_rejected_at != null && row.billing_status !== 'active') return
    const endedAt = object.ended_at ? isoFromUnix(object.ended_at) : null
    const refunded = await subscriptionRefunded(db, object.id)
    const scheduled = refunded ? false : hadScheduledCancel(row, object)
    const written = await endStoredPlan(db, log, row, object.id, idOf(object.customer), endedAt || periodEndOf(object))
    if (refunded) {
      await clearStoredCancel(db, row, object.id)
      return
    }
    await clearThenNotify(db, mail, row, object.id, await planEndedDecision(db, row, written, scheduled))
    return
  }

  if (type === 'customer.subscription.trial_will_end') {
    const userId = metaUser(object.metadata)
    const row = await billingRow(db, idOf(object.customer), userId)
    if (!row) return
    let live = object
    if (object.id && stripe && stripe.subscriptions && stripe.subscriptions.retrieve) {
      try {
        const fetched = await stripe.subscriptions.retrieve(object.id)
        if (fetched) live = fetched
      } catch (_err) {
        live = object
      }
    }
    if (live.status !== 'trialing'
        || live.cancel_at_period_end === true
        || live.cancel_at != null
        || row.complimentary === true
        || row.banned_at != null
        || deletingAccount(row)) {
      safeLog(log, {
        event_type: type,
        customer_id: idOf(live.customer) || row.stripe_customer_id,
        subscription_id: live.id,
        result: 'trial_ending_email_skipped'
      })
      return
    }
    const items = live.items && live.items.data
    const item = items && items[0]
    let priceObj = item && item.price
    if (typeof priceObj === 'string' && stripe && stripe.prices && stripe.prices.retrieve) {
      try {
        priceObj = await stripe.prices.retrieve(priceObj)
      } catch (_err) {
        priceObj = item && item.price
      }
    }
    const parsed = await parsedPrice(stripe, priceRef(priceObj))
    const planName = (parsed && parsed.plan) || (live.metadata && live.metadata.plan) || row.membership
    const unitAmount = priceObj && typeof priceObj === 'object' ? priceObj.unit_amount : null
    const currency = priceObj && typeof priceObj === 'object' ? priceObj.currency : 'usd'
    const trialEndIso = isoFromUnix(live.trial_end) || periodEndOf(live)
    const sent = await sendTrialEndingEmail({
      profile: row,
      planName: planName,
      unitAmount: unitAmount,
      currency: currency,
      trialEndIso: trialEndIso,
      apiKey: mail && mail.apiKey,
      fetch: mail && mail.fetch,
      sent: mail && mail.sent
    })
    safeLog(log, {
      event_type: type,
      customer_id: idOf(live.customer) || row.stripe_customer_id,
      subscription_id: live.id,
      result: sent.result,
      note: sent.note
    })
    return
  }

  if (type === 'invoice.paid') {
    const sub = invoiceSubscription(object)
    const subObject = sub && typeof sub === 'object' ? sub : null
    const userId = metaUser(object.parent && object.parent.subscription_details && object.parent.subscription_details.metadata)
      || metaUser(subObject && subObject.metadata)
    const row = await billingRow(db, idOf(object.customer), userId)
    if (!row) throw new BillingError('That account was not found.', 500)
    const profile = row.id
    let choice = invoiceChoice(object, subObject)
    let periodSource = subObject
    if (!choice.ref) {
      const subId = typeof sub === 'string' ? sub : idOf(sub)
      if (subId && stripe && stripe.subscriptions && stripe.subscriptions.retrieve) {
        const loaded = await stripe.subscriptions.retrieve(subId)
        periodSource = loaded
        choice = invoiceChoice(object, loaded)
        if (!choice.ref) choice = { ref: subscriptionPrice(loaded), line: null }
      }
    }
    const paidSubId = typeof sub === 'string' ? sub : idOf(sub)
    const paidCustomer = row.stripe_customer_id || idOf(object.customer)
    if (paidSubId && await handleRecordedSubscription(stripe, db, log, profile, paidSubId, paidCustomer, type)) return
    if (paidSubId && await rejectCanceledIncoming(stripe, db, log, row, paidSubId, paidCustomer, type)) return
    if (!periodSource && paidSubId && stripe && stripe.subscriptions && stripe.subscriptions.retrieve
        && (zeroPaidInvoice(object) || row.billing_status === 'trialing')) {
      try {
        periodSource = await stripe.subscriptions.retrieve(paidSubId)
      } catch (_err) {
        // Proceed with invoice data if retrieval fails.
      }
    }
    // A $0 trial-start invoice (or any invoice while the subscription is still
    // trialing) must never promote the profile to active or take a first-100 seat.
    if (periodSource && periodSource.status === 'trialing') {
      return
    }
    const parsed = await parsedPrice(stripe, choice.ref)
    if (!parsed || !parsed.plan) throw new BillingError('Checkout could not be started.', 500)
    const period = linePeriodEnd(choice.line)
      || subscriptionPeriodEnd(periodSource)
      || isoFromUnix(object.period_end)
    const customerId = idOf(object.customer)
    const isZero = zeroPaidInvoice(object)
    const trialPaymentEligible = (isTrialFlow(object, periodSource) || row.billing_status === 'trialing')
      && !testDiscountOf(object, periodSource)
    const written = await billingWrite(db, {
      p_profile: profile,
      p_action: 'grant',
      p_plan: parsed.plan,
      p_customer_id: customerId,
      p_subscription_id: paidSubId,
      p_period_end: period,
      p_beta: parsed.tier === 'beta' && (lockEligibleOf(object, periodSource) || trialPaymentEligible) && !isZero
    })
    if (written && written.refunded === true) return
    const payer = row.stripe_customer_id || customerId
    let keptId = paidSubId
    if (written && written.duplicate === true) {
      keptId = await settleDuplicate(stripe, db, log, profile, written, parsed.plan, payer, period, type)
    }
    await sweepNewerSubscriptions(stripe, db, log, keptId, payer, type, profile)
    return
  }

  if (type === 'invoice.payment_failed') {
    const sub = invoiceSubscription(object)
    const subObject = sub && typeof sub === 'object' ? sub : null
    const userId = metaUser(object.parent && object.parent.subscription_details && object.parent.subscription_details.metadata)
      || metaUser(subObject && subObject.metadata)
    const row = await billingRow(db, idOf(object.customer), userId)
    if (!row) throw new BillingError('That account was not found.', 500)
    const subId = idOf(sub)
    const reason = object.billing_reason || ''
    // A failed upgrade or downgrade uses pending_if_incomplete. Stripe keeps
    // the subscription active on the current price. Do not cancel that.
    if (reason === 'subscription_update') {
      let liveStatus = ''
      if (subId && stripe && stripe.subscriptions && stripe.subscriptions.retrieve) {
        try {
          liveStatus = await subscriptionStatus(stripe, subId)
        } catch (_err) {
          liveStatus = ''
        }
      }
      if (liveStatus === 'active' || liveStatus === 'trialing') return
      if ((liveStatus === 'past_due' || liveStatus === 'unpaid' || liveStatus === 'incomplete') && subId) {
        const ended = await cancelSubscriptionNow(stripe, subId, 'cancel-failed-update-' + (object.id || subId))
        if (ended && sameStoredSubscription(row, subId)) {
          await endStoredPlan(db, log, row, subId, idOf(object.customer), null)
          await clearStoredCancel(db, row, subId)
        }
      }
      return
    }
    // A renewal (subscription_cycle) ends now. Cancel stops Smart Retries.
    // A live re-read that is active or trialing means the payment recovered.
    // The email is tied to this invoice. A deleted event may have ended the
    // plan first, so this still sends when the plan is already ended.
    // A cancel that was already scheduled sends the plan-ended email only,
    // whether this invoice or the subscription event arrives first.
    if (reason === 'subscription_cycle' && subId) {
      const ended = await cancelSubscriptionNow(stripe, subId, 'cancel-failed-renewal-' + (object.id || subId))
      if (ended && sameStoredSubscription(row, subId)) {
        const written = await endStoredPlan(db, log, row, subId, idOf(object.customer), null)
        await clearThenNotify(db, mail, row, subId, await renewalEndDecision(db, row, written, await endedPlanName(stripe, row, object), true, subObject))
      }
    }
    return
  }

  if (type === 'charge.refunded') {
    if (partialRefund(object) || !fullRefund(object)) {
      safeLog(log, {
        event_type: type,
        customer_id: idOf(object.customer),
        result: 'partial_refund',
        note: 'Partial refund left the subscription unchanged.'
      })
      return
    }
    await endPlanForRefundedCharge(stripe, db, log, object, type)
    return
  }

  if (type === 'charge.dispute.created' || type === 'charge.dispute.funds_withdrawn') {
    const charge = await loadCharge(stripe, object.charge)
    await endPlanForRefundedCharge(stripe, db, log, charge, type)
  }
}

// The plan comes from the product. p_beta is omitted so beta_locked stays.
// A later webhook sync of the same subscription writes the same fields.
export async function syncAppliedSubscription(stripe, db, log, row, subscription, eventType, options) {
  if (!row || !subscription) return null
  const status = billingStatus(subscription.status)
  const parsed = !subscription.pending_update && (status === 'active' || status === 'trialing')
    ? await parsedPrice(stripe, subscriptionPrice(subscription))
    : null
  const plan = parsed ? parsed.plan : null
  const periodEnd = periodEndOf(subscription)
  const args = {
    p_profile: row.id,
    p_action: 'sync',
    p_plan: plan,
    p_billing_status: status,
    p_customer_id: idOf(subscription.customer),
    p_subscription_id: subscription.id,
    p_period_end: periodEnd
  }
  if (status === 'trialing') {
    args.p_trial_ends_at = trialEndIsoOf(subscription)
  }
  const written = await billingWrite(db, args)
  if (written && written.refunded === true) return written
  if (!(written && written.duplicate === true) && !(options && options.skipRememberCancel === true)) {
    await rememberCancel(db, row.id, subscription)
  }
  if (written && written.duplicate === true) {
    if (await rejectCanceledIncoming(
      stripe,
      db,
      log,
      row,
      subscription.id,
      row.stripe_customer_id || idOf(subscription.customer),
      eventType || 'customer.subscription.updated'
    )) {
      return written
    }
    await settleDuplicate(
      stripe,
      db,
      log,
      row.id,
      written,
      plan,
      row.stripe_customer_id || idOf(subscription.customer),
      periodEnd,
      eventType || 'customer.subscription.updated'
    )
  }
  return written
}

export async function handleWebhook(input) {
  assertStripeKeyAllowed(input.secretKey, input.testMode)
  if (!input.webhookSecret) throw new BillingError('Webhook is not configured.', 500)
  const rawBody = input.rawBody
  const signature = input.signature
  if (!rawBody || !signature) throw new BillingError('Invalid signature.', 400)

  let event
  try {
    event = await input.constructEvent(rawBody, signature, input.webhookSecret)
  } catch (_err) {
    throw new BillingError('Invalid signature.', 400)
  }
  if (!event || !event.id || !event.type) throw new BillingError('Invalid signature.', 400)

  let claim
  try {
    claim = await input.db.rpc('stripe_event_claim', {
      p_event_id: event.id,
      p_event_type: event.type
    })
  } catch (_err) {
    throw new BillingError('Could not update billing.', 500)
  }
  if (claim === 'done') {
    safeLog(input.log, { event_id: event.id, event_type: event.type, result: 'duplicate' })
    return { status: 200, body: { received: true } }
  }
  if (claim === 'busy') {
    safeLog(input.log, { event_id: event.id, event_type: event.type, result: 'busy' })
    return { status: 409, body: { received: false } }
  }
  if (claim !== 'claimed') {
    throw new BillingError('Could not update billing.', 500)
  }

  const mail = {
    apiKey: input.resendKey ? String(input.resendKey) : '',
    fetch: typeof input.fetch === 'function' ? input.fetch : globalThis.fetch,
    sent: input.sentEmails instanceof Set ? input.sentEmails : null,
    log: input.log
  }
  try {
    await dispatch(input.stripe, input.db, event, input.log, mail)
  } catch (err) {
    try {
      await input.db.rpc('stripe_event_release', { p_event_id: event.id })
    } catch (_releaseErr) {
      safeLog(input.log, { event_id: event.id, event_type: event.type, result: 'release_failed' })
    }
    throw err
  }
  try {
    await input.db.rpc('stripe_event_finish', { p_event_id: event.id })
  } catch (_err) {
    throw new BillingError('Could not update billing.', 500)
  }
  safeLog(input.log, {
    event_id: event.id,
    event_type: event.type,
    customer_id: idOf(event.data && event.data.object && event.data.object.customer),
    subscription_id: idOf(event.data && event.data.object && (event.data.object.subscription || event.data.object.id)),
    result: 'ok'
  })
  return { status: 200, body: { received: true } }
}

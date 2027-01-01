// Helpers for 2-week (14-day) Trainer and Master Trainer free trials.

import { betaLockValid } from './billing-plans.mjs'

export const TRIAL_DAYS = 14
export const TRIAL_PLANS = ['trainer', 'master_trainer']
export const TRIAL_ALREADY_USED_CODE = 'trial_already_used'
export const TRIAL_ALREADY_USED_MESSAGE = 'Free trials are one per person and card. You can subscribe as a paid member instead.'

export function isTrialPlan(value) {
  return TRIAL_PLANS.indexOf(String(value || '').trim()) !== -1
}

export async function trialTier(db, profile, nowMs, discounted) {
  if (discounted === true) return 'standard'
  if (betaLockValid(profile, nowMs)) return 'beta'
  const enabled = await db.rpc('beta_mode_enabled')
  return enabled === true ? 'beta' : 'standard'
}

export function trialFromBody(body) {
  return Boolean(body && typeof body === 'object' && body.trial === true)
}

export function endTrialNowFromBody(body) {
  return Boolean(body && typeof body === 'object' && body.end_trial_now === true)
}

// Lowercase + trim. For Gmail / Googlemail, canonicalize domain to gmail.com,
// strip +tag from local part, and remove dots from local part.
export function normalizeTrialEmail(email) {
  const raw = String(email == null ? '' : email).trim().toLowerCase()
  const at = raw.lastIndexOf('@')
  if (at <= 0 || at === raw.length - 1) return ''
  let local = raw.slice(0, at)
  let domain = raw.slice(at + 1)
  if (!local || !domain) return ''
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    domain = 'gmail.com'
    const plus = local.indexOf('+')
    if (plus !== -1) local = local.slice(0, plus)
    local = local.replace(/\./g, '')
  }
  if (!local) return ''
  return local + '@' + domain
}

function fingerprintOfPm(pm) {
  if (!pm || typeof pm !== 'object') return null
  const fp = pm.card && pm.card.fingerprint
  return typeof fp === 'string' && fp.trim() ? fp.trim() : null
}

export async function cardFingerprintFromPaymentMethod(stripe, pmOrId) {
  if (!pmOrId) return null
  if (typeof pmOrId === 'object') {
    const direct = fingerprintOfPm(pmOrId)
    if (direct) return direct
    if (!pmOrId.id) return null
    pmOrId = pmOrId.id
  }
  if (typeof pmOrId !== 'string' || !stripe || !stripe.paymentMethods || !stripe.paymentMethods.retrieve) {
    return null
  }
  try {
    const loaded = await stripe.paymentMethods.retrieve(pmOrId)
    return fingerprintOfPm(loaded)
  } catch (_err) {
    return null
  }
}

export async function subscriptionCardFingerprint(stripe, subscription, fallbackCustomerId) {
  if (subscription && subscription.default_payment_method) {
    const fp = await cardFingerprintFromPaymentMethod(stripe, subscription.default_payment_method)
    if (fp) return fp
  }
  const customerId = fallbackCustomerId
    || (subscription && (typeof subscription.customer === 'string' ? subscription.customer : subscription.customer && subscription.customer.id))
    || null
  if (customerId && stripe && stripe.customers && stripe.customers.retrieve) {
    try {
      const customer = await stripe.customers.retrieve(customerId)
      const defPm = customer && !customer.deleted && customer.invoice_settings && customer.invoice_settings.default_payment_method
      if (defPm) {
        const fp = await cardFingerprintFromPaymentMethod(stripe, defPm)
        if (fp) return fp
      }
    } catch (_err) {
      // Ignore retrieval failures; caller decides how to proceed.
    }
  }
  return null
}

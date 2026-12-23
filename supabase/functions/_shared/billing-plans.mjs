// Plan allowlist and the test/live lookup keys. Price ids stay in Stripe.
// Beta amounts are $9.99 / $19.99 / $29.99.
// Standard amounts are $19.99 / $39.99 / $59.99.
// The keys stay separate so a standard price does not move a locked Beta member.

export const BETA_LOCK_LIMIT = 100
export const BETA_LOCK_CAP = 120
export const BETA_LOCK_GRACE_MS = 14 * 24 * 60 * 60 * 1000

// A lock older than 14 days is expired even if the daily purge has not run.
export function betaLockValid(profile, nowMs) {
  if (!profile || profile.beta_locked !== true) return false
  if (!profile.plan_ended_at) return true
  const ended = Date.parse(profile.plan_ended_at)
  if (!isFinite(ended)) return true
  const now = Number(nowMs)
  const at = isFinite(now) ? now : Date.now()
  return ended >= at - BETA_LOCK_GRACE_MS
}

export const PLANS = ['enthusiast', 'trainer', 'master_trainer']

export const SUCCESS_URL = 'https://coachtrainerapp.com/#/account?checkout=success'
export const CANCEL_URL = 'https://coachtrainerapp.com/#/subscriptions?checkout=cancel'
export const TRIAL_SUCCESS_URL = 'https://coachtrainerapp.com/#/account?checkout=success&trial=1&session_id={CHECKOUT_SESSION_ID}'
export const TRIAL_CANCEL_URL = 'https://coachtrainerapp.com/?trial=1&checkout=cancel'
export const PORTAL_RETURN_URL = 'https://coachtrainerapp.com/#/account'

// Stable label so test and live Checkout can be compared. The last 8 letters
// are the suffix Stripe asks for. The same value is used in both modes.
export const INTEGRATION_ID = 'coachtrainer_kmbqwzrt'

const LOOKUP = /^(enthusiast|trainer|master_trainer)_(beta|standard)_monthly$/

export function lookupKey(plan, tier) {
  return plan + '_' + tier + '_monthly'
}

export function planFromLookupKey(key) {
  const match = LOOKUP.exec(String(key || ''))
  if (!match) return null
  return { plan: match[1], tier: match[2] }
}

export function isPlan(value) {
  return PLANS.indexOf(String(value || '')) !== -1
}

// Product id → plan. Metadata plan on the product is preferred.
// Leave this empty until a product id is known; do not invent one.
export const PRODUCT_PLANS = Object.freeze({})

export function planFromProduct(product, idMap) {
  if (!product || typeof product !== 'object') return null
  const map = idMap || PRODUCT_PLANS
  const meta = product.metadata || {}
  const named = String(meta.plan || meta.membership || '').trim().toLowerCase()
  if (isPlan(named)) return named
  const mapped = String(product.id && map[String(product.id)] || '').trim().toLowerCase()
  return isPlan(mapped) ? mapped : null
}

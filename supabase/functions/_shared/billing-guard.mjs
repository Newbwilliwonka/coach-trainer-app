// Refuses a live Stripe key while TEST_MODE is on. No key values are stored here.

const ON = /^(1|true|yes|on)$/i

export class BillingError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'BillingError'
    this.status = status
  }
}

export function testModeOn(value) {
  return ON.test(String(value == null ? '' : value).trim())
}

function keyIsLive(secretKey) {
  const key = String(secretKey || '')
  return key.startsWith('sk_live_') || key.startsWith('rk_live_')
}

export function assertStripeKeyAllowed(secretKey, testMode) {
  if (!secretKey) {
    throw new BillingError('Stripe is not configured.', 500)
  }
  if (testModeOn(testMode) && keyIsLive(secretKey)) {
    throw new BillingError('Live Stripe keys are refused while TEST_MODE is on.', 500)
  }
}

const PUBLIC_MESSAGE = [
  'Stripe is not configured.',
  'Live Stripe keys are refused while TEST_MODE is on.',
  'Choose Enthusiast, Trainer, or Master Trainer.',
  'Free trials are available for Trainer and Master Trainer plans.',
  'Free trials are one per person and card. You can subscribe as a paid member instead.',
  'Cancel your trial first to switch to Enthusiast.',
  'No active trial to end.',
  'Your current trial plan does not match.',
  'Checkout opens after an admin approves the account.',
  'The billing page opens after an admin approves the account.',
  'This account keeps its current plan. Checkout is not used.',
  'You already have a subscription. Use Manage billing to change it.',
  'Checkout is starting, try again in a moment.',
  'That account was not found.',
  'Checkout could not be started.',
  'Billing starts after you subscribe.',
  'The billing page could not be opened.',
  'Plan changes open after an admin approves the account.',
  'Subscribe to a plan before switching.',
  'You are already on that plan.',
  'That plan change is already in progress.',
  'That plan could not be changed.',
  'Only the admin can change Beta pricing.',
  'Choose Beta on or off.',
  'Beta pricing could not be changed.',
  'Invalid signature.',
  'Webhook is not configured.',
  'This account has been banned.',
  'That checkout session was not found.',
  'That checkout session does not belong to this account.',
  'That checkout session is not a free trial.',
  'That checkout session is not valid.',
  'That checkout session has expired.',
  'Sign in first.',
  'Method not allowed.'
]

export function publicMessage(err, fallback) {
  const message = err && err.message ? String(err.message) : ''
  if (PUBLIC_MESSAGE.indexOf(message) !== -1) return message
  return fallback
}

// Logs only the ids a webhook needs. Drops keys, signatures, and card fields.
export function safeLog(logger, fields) {
  if (typeof logger !== 'function') return
  const keep = {}
  ;['event_id', 'event_type', 'customer_id', 'subscription_id', 'result', 'note'].forEach(function (key) {
    if (fields && fields[key] != null && fields[key] !== '') keep[key] = String(fields[key])
  })
  logger(keep)
}

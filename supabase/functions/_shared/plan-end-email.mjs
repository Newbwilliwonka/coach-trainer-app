// Payment-failed, plan-ended, and trial-ending mail. The Resend key is passed in and never logged.
// A send failure returns a result. It does not throw.

export const FROM = 'Coach Trainer App <noreply@mail.coachtrainerapp.com>'
export const LINK = 'https://coachtrainerapp.com/#/subscriptions'
export const ACCOUNT_LINK = 'https://coachtrainerapp.com/#/account'
export const BETA_LINE = 'If you renew within the grace period, you also keep your Beta rate.'
export const PAYMENT_FAILED_SUBJECT = 'Your Coach Trainer App payment failed'
export const PLAN_ENDED_SUBJECT = 'Your Coach Trainer App plan ended'
export const TRIAL_ENDING_SUBJECT = 'Your Coach Trainer App trial ends soon'

const PLAN_LABELS = {
  enthusiast: 'Enthusiast',
  trainer: 'Trainer',
  master_trainer: 'Master Trainer'
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]

const HOLD_MS = 14 * 24 * 60 * 60 * 1000
const sentOnce = new Set()

export function planLabel(membership) {
  const key = String(membership == null ? '' : membership).trim().toLowerCase().replace(/\s+/g, '_')
  return PLAN_LABELS[key] || ''
}

export function firstNameOf(displayName) {
  const text = String(displayName == null ? '' : displayName).replace(/\s+/g, ' ').trim()
  if (!text) return 'there'
  const word = text.split(' ')[0]
  return word || 'there'
}

export function holdUntilLabel(planEndedAt) {
  const ended = Date.parse(planEndedAt)
  if (!isFinite(ended)) return ''
  const hold = new Date(ended + HOLD_MS)
  return MONTHS[hold.getUTCMonth()] + ' ' + hold.getUTCDate() + ', ' + hold.getUTCFullYear() + ' (UTC)'
}

export function trialEndDateLabel(trialEndIso) {
  const at = Date.parse(trialEndIso)
  if (!isFinite(at)) return ''
  const date = new Date(at)
  return MONTHS[date.getUTCMonth()] + ' ' + date.getUTCDate() + ', ' + date.getUTCFullYear() + ' (UTC)'
}

export function formatPriceLabel(unitAmount, currency) {
  const amount = Number(unitAmount)
  if (!isFinite(amount) || amount < 0) return ''
  const code = String(currency || 'usd').trim().toLowerCase()
  const dollars = (amount / 100).toFixed(2)
  if (code === 'usd') return '$' + dollars + '/month'
  return dollars + ' ' + code.toUpperCase() + '/month'
}

function addressOf(value) {
  const email = String(value == null ? '' : value).trim()
  if (!email || email.length > 320) return ''
  if (/[\r\n]/.test(email)) return ''
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return ''
  return email
}

function closing(fields) {
  const beta = fields.beta ? BETA_LINE + '\n' : ''
  return fields.holdUntil + '. ' + fields.renewLine + '\n'
    + fields.link + '\n'
    + '\n'
    + beta
    + "If you don't renew by then, that data will be deleted.\n"
    + '\n'
    + 'Thank you,\n'
    + 'Coach Trainer App'
}

export function paymentFailedText(fields) {
  return 'Hi ' + fields.firstName + ',\n'
    + '\n'
    + 'Your subscription payment did not go through on Coach Trainer App, so your ' + fields.planName + ' plan has ended.\n'
    + '\n'
    + "We'll keep your clients, workouts and history until " + closing({
      holdUntil: fields.holdUntil,
      renewLine: "If you'd like to renew your plan before the end of this grace period, you can click here:",
      link: fields.link,
      beta: fields.beta
    })
}

export function planEndedText(fields) {
  return 'Hi ' + fields.firstName + ',\n'
    + '\n'
    + 'Your paid time on Coach Trainer App has run out, so your ' + fields.planName + ' plan has ended.\n'
    + '\n'
    + "We'll keep your clients, workouts and history until " + closing({
      holdUntil: fields.holdUntil,
      renewLine: "If you'd like to renew your plan before then, you can click here:",
      link: fields.link,
      beta: fields.beta
    })
}

export function trialEndingText(fields) {
  const priceSentence = fields.priceLabel
    ? 'After your free trial ends, your card on file will be charged ' + fields.priceLabel + '.'
    : 'After your free trial ends, your card on file will be charged for your plan.'
  return 'Hi ' + fields.firstName + ',\n'
    + '\n'
    + 'Your 2-week free trial of the ' + fields.planName + ' plan on Coach Trainer App ends on ' + fields.trialEndDate + '.\n'
    + '\n'
    + priceSentence + '\n'
    + '\n'
    + 'You can manage or cancel your subscription anytime before it renews here:\n'
    + fields.link + '\n'
    + '\n'
    + 'Thank you,\n'
    + 'Coach Trainer App'
}

export function idempotencyKey(kind, profileId, planEndedAt) {
  return kind + '/' + profileId + '/' + planEndedAt
}

// One plan end sends one email. The set is profile id plus plan_ended_at, so a
// payment-failed send and a plan-ended send cannot both go out for that end.
export async function sendPlanEmail(options) {
  const kind = options && options.kind === 'plan-ended' ? 'plan-ended' : 'payment-failed'
  const result = kind === 'plan-ended' ? 'plan_ended_email' : 'payment_failed_email'
  const finish = function (suffix, note) {
    return { result: result + suffix, note: note || '' }
  }
  try {
    const profile = options && options.profile
    const id = profile && profile.id ? String(profile.id) : ''
    const endedAt = options && options.planEndedAt ? String(options.planEndedAt) : ''
    const planName = planLabel(options && options.planName)
    const holdUntil = holdUntilLabel(endedAt)
    if (!id || !endedAt || !holdUntil) return finish('_skipped', 'No plan end time.')
    if (!planName) return finish('_skipped', 'No plan name.')
    const address = addressOf(profile && profile.email)
    if (!address) return finish('_skipped', 'No address on file.')
    const apiKey = options && options.apiKey ? String(options.apiKey).trim() : ''
    if (!apiKey) return finish('_skipped', 'Email is not configured.')
    const sent = options && options.sent instanceof Set ? options.sent : sentOnce
    const once = id + '/' + endedAt
    if (sent.has(once)) return finish('_skipped', 'Already sent.')
    const fetchImpl = options && typeof options.fetch === 'function' ? options.fetch : globalThis.fetch
    const text = kind === 'plan-ended'
      ? planEndedText({ firstName: firstNameOf(profile.display_name), planName: planName, holdUntil: holdUntil, link: LINK, beta: options.beta === true })
      : paymentFailedText({ firstName: firstNameOf(profile.display_name), planName: planName, holdUntil: holdUntil, link: LINK, beta: options.beta === true })
    let res
    try {
      res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + apiKey,
          'content-type': 'application/json',
          'Idempotency-Key': idempotencyKey(kind, id, endedAt)
        },
        body: JSON.stringify({
          from: FROM,
          to: [address],
          subject: kind === 'plan-ended' ? PLAN_ENDED_SUBJECT : PAYMENT_FAILED_SUBJECT,
          text: text
        })
      })
    } catch (_err) {
      return finish('_failed', 'Send failed.')
    }
    if (res && typeof res.text === 'function') {
      try { await res.text() } catch (_read) {}
    }
    if (!res || res.ok !== true) return finish('_failed', 'Send failed.')
    sent.add(once)
    return finish('_sent', '')
  } catch (_err) {
    return finish('_failed', 'Send failed.')
  }
}

// 3-day trial-ending reminder (Rule #40). Sent from noreply with no reply_to.
export async function sendTrialEndingEmail(options) {
  const finish = function (suffix, note) {
    return { result: 'trial_ending_email' + suffix, note: note || '' }
  }
  try {
    const profile = options && options.profile
    const id = profile && profile.id ? String(profile.id) : ''
    const trialEndIso = options && options.trialEndIso ? String(options.trialEndIso) : ''
    const trialEndDate = trialEndDateLabel(trialEndIso)
    const planName = planLabel(options && options.planName)
    if (!id || !trialEndIso || !trialEndDate) return finish('_skipped', 'No trial end time.')
    if (!planName) return finish('_skipped', 'No plan name.')
    const address = addressOf(profile && profile.email)
    if (!address) return finish('_skipped', 'No address on file.')
    const apiKey = options && options.apiKey ? String(options.apiKey).trim() : ''
    if (!apiKey) return finish('_skipped', 'Email is not configured.')
    const sent = options && options.sent instanceof Set ? options.sent : sentOnce
    const key = idempotencyKey('trial-ending', id, trialEndIso)
    if (sent.has(key)) return finish('_skipped', 'Already sent.')
    const fetchImpl = options && typeof options.fetch === 'function' ? options.fetch : globalThis.fetch
    const priceLabel = formatPriceLabel(options && options.unitAmount, options && options.currency)
    const text = trialEndingText({
      firstName: firstNameOf(profile.display_name),
      planName: planName,
      priceLabel: priceLabel,
      trialEndDate: trialEndDate,
      link: ACCOUNT_LINK
    })
    let res
    try {
      res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + apiKey,
          'content-type': 'application/json',
          'Idempotency-Key': key
        },
        body: JSON.stringify({
          from: FROM,
          to: [address],
          subject: TRIAL_ENDING_SUBJECT,
          text: text
        })
      })
    } catch (_err) {
      return finish('_failed', 'Send failed.')
    }
    if (res && typeof res.text === 'function') {
      try { await res.text() } catch (_read) {}
    }
    if (!res || res.ok !== true) return finish('_failed', 'Send failed.')
    sent.add(key)
    return finish('_sent', '')
  } catch (_err) {
    return finish('_failed', 'Send failed.')
  }
}

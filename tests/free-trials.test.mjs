import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { normalizeTrialEmail, isTrialPlan, trialFromBody, endTrialNowFromBody } from '../supabase/functions/_shared/trial-utils.mjs'
import { sendTrialEndingEmail, FROM, TRIAL_ENDING_SUBJECT, ACCOUNT_LINK } from '../supabase/functions/_shared/plan-end-email.mjs'
import { bannedAccount } from '../supabase/functions/_shared/billing-access.mjs'
import { createCheckoutSession } from '../supabase/functions/_shared/billing-checkout.mjs'
import { changeSubscription } from '../supabase/functions/_shared/billing-change.mjs'
import { handleWebhook } from '../supabase/functions/_shared/billing-webhook.mjs'
import { confirmCheckoutSession } from '../supabase/functions/_shared/billing-confirm.mjs'
import { BillingError, publicMessage } from '../supabase/functions/_shared/billing-guard.mjs'
import { SUCCESS_URL, TRIAL_SUCCESS_URL } from '../supabase/functions/_shared/billing-plans.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const USER_ID = '11111111-1111-4111-8111-111111111111'
const NOW_MS = Date.UTC(2026, 11, 21, 14, 0, 0) // Dec 21, 2026 14:00 UTC
const TRIAL_END_UNIX = Math.floor(NOW_MS / 1000) + 14 * 86400
const TRIAL_END_ISO = new Date(TRIAL_END_UNIX * 1000).toISOString()

function makePrice(plan, tier, unitAmount) {
  return {
    id: 'price_' + plan + '_' + tier,
    lookup_key: plan + '_' + tier + '_monthly',
    unit_amount: unitAmount,
    currency: 'usd',
    product: { id: 'prod_' + plan, metadata: { plan: plan, tier: tier } }
  }
}

const PRICES = {
  enthusiast_beta_monthly: makePrice('enthusiast', 'beta', 999),
  enthusiast_standard_monthly: makePrice('enthusiast', 'standard', 1999),
  trainer_beta_monthly: makePrice('trainer', 'beta', 1999),
  trainer_standard_monthly: makePrice('trainer', 'standard', 3999),
  master_trainer_beta_monthly: makePrice('master_trainer', 'beta', 2999),
  master_trainer_standard_monthly: makePrice('master_trainer', 'standard', 5999)
}

function makeStripe(overrides = {}) {
  const calls = []
  const base = {
    calls,
    prices: {
      list: async ({ lookup_keys }) => {
        calls.push(['prices.list', lookup_keys])
        const p = PRICES[lookup_keys[0]]
        return { data: p ? [p] : [] }
      },
      retrieve: async (id) => {
        calls.push(['prices.retrieve', id])
        return Object.values(PRICES).find((p) => p.id === id) || null
      }
    },
    customers: {
      retrieve: async (id) => {
        calls.push(['customers.retrieve', id])
        return { id, deleted: false, invoice_settings: { default_payment_method: overrides.customerDefaultPm || null } }
      },
      create: async (params, opts) => {
        calls.push(['customers.create', params, opts])
        return { id: 'cus_new001' }
      }
    },
    paymentMethods: {
      retrieve: async (id) => {
        calls.push(['paymentMethods.retrieve', id])
        const map = overrides.paymentMethods || {}
        return map[id] || { id, card: { fingerprint: 'fp_' + id } }
      }
    },
    setupIntents: {
      retrieve: async (id) => {
        calls.push(['setupIntents.retrieve', id])
        const map = overrides.setupIntents || {}
        return map[id] || null
      }
    },
    checkout: {
      sessions: {
        list: async (params) => {
          calls.push(['checkout.sessions.list', params])
          return { data: overrides.openSessions || [] }
        },
        retrieve: async (id) => {
          calls.push(['checkout.sessions.retrieve', id])
          if (typeof overrides.onSessionRetrieve === 'function') return overrides.onSessionRetrieve(id)
          if (overrides.checkoutSessions && overrides.checkoutSessions[id]) return overrides.checkoutSessions[id]
          return (overrides.openSessions || []).find((s) => s.id === id) || null
        },
        expire: async (id) => {
          calls.push(['checkout.sessions.expire', id])
          return { id, status: 'expired' }
        },
        create: async (params) => {
          calls.push(['checkout.sessions.create', params])
          if (typeof overrides.onCreate === 'function') return overrides.onCreate(params)
          return { id: 'cs_trial_001', status: 'open', url: 'https://checkout.stripe.com/c/pay/cs_trial_001', metadata: params.metadata }
        }
      }
    },
    subscriptions: {
      list: async (params) => {
        calls.push(['subscriptions.list', params])
        return { data: overrides.subscriptions || [] }
      },
      retrieve: async (id) => {
        calls.push(['subscriptions.retrieve', id])
        if (overrides.subscriptionById && overrides.subscriptionById[id]) return overrides.subscriptionById[id]
        return (overrides.subscriptions || []).find((s) => s.id === id) || null
      },
      update: async (id, params, opts) => {
        calls.push(['subscriptions.update', id, params, opts])
        if (typeof overrides.onSubUpdate === 'function') return overrides.onSubUpdate(id, params, opts)
        return Object.assign({
          id,
          customer: 'cus_001',
          status: params.trial_end === 'now' ? 'active' : 'trialing',
          trial_end: params.trial_end === 'now' ? null : (params.trial_end || TRIAL_END_UNIX),
          current_period_end: TRIAL_END_UNIX,
          items: { data: [{ id: 'si_001', price: Object.values(PRICES).find((p) => p.id === (params.items && params.items[0].price)) || PRICES.trainer_beta_monthly, quantity: 1 }] },
          metadata: params.metadata || {}
        }, overrides.updatedSub || {})
      },
      cancel: async (id, params, opts) => {
        calls.push(['subscriptions.cancel', id, params, opts])
        return { id, status: 'canceled' }
      }
    },
    invoices: {
      retrieve: async (id, opts) => {
        calls.push(['invoices.retrieve', id, opts])
        if (overrides.invoices && overrides.invoices[id]) return overrides.invoices[id]
        return { id, status: 'paid', amount_paid: 1999, total: 1999 }
      },
      voidInvoice: async (id) => {
        calls.push(['invoices.voidInvoice', id])
        return { id, status: 'void' }
      }
    }
  }
  return base
}

function makeDb(overrides = {}) {
  const calls = []
  return {
    calls,
    approvalRemoved: async () => overrides.approvalRemoved !== false,
    testCoupon: async () => overrides.testCoupon || null,
    loadProfile: async (id) => {
      calls.push(['loadProfile', id])
      if (overrides.profile === null) return null
      return Object.assign({
        id: USER_ID,
        email: 'Coach.Jane+test@googlemail.com',
        display_name: 'Jane Smith',
        membership: 'free_client',
        access_approved: true,
        banned_at: null,
        beta_locked: false,
        plan_ended_at: null,
        stripe_customer_id: null,
        complimentary: false,
        stripe_subscription_id: null,
        billing_status: null,
        had_trainer_tier: false,
        trial_ends_at: null,
        trial_rejected_at: null
      }, overrides.profile || {})
    },
    findProfile: async (customerId, userId) => {
      calls.push(['findProfile', customerId, userId])
      if (overrides.profile === null) return null
      return Object.assign({
        id: USER_ID,
        email: 'coach.jane@gmail.com',
        display_name: 'Jane Smith',
        membership: 'none',
        access_approved: true,
        banned_at: null,
        beta_locked: false,
        plan_ended_at: null,
        stripe_customer_id: customerId || 'cus_001',
        complimentary: false,
        stripe_subscription_id: null,
        billing_status: null,
        had_trainer_tier: false,
        trial_ends_at: null,
        trial_rejected_at: null
      }, overrides.profile || {})
    },
    rpc: async (name, args) => {
      calls.push([name, args])
      if (overrides.rpcHandlers && overrides.rpcHandlers[name]) {
        return overrides.rpcHandlers[name](args)
      }
      if (name === 'beta_mode_enabled') return overrides.betaEnabled !== false
      if (name === 'beta_paid_count') return overrides.betaPaidCount ?? 10
      if (name === 'checkout_claim') return { granted: true, token: 'tok_1' }
      if (name === 'checkout_claim_release') return null
      if (name === 'trial_claim_check') return overrides.trialClaimCheck || { used: false, reason: null }
      if (name === 'trial_claim_record') return overrides.trialClaimRecord || { claimed: true }
      if (name === 'trial_mark_rejected') return null
      if (name === 'apply_stripe_membership') return { applied: true }
      if (name === 'billing_write') return Object.assign({ applied: true, duplicate: false, refunded: false, beta_locked: args && args.p_beta === true }, overrides.billingWriteResult || {})
      if (name === 'set_subscription_cancel') return null
      if (name === 'stripe_event_claim') return 'claimed'
      if (name === 'stripe_event_finish' || name === 'stripe_event_release') return null
      return null
    }
  }
}

// 1. SQL Migration & PR #228 Round 3 structural checks
test('migration.sql contains required schema, RLS, locks, RPCs, and no FK cascade', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261221134100_v1_free_trials.sql'), 'utf8')
  const mustHave = [
    'profiles_billing_status_check',
    "'trialing'",
    'add column if not exists trial_ends_at timestamptz',
    'add column if not exists trial_rejected_at timestamptz',
    'add column if not exists had_trainer_tier boolean not null default false',
    'set had_trainer_tier = true',
    'new.trial_ends_at is distinct from old.trial_ends_at',
    'new.trial_rejected_at is distinct from old.trial_rejected_at',
    'new.had_trainer_tier is distinct from old.had_trainer_tier',
    'create table if not exists private.trial_claims',
    'trial_claims_email_normalized_uidx',
    'trial_claims_card_fingerprint_uidx',
    'where card_fingerprint is not null',
    'alter table private.trial_claims enable row level security',
    'create or replace function public.trial_claim_check',
    'create or replace function public.trial_claim_record',
    'create or replace function public.trial_mark_rejected',
    'drop function if exists public.apply_stripe_membership(uuid, text, text, text, text, text, timestamptz, text)',
    'drop function if exists public.billing_write(uuid, text, text, text, text, text, timestamptz, boolean)',
    'p_trial_ends_at timestamptz default null',
    "coalesce(v_status, 'active') <> 'trialing'"
  ]
  for (const snippet of mustHave) {
    assert.ok(sql.includes(snippet), 'Missing SQL snippet: ' + snippet)
  }
  assert.ok(!/references\s+auth\.users/i.test(sql))
  assert.ok(!/references\s+public\.profiles/i.test(sql))
  assert.ok(!/on delete cascade/i.test(sql))
})
test('PR #228 Round 3 banned_at protection is preserved in all 3 Edge Functions and billing-access', () => {
  const checkoutIdx = fs.readFileSync(path.join(__dirname, '../supabase/functions/create-checkout-session/index.ts'), 'utf8')
  const changeIdx = fs.readFileSync(path.join(__dirname, '../supabase/functions/change-subscription/index.ts'), 'utf8')
  const webhookIdx = fs.readFileSync(path.join(__dirname, '../supabase/functions/stripe-webhook/index.ts'), 'utf8')
  assert.match(checkoutIdx, /banned_at/)
  assert.match(changeIdx, /banned_at/)
  assert.match(webhookIdx, /banned_at/)
  assert.equal(bannedAccount({ banned_at: '2026-12-20T00:00:00Z' }), true)
  assert.equal(bannedAccount({ banned_at: null }), false)
})

// 2. Email normalization & body parsers
test('normalizeTrialEmail handles Gmail dots, +tag, googlemail.com, and non-Gmail domains', () => {
  assert.equal(normalizeTrialEmail('  J.Doe+trial1@GoogleMail.COM '), 'jdoe@gmail.com')
  assert.equal(normalizeTrialEmail('j.d.o.e+promo@gmail.com'), 'jdoe@gmail.com')
  assert.equal(normalizeTrialEmail('Coach.Jane+1@Outlook.com'), 'coach.jane+1@outlook.com')
  assert.equal(normalizeTrialEmail('not-an-email'), '')
  assert.equal(isTrialPlan('trainer'), true)
  assert.equal(isTrialPlan('master_trainer'), true)
  assert.equal(isTrialPlan('enthusiast'), false)
  assert.equal(trialFromBody({ trial: true }), true)
  assert.equal(trialFromBody({ trial: 'true' }), false)
  assert.equal(endTrialNowFromBody({ end_trial_now: true }), true)
})

// 3. 3-day trial-ending email
test('sendTrialEndingEmail sends formatted email from noreply with no reply_to and deduplicates', async () => {
  const sentRequests = []
  const fakeFetch = async (url, init) => {
    sentRequests.push({ url, headers: init.headers, body: JSON.parse(init.body) })
    return { ok: true, text: async () => '{"id":"re_1"}' }
  }
  const sentSet = new Set()
  const res1 = await sendTrialEndingEmail({
    profile: { id: USER_ID, email: 'jane@example.com', display_name: 'Jane Smith' },
    planName: 'trainer',
    unitAmount: 1999,
    currency: 'usd',
    trialEndIso: TRIAL_END_ISO,
    apiKey: 're_test_key',
    fetch: fakeFetch,
    sent: sentSet
  })
  assert.equal(res1.result, 'trial_ending_email_sent')
  assert.equal(sentRequests.length, 1)
  assert.equal(sentRequests[0].body.from, FROM)
  assert.equal(sentRequests[0].body.reply_to, undefined)
  assert.equal(sentRequests[0].body.subject, TRIAL_ENDING_SUBJECT)
  assert.equal(sentRequests[0].headers['Idempotency-Key'], 'trial-ending/' + USER_ID + '/' + TRIAL_END_ISO)
  assert.ok(sentRequests[0].body.text.includes('$19.99/month'))
  assert.ok(sentRequests[0].body.text.includes('$19.99/month'))
  assert.ok(sentRequests[0].body.text.includes(ACCOUNT_LINK))

  // Second call is deduplicated
  const res2 = await sendTrialEndingEmail({
    profile: { id: USER_ID, email: 'jane@example.com', display_name: 'Jane Smith' },
    planName: 'trainer',
    unitAmount: 1999,
    currency: 'usd',
    trialEndIso: TRIAL_END_ISO,
    apiKey: 're_test_key',
    fetch: fakeFetch,
    sent: sentSet
  })
  assert.equal(res2.result, 'trial_ending_email_skipped')
  assert.equal(sentRequests.length, 1)
})

// 4. createCheckoutSession (trial: true)
test('createCheckoutSession trial rejects enthusiast, banned, complimentary, had_trainer_tier, repeat email, prior trainer sub', async () => {
  await assert.rejects(
    () => createCheckoutSession({ stripe: makeStripe(), db: makeDb(), secretKey: 'sk_test_1', testMode: true, userId: USER_ID, plan: 'enthusiast', trial: true }),
    (e) => e.status === 400
  )
  await assert.rejects(
    () => createCheckoutSession({ stripe: makeStripe(), db: makeDb({ profile: { banned_at: '2026-12-20T00:00:00Z' } }), secretKey: 'sk_test_1', testMode: true, userId: USER_ID, plan: 'trainer', trial: true }),
    (e) => e.status === 403
  )
  await assert.rejects(
    () => createCheckoutSession({ stripe: makeStripe(), db: makeDb({ profile: { complimentary: true } }), secretKey: 'sk_test_1', testMode: true, userId: USER_ID, plan: 'trainer', trial: true }),
    (e) => e.status === 403
  )

  const r1 = await createCheckoutSession({ stripe: makeStripe(), db: makeDb({ profile: { had_trainer_tier: true } }), secretKey: 'sk_test_1', testMode: true, userId: USER_ID, plan: 'trainer', trial: true })
  assert.equal(r1.status, 409)
  assert.equal(r1.body.code, 'trial_already_used')

  const dbRepeatEmail = makeDb({ trialClaimCheck: { used: true, reason: 'email' } })
  const r2 = await createCheckoutSession({ stripe: makeStripe(), db: dbRepeatEmail, secretKey: 'sk_test_1', testMode: true, userId: USER_ID, plan: 'trainer', trial: true })
  assert.equal(r2.status, 409)
  assert.equal(r2.body.code, 'trial_already_used')
  const checkCall = dbRepeatEmail.calls.find((c) => c[0] === 'trial_claim_check')
  assert.equal(checkCall[1].p_email_normalized, 'coachjane@gmail.com')

  const stripePriorTrainer = makeStripe({
    subscriptions: [{ id: 'sub_old', status: 'canceled', items: { data: [{ id: 'si_1', price: PRICES.trainer_standard_monthly }] } }]
  })
  const r3 = await createCheckoutSession({ stripe: stripePriorTrainer, db: makeDb({ profile: { stripe_customer_id: 'cus_old' } }), secretKey: 'sk_test_1', testMode: true, userId: USER_ID, plan: 'master_trainer', trial: true })
  assert.equal(r3.status, 409)
  assert.equal(r3.body.code, 'trial_already_used')
})

test('createCheckoutSession trial for new/Free Client creates card-only 14-day trial Checkout session without beta reservation', async () => {
  const stripe = makeStripe()
  const db = makeDb({ betaEnabled: true })
  const res = await createCheckoutSession({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    userId: USER_ID,
    plan: 'trainer',
    trial: true,
    now: () => NOW_MS
  })
  assert.equal(res.status, 200)
  assert.equal(res.body.url, 'https://checkout.stripe.com/c/pay/cs_trial_001')
  const createCall = stripe.calls.find((c) => c[0] === 'checkout.sessions.create')
  const params = createCall[1]
  assert.deepEqual(params.allowed_payment_method_types, ['card'])
  assert.equal(Object.prototype.hasOwnProperty.call(params, 'payment_method_types'), false)
  assert.equal(params.payment_method_collection, 'always')
  assert.equal(params.subscription_data.trial_period_days, 14)
  assert.equal(params.subscription_data.metadata.trial_flow, '1')
  assert.equal(params.subscription_data.metadata.plan, 'trainer')
  assert.equal(params.subscription_data.metadata.tier, 'beta')
  assert.equal(params.metadata.lock_eligible, undefined)
  assert.equal(params.success_url, TRIAL_SUCCESS_URL)
  assert.equal(db.calls.some((c) => c[0] === 'beta_paid_count'), false)
})

test('createCheckoutSession trial for existing paid Enthusiast updates subscription directly without double-billing', async () => {
  const enthusiastSub = {
    id: 'sub_enth_1',
    status: 'active',
    customer: 'cus_enth_1',
    default_payment_method: 'pm_card_1',
    items: { data: [{ id: 'si_enth_1', price: PRICES.enthusiast_beta_monthly, quantity: 1 }] }
  }
  const stripe = makeStripe({
    subscriptions: [enthusiastSub],
    paymentMethods: { pm_card_1: { id: 'pm_card_1', card: { fingerprint: 'fp_unique_1' } } }
  })
  const db = makeDb({
    profile: { membership: 'enthusiast', billing_status: 'active', stripe_customer_id: 'cus_enth_1', stripe_subscription_id: 'sub_enth_1' }
  })
  const res = await createCheckoutSession({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    userId: USER_ID,
    plan: 'master_trainer',
    trial: true,
    now: () => NOW_MS
  })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, {
    started: true,
    trial: true,
    membership: 'master_trainer',
    trial_ends_at: TRIAL_END_ISO
  })
  assert.equal(stripe.calls.some((c) => c[0] === 'checkout.sessions.create'), false)
  const subUpdate = stripe.calls.find((c) => c[0] === 'subscriptions.update')
  assert.equal(subUpdate[1], 'sub_enth_1')
  assert.equal(subUpdate[2].items[0].price, 'price_master_trainer_beta')
  assert.equal(subUpdate[2].trial_end, TRIAL_END_UNIX)
  assert.equal(subUpdate[2].proration_behavior, 'none')
  assert.equal(subUpdate[2].metadata.trial_flow, '1')
  const claimRec = db.calls.find((c) => c[0] === 'trial_claim_record')
  assert.equal(claimRec[1].p_card_fingerprint, 'fp_unique_1')
  const applyCall = db.calls.find((c) => c[0] === 'apply_stripe_membership')
  assert.equal(applyCall[1].p_billing_status, 'trialing')
  assert.equal(applyCall[1].p_trial_ends_at, TRIAL_END_ISO)
})

test('createCheckoutSession trial for existing paid Enthusiast blocks repeat card fingerprint', async () => {
  const enthusiastSub = {
    id: 'sub_enth_2',
    status: 'active',
    customer: 'cus_enth_2',
    default_payment_method: 'pm_used',
    items: { data: [{ id: 'si_enth_2', price: PRICES.enthusiast_beta_monthly, quantity: 1 }] }
  }
  const stripe = makeStripe({
    subscriptions: [enthusiastSub],
    paymentMethods: { pm_used: { id: 'pm_used', card: { fingerprint: 'fp_repeat' } } }
  })
  const db = makeDb({
    profile: { membership: 'enthusiast', billing_status: 'active', stripe_customer_id: 'cus_enth_2' },
    rpcHandlers: {
      trial_claim_check: (args) => args.p_card_fingerprint === 'fp_repeat' ? { used: true, reason: 'card' } : { used: false, reason: null }
    }
  })
  const res = await createCheckoutSession({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    userId: USER_ID,
    plan: 'trainer',
    trial: true,
    now: () => NOW_MS
  })
  assert.equal(res.status, 409)
  assert.equal(res.body.code, 'trial_already_used')
  assert.equal(stripe.calls.some((c) => c[0] === 'subscriptions.update'), false)
})

test('createCheckoutSession non-trial paid checkout remains unchanged', async () => {
  const stripe = makeStripe()
  const db = makeDb({ betaEnabled: true, betaPaidCount: 5 })
  const res = await createCheckoutSession({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    userId: USER_ID,
    plan: 'trainer',
    now: () => NOW_MS
  })
  assert.equal(res.status, 200)
  const params = stripe.calls.find((c) => c[0] === 'checkout.sessions.create')[1]
  assert.equal(params.success_url, SUCCESS_URL)
  assert.equal(params.metadata.lock_eligible, 'true')
  assert.equal(params.subscription_data.trial_period_days, undefined)
  assert.equal(Object.prototype.hasOwnProperty.call(params, 'payment_method_types'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(params, 'allowed_payment_method_types'), false)
})

function stripeCheckoutError(fields) {
  const err = new Error(fields.message)
  err.type = fields.type
  err.code = fields.code
  err.statusCode = fields.statusCode
  err.raw = { headers: { authorization: 'Bearer sk_test_should_not_log' }, request: { email: 'payer@example.com' } }
  return err
}

async function withCapturedErrors(run) {
  const logged = []
  const original = console.error
  console.error = (...args) => { logged.push(args) }
  try {
    await run(logged)
  } finally {
    console.error = original
  }
  return logged
}

test('trial Checkout create failure logs Stripe type, code, statusCode, and message without secrets', async () => {
  const stripe = makeStripe({
    onCreate: async () => {
      throw stripeCheckoutError({
        type: 'StripeInvalidRequestError',
        code: 'parameter_unknown',
        statusCode: 400,
        message: 'Received unknown parameter: payment_method_types. Key sk_test_secret123 for coach@example.com'
      })
    }
  })
  const db = makeDb()
  await withCapturedErrors(async (logged) => {
    await assert.rejects(
      () => createCheckoutSession({
        stripe,
        db,
        secretKey: 'sk_test_1',
        testMode: true,
        userId: USER_ID,
        plan: 'trainer',
        trial: true,
        now: () => NOW_MS
      }),
      (e) => e.status === 502 && e.message === 'Checkout could not be started.'
    )
    assert.equal(logged.length, 1)
    const payload = logged[0][0]
    assert.equal(payload.event, 'checkout_start_failed')
    assert.equal(payload.type, 'StripeInvalidRequestError')
    assert.equal(payload.code, 'parameter_unknown')
    assert.equal(payload.statusCode, 400)
    assert.equal(payload.message, 'Received unknown parameter: payment_method_types. Key [redacted] for [redacted]')
    const dumped = JSON.stringify(logged)
    assert.equal(dumped.indexOf('sk_test_secret123'), -1)
    assert.equal(dumped.indexOf('sk_test_should_not_log'), -1)
    assert.equal(dumped.indexOf('coach@example.com'), -1)
    assert.equal(dumped.indexOf('payer@example.com'), -1)
    assert.equal(dumped.indexOf('Bearer'), -1)
  })
})

test('paid Checkout create failure logs Stripe type, code, statusCode, and message without secrets', async () => {
  const stripe = makeStripe({
    onCreate: async () => {
      throw stripeCheckoutError({
        type: 'StripeAPIError',
        code: 'api_error',
        statusCode: 500,
        message: 'Stripe unavailable for payer@example.com with token whsec_live_abc123'
      })
    }
  })
  const db = makeDb({ betaEnabled: true, betaPaidCount: 5 })
  await withCapturedErrors(async (logged) => {
    await assert.rejects(
      () => createCheckoutSession({
        stripe,
        db,
        secretKey: 'sk_test_1',
        testMode: true,
        userId: USER_ID,
        plan: 'trainer',
        now: () => NOW_MS
      }),
      (e) => e.status === 502 && e.message === 'Checkout could not be started.'
    )
    assert.equal(logged.length, 1)
    const payload = logged[0][0]
    assert.equal(payload.event, 'checkout_start_failed')
    assert.equal(payload.type, 'StripeAPIError')
    assert.equal(payload.code, 'api_error')
    assert.equal(payload.statusCode, 500)
    assert.equal(payload.message, 'Stripe unavailable for [redacted] with token [redacted]')
    const dumped = JSON.stringify(logged)
    assert.equal(dumped.indexOf('payer@example.com'), -1)
    assert.equal(dumped.indexOf('whsec_live_abc123'), -1)
    assert.equal(dumped.indexOf('sk_test_should_not_log'), -1)
  })
})

// 5. stripe-webhook trial start, repeat-card rejection, $0 vs paid invoice, trial_will_end
test('webhook trial start records claim and grants trialing without locking Beta', async () => {
  const sub = {
    id: 'sub_trial_1',
    customer: 'cus_001',
    status: 'trialing',
    trial_end: TRIAL_END_UNIX,
    current_period_end: TRIAL_END_UNIX,
    default_payment_method: 'pm_ok',
    items: { data: [{ id: 'si_1', price: PRICES.trainer_beta_monthly }] },
    metadata: { supabase_user_id: USER_ID, plan: 'trainer', tier: 'beta', trial_flow: '1' }
  }
  const stripe = makeStripe({
    paymentMethods: { pm_ok: { id: 'pm_ok', card: { fingerprint: 'fp_fresh' } } }
  })
  const db = makeDb()
  const res = await handleWebhook({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    constructEvent: async () => ({ id: 'evt_trial_1', type: 'customer.subscription.created', data: { object: sub } })
  })
  assert.equal(res.status, 200)
  const claim = db.calls.find((c) => c[0] === 'trial_claim_record')[1]
  assert.equal(claim.p_card_fingerprint, 'fp_fresh')
  assert.equal(claim.p_plan, 'trainer')
  const write = db.calls.find((c) => c[0] === 'billing_write')[1]
  assert.equal(write.p_action, 'grant')
  assert.equal(write.p_billing_status, 'trialing')
  assert.equal(write.p_beta, false)
  assert.equal(write.p_trial_ends_at, TRIAL_END_ISO)
})

test('webhook repeat-card trial cancels immediately, marks rejected, does NOT grant or send plan-ended email', async () => {
  const sub = {
    id: 'sub_repeat_1',
    customer: 'cus_001',
    status: 'trialing',
    trial_end: TRIAL_END_UNIX,
    default_payment_method: null,
    items: { data: [{ id: 'si_1', price: PRICES.trainer_beta_monthly }] },
    metadata: { supabase_user_id: USER_ID, plan: 'trainer', tier: 'beta', trial_flow: '1' }
  }
  const stripe = makeStripe({
    subscriptionById: { sub_repeat_1: sub },
    setupIntents: { seti_1: { id: 'seti_1', payment_method: 'pm_dup' } },
    paymentMethods: { pm_dup: { id: 'pm_dup', card: { fingerprint: 'fp_already_used' } } }
  })
  const db = makeDb({ trialClaimRecord: { claimed: false, reason: 'card' } })
  let emailSent = false
  const res = await handleWebhook({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    resendKey: 're_test',
    fetch: async () => { emailSent = true; return { ok: true, text: async () => '' } },
    constructEvent: async () => ({
      id: 'evt_cs_repeat',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_1',
          customer: 'cus_001',
          subscription: 'sub_repeat_1',
          setup_intent: 'seti_1',
          payment_status: 'no_payment_required',
          metadata: { user_id: USER_ID, plan: 'trainer', trial_flow: '1' }
        }
      }
    })
  })
  assert.equal(res.status, 200)
  const cancelCall = stripe.calls.find((c) => c[0] === 'subscriptions.cancel')
  assert.equal(cancelCall[1], 'sub_repeat_1')
  assert.equal(cancelCall[3].idempotencyKey, 'trial-repeat-cancel/sub_repeat_1')
  assert.equal(db.calls.some((c) => c[0] === 'trial_mark_rejected'), true)
  assert.equal(db.calls.some((c) => c[0] === 'billing_write'), false)
  assert.equal(emailSent, false)
})

test('webhook customer.subscription.deleted for repeat-card rejected trial skips plan-ended email', async () => {
  const db = makeDb({
    profile: { stripe_subscription_id: 'sub_repeat_1', billing_status: null, trial_rejected_at: '2026-12-21T14:00:00Z' }
  })
  let emailSent = false
  const res = await handleWebhook({
    stripe: makeStripe(),
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    resendKey: 're_test',
    fetch: async () => { emailSent = true; return { ok: true, text: async () => '' } },
    constructEvent: async () => ({
      id: 'evt_del_repeat',
      type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_repeat_1', customer: 'cus_001', status: 'canceled', metadata: { supabase_user_id: USER_ID } } }
    })
  })
  assert.equal(res.status, 200)
  assert.equal(db.calls.some((c) => c[0] === 'billing_write'), false)
  assert.equal(emailSent, false)
})

test('webhook invoice.paid skips $0 trial-start invoice and locks Beta live on paid trial conversion', async () => {
  const trialSub = {
    id: 'sub_t1',
    customer: 'cus_001',
    status: 'trialing',
    items: { data: [{ id: 'si_1', price: PRICES.trainer_beta_monthly }] },
    metadata: { supabase_user_id: USER_ID, plan: 'trainer', tier: 'beta', trial_flow: '1' }
  }
  const dbZero = makeDb({ profile: { billing_status: 'trialing' } })
  await handleWebhook({
    stripe: makeStripe({ subscriptionById: { sub_t1: trialSub } }),
    db: dbZero,
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    constructEvent: async () => ({
      id: 'evt_inv_0',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_zero',
          customer: 'cus_001',
          subscription: 'sub_t1',
          amount_paid: 0,
          total: 0,
          lines: { data: [{ type: 'subscription', price: PRICES.trainer_beta_monthly, period: { end: TRIAL_END_UNIX } }] }
        }
      }
    })
  })
  assert.equal(dbZero.calls.some((c) => c[0] === 'billing_write'), false)

  // Now trial converts to paid (amount_paid: 1999, status: 'active')
  const activeSub = Object.assign({}, trialSub, { status: 'active' })
  const dbPaid = makeDb({ profile: { billing_status: 'trialing' } })
  await handleWebhook({
    stripe: makeStripe({ subscriptionById: { sub_t1: activeSub } }),
    db: dbPaid,
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    constructEvent: async () => ({
      id: 'evt_inv_paid',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_paid_1',
          customer: 'cus_001',
          subscription: 'sub_t1',
          amount_paid: 1999,
          total: 1999,
          lines: { data: [{ type: 'subscription', price: PRICES.trainer_beta_monthly, period: { end: TRIAL_END_UNIX + 30 * 86400 } }] }
        }
      }
    })
  })
  const grant = dbPaid.calls.find((c) => c[0] === 'billing_write')[1]
  assert.equal(grant.p_action, 'grant')
  assert.equal(grant.p_plan, 'trainer')
  assert.equal(grant.p_beta, true)
})

test('webhook customer.subscription.trial_will_end sends email when trialing and skips if canceled/complimentary/banned', async () => {
  const sentBodies = []
  const fakeFetch = async (_url, init) => {
    sentBodies.push(JSON.parse(init.body))
    return { ok: true, text: async () => '{}' }
  }
  const liveTrialSub = {
    id: 'sub_will_end',
    customer: 'cus_001',
    status: 'trialing',
    cancel_at_period_end: false,
    cancel_at: null,
    trial_end: TRIAL_END_UNIX,
    items: { data: [{ id: 'si_1', price: PRICES.master_trainer_beta_monthly }] },
    metadata: { supabase_user_id: USER_ID, plan: 'master_trainer' }
  }
  await handleWebhook({
    stripe: makeStripe({ subscriptionById: { sub_will_end: liveTrialSub } }),
    db: makeDb(),
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    resendKey: 're_test',
    fetch: fakeFetch,
    sentEmails: new Set(),
    constructEvent: async () => ({
      id: 'evt_twe_1',
      type: 'customer.subscription.trial_will_end',
      data: { object: liveTrialSub }
    })
  })
  assert.equal(sentBodies.length, 1)
  assert.equal(sentBodies[0].subject, TRIAL_ENDING_SUBJECT)
  assert.ok(sentBodies[0].text.includes('$29.99/month'))

  // Skipped when cancel_at_period_end is true
  const canceledTrialSub = Object.assign({}, liveTrialSub, { cancel_at_period_end: true })
  await handleWebhook({
    stripe: makeStripe({ subscriptionById: { sub_will_end: canceledTrialSub } }),
    db: makeDb(),
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    resendKey: 're_test',
    fetch: fakeFetch,
    sentEmails: new Set(),
    constructEvent: async () => ({
      id: 'evt_twe_2',
      type: 'customer.subscription.trial_will_end',
      data: { object: liveTrialSub }
    })
  })
  assert.equal(sentBodies.length, 1)

  // Skipped when complimentary
  await handleWebhook({
    stripe: makeStripe({ subscriptionById: { sub_will_end: liveTrialSub } }),
    db: makeDb({ profile: { complimentary: true } }),
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    resendKey: 're_test',
    fetch: fakeFetch,
    sentEmails: new Set(),
    constructEvent: async () => ({
      id: 'evt_twe_3',
      type: 'customer.subscription.trial_will_end',
      data: { object: liveTrialSub }
    })
  })
  assert.equal(sentBodies.length, 1)
})

// 6. changeSubscription: end_trial_now & mid-trial switches
test('changeSubscription end_trial_now ends trial, charges immediately, and locks Beta on paid invoice', async () => {
  const trialSub = {
    id: 'sub_t_end',
    customer: 'cus_001',
    status: 'trialing',
    trial_end: TRIAL_END_UNIX,
    items: { data: [{ id: 'si_1', price: PRICES.trainer_beta_monthly, quantity: 1 }] },
    metadata: { plan: 'trainer', tier: 'beta', trial_flow: '1' }
  }
  const stripe = makeStripe({
    subscriptions: [trialSub],
    updatedSub: {
      status: 'active',
      trial_end: null,
      latest_invoice: { id: 'in_end_1', status: 'paid', amount_paid: 1999, total: 1999 }
    }
  })
  const db = makeDb({ profile: { stripe_customer_id: 'cus_001', membership: 'trainer', billing_status: 'trialing' } })
  const res = await changeSubscription({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    userId: USER_ID,
    endTrialNow: true,
    plan: ''
  })
  assert.equal(res.status, 200)
  assert.equal(res.body.status, 'ok')
  assert.equal(res.body.billing_status, 'active')
  assert.equal(res.body.beta_locked, true)
  const updateCall = stripe.calls.find((c) => c[0] === 'subscriptions.update')
  assert.equal(updateCall[2].trial_end, 'now')
  assert.equal(updateCall[2].proration_behavior, 'none')
  const write = db.calls.find((c) => c[0] === 'billing_write')[1]
  assert.equal(write.p_action, 'grant')
  assert.equal(write.p_billing_status, 'active')
  assert.equal(write.p_beta, true)
  assert.equal(write.p_trial_ends_at, null)
})

test('changeSubscription end_trial_now handles requires_action, payment_failed, and rejects non-trialing', async () => {
  const trialSub = {
    id: 'sub_t_3ds',
    customer: 'cus_001',
    status: 'trialing',
    trial_end: TRIAL_END_UNIX,
    items: { data: [{ id: 'si_1', price: PRICES.trainer_beta_monthly, quantity: 1 }] }
  }
  const stripe3ds = makeStripe({
    subscriptions: [trialSub],
    updatedSub: { status: 'incomplete', latest_invoice: 'in_3ds' },
    invoices: {
      in_3ds: {
        id: 'in_3ds',
        status: 'open',
        hosted_invoice_url: 'https://invoice.stripe.com/i/3ds',
        payment_intent: { status: 'requires_action' }
      }
    }
  })
  const db3ds = makeDb({ profile: { stripe_customer_id: 'cus_001', billing_status: 'trialing' } })
  const r3ds = await changeSubscription({
    stripe: stripe3ds,
    db: db3ds,
    secretKey: 'sk_test_1',
    testMode: true,
    userId: USER_ID,
    endTrialNow: true
  })
  assert.deepEqual(r3ds.body, { status: 'requires_action', url: 'https://invoice.stripe.com/i/3ds' })
  assert.equal(db3ds.calls.some((c) => c[0] === 'billing_write'), false)

  const stripeDecline = makeStripe({
    subscriptions: [trialSub],
    onSubUpdate: async () => {
      const err = new Error('Your card was declined.')
      err.type = 'StripeCardError'
      throw err
    }
  })
  const rDecline = await changeSubscription({
    stripe: stripeDecline,
    db: makeDb({ profile: { stripe_customer_id: 'cus_001', billing_status: 'trialing' } }),
    secretKey: 'sk_test_1',
    testMode: true,
    userId: USER_ID,
    endTrialNow: true
  })
  assert.deepEqual(rDecline.body, { status: 'payment_failed' })

  // Non-trialing rejected with 409
  await assert.rejects(
    () => changeSubscription({
      stripe: makeStripe({ subscriptions: [Object.assign({}, trialSub, { status: 'active' })] }),
      db: makeDb({ profile: { stripe_customer_id: 'cus_001', billing_status: 'active' } }),
      secretKey: 'sk_test_1',
      testMode: true,
      userId: USER_ID,
      endTrialNow: true
    }),
    (e) => e.status === 409
  )
})

test('changeSubscription mid-trial blocks Enthusiast and switches Trainer <-> Master Trainer keeping same 14-day clock', async () => {
  const trialSub = {
    id: 'sub_t_sw',
    customer: 'cus_001',
    status: 'trialing',
    trial_end: TRIAL_END_UNIX,
    items: { data: [{ id: 'si_1', price: PRICES.trainer_beta_monthly, quantity: 1 }] }
  }
  await assert.rejects(
    () => changeSubscription({
      stripe: makeStripe({ subscriptions: [trialSub] }),
      db: makeDb({ profile: { stripe_customer_id: 'cus_001', billing_status: 'trialing' } }),
      secretKey: 'sk_test_1',
      testMode: true,
      userId: USER_ID,
      plan: 'enthusiast'
    }),
    (e) => e.status === 400 && e.message === 'Cancel your trial first to switch to Enthusiast.'
  )

  const stripe = makeStripe({ subscriptions: [trialSub] })
  const db = makeDb({ profile: { stripe_customer_id: 'cus_001', billing_status: 'trialing' } })
  const res = await changeSubscription({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    userId: USER_ID,
    plan: 'master_trainer'
  })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, {
    status: 'ok',
    membership: 'master_trainer',
    billing_status: 'trialing',
    trial_ends_at: TRIAL_END_ISO
  })
  const upd = stripe.calls.find((c) => c[0] === 'subscriptions.update')
  assert.equal(upd[2].items[0].price, 'price_master_trainer_beta')
  assert.equal(upd[2].trial_end, TRIAL_END_UNIX)
  assert.equal(upd[2].proration_behavior, 'none')
  const write = db.calls.find((c) => c[0] === 'billing_write')[1]
  assert.equal(write.p_action, 'sync')
  assert.equal(write.p_plan, 'master_trainer')
  assert.equal(write.p_billing_status, 'trialing')
  assert.equal(write.p_trial_ends_at, TRIAL_END_ISO)
})

// ---- Bugbot Round 1 fixes ----
function enthusiastFixture(extra) {
  return Object.assign({
    id: 'sub_enth_r1',
    status: 'active',
    customer: 'cus_enth_r1',
    default_payment_method: 'pm_card_r1',
    items: { data: [{ id: 'si_enth_r1', price: PRICES.enthusiast_beta_monthly, quantity: 1 }] }
  }, extra || {})
}
function enthusiastDb(extra) {
  return makeDb(Object.assign({
    profile: { membership: 'enthusiast', billing_status: 'active', stripe_customer_id: 'cus_enth_r1', stripe_subscription_id: 'sub_enth_r1' }
  }, extra || {}))
}
function enthusiastTrial(stripe, db) {
  return createCheckoutSession({ stripe, db, secretKey: 'sk_test_1', testMode: true, userId: USER_ID, plan: 'trainer', trial: true, now: () => NOW_MS })
}

test('R2-1 failed Enthusiast trial update releases the claim it reserved, and never changes the plan back', async () => {
  const stripe = makeStripe({
    subscriptions: [enthusiastFixture()],
    paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } },
    onSubUpdate: async () => { throw new Error('stripe down') }
  })
  const db = enthusiastDb()
  await assert.rejects(() => enthusiastTrial(stripe, db))
  const release = db.calls.find((c) => c[0] === 'trial_claim_release')
  assert.ok(release, 'claim released after failed update')
  assert.equal(release[1].p_subscription_id, 'sub_enth_r1')
  const updates = stripe.calls.filter((c) => c[0] === 'subscriptions.update')
  assert.equal(updates.length, 1)
  assert.equal(updates.some((c) => c[2].trial_end === 'now'), false)
  assert.equal(db.calls.some((c) => c[0] === 'apply_stripe_membership'), false)
})

test('R2-1 failed update does not release a claim that already existed for this subscription', async () => {
  const stripe = makeStripe({
    subscriptions: [enthusiastFixture()],
    paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } },
    onSubUpdate: async () => { throw new Error('stripe down') }
  })
  const db = enthusiastDb({ rpcHandlers: { trial_claim_record: () => ({ claimed: true, idempotent: true }) } })
  await assert.rejects(() => enthusiastTrial(stripe, db))
  assert.equal(db.calls.some((c) => c[0] === 'trial_claim_release'), false)
})

test('R2-2 Enthusiast trial reserves the claim before the Stripe update, and a lost claim never touches Stripe', async () => {
  const order = []
  const stripe = makeStripe({
    subscriptions: [enthusiastFixture()],
    paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } },
    onSubUpdate: async (id) => { order.push('update'); return { id, status: 'trialing' } }
  })
  const db = enthusiastDb({ rpcHandlers: { trial_claim_record: () => { order.push('record'); return { claimed: true } } } })
  const res = await enthusiastTrial(stripe, db)
  assert.equal(res.status, 200)
  assert.deepEqual(order, ['record', 'update'])

  const stripe2 = makeStripe({
    subscriptions: [enthusiastFixture()],
    paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } }
  })
  const db2 = enthusiastDb({ rpcHandlers: { trial_claim_record: () => ({ claimed: false, reason: 'card' }) } })
  const res2 = await enthusiastTrial(stripe2, db2)
  assert.equal(res2.status, 409)
  assert.equal(res2.body.code, 'trial_already_used')
  assert.equal(stripe2.calls.some((c) => c[0] === 'subscriptions.update'), false)
  assert.equal(db2.calls.some((c) => c[0] === 'apply_stripe_membership'), false)
})

test('R1-3 Enthusiast trial clears a scheduled cancellation', async () => {
  for (const extra of [{ cancel_at_period_end: true }, { cancel_at: 1799999999 }]) {
    const stripe = makeStripe({
      subscriptions: [enthusiastFixture(extra)],
      paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } }
    })
    const res = await enthusiastTrial(stripe, enthusiastDb())
    assert.equal(res.status, 200)
    const upd = stripe.calls.find((c) => c[0] === 'subscriptions.update')[2]
    if (extra.cancel_at_period_end) assert.equal(upd.cancel_at_period_end, false)
    else assert.equal(upd.cancel_at, '')
  }
  const plain = makeStripe({
    subscriptions: [enthusiastFixture()],
    paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } }
  })
  await enthusiastTrial(plain, enthusiastDb())
  const upd = plain.calls.find((c) => c[0] === 'subscriptions.update')[2]
  assert.equal('cancel_at' in upd, false)
  assert.equal('cancel_at_period_end' in upd, false)
})

test('R1-2 end_trial_now reports trial_ended when the invoice payment fails', async () => {
  const trialSub = {
    id: 'sub_t_fail', customer: 'cus_001', status: 'trialing', trial_end: TRIAL_END_UNIX,
    items: { data: [{ id: 'si_1', price: PRICES.trainer_beta_monthly, quantity: 1 }] }
  }
  const stripe = makeStripe({
    subscriptions: [trialSub],
    updatedSub: { status: 'past_due', latest_invoice: 'in_fail' },
    invoices: { in_fail: { id: 'in_fail', status: 'open', payment_intent: { status: 'requires_payment_method' } } }
  })
  const res = await changeSubscription({
    stripe, db: makeDb({ profile: { stripe_customer_id: 'cus_001', billing_status: 'trialing' } }),
    secretKey: 'sk_test_1', testMode: true, userId: USER_ID, endTrialNow: true
  })
  assert.deepEqual(res.body, { status: 'payment_failed', trial_ended: true })

  const decline = makeStripe({
    subscriptions: [trialSub],
    onSubUpdate: async () => { const err = new Error('declined'); err.type = 'StripeCardError'; throw err }
  })
  const r2 = await changeSubscription({
    stripe: decline, db: makeDb({ profile: { stripe_customer_id: 'cus_001', billing_status: 'trialing' } }),
    secretKey: 'sk_test_1', testMode: true, userId: USER_ID, endTrialNow: true
  })
  assert.deepEqual(r2.body, { status: 'payment_failed' })
})

// ---- Bugbot Round 3 fixes ----
function stripeErr(statusCode) {
  const err = new Error('stripe error ' + statusCode)
  err.statusCode = statusCode
  return err
}

test('R3-1 definite 4xx rejection of the Enthusiast trial update releases the fresh claim', async () => {
  for (const code of [400, 402, 404]) {
    const stripe = makeStripe({
      subscriptions: [enthusiastFixture()],
      paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } },
      onSubUpdate: async () => { throw stripeErr(code) }
    })
    const db = enthusiastDb()
    await assert.rejects(() => enthusiastTrial(stripe, db), (e) => e.status === 502)
    assert.equal(db.calls.some((c) => c[0] === 'trial_claim_release'), true, 'released on ' + code)
    assert.equal(stripe.calls.some((c) => c[0] === 'subscriptions.retrieve'), false, 'no retrieve needed on ' + code)
  }
})

test('R3-1 ambiguous failure where retrieve shows the unchanged Enthusiast plan releases the fresh claim', async () => {
  for (const code of [500, 408, 429, undefined]) {
    const stripe = makeStripe({
      subscriptions: [enthusiastFixture()],
      paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } },
      onSubUpdate: async () => { throw code ? stripeErr(code) : new Error('network timeout') }
    })
    const db = enthusiastDb()
    await assert.rejects(() => enthusiastTrial(stripe, db), (e) => e.status === 502)
    assert.equal(stripe.calls.some((c) => c[0] === 'subscriptions.retrieve'), true)
    assert.equal(db.calls.some((c) => c[0] === 'trial_claim_release'), true, 'released when unchanged ' + code)
    assert.equal(db.calls.some((c) => c[0] === 'apply_stripe_membership'), false)
  }
})

test('R3-1 ambiguous failure where retrieve shows the trial applied keeps the claim and succeeds', async () => {
  const liveEnd = TRIAL_END_UNIX
  const stripe = makeStripe({
    subscriptions: [enthusiastFixture()],
    paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } },
    onSubUpdate: async () => { throw stripeErr(503) },
    subscriptionById: {
      sub_enth_r1: {
        id: 'sub_enth_r1', customer: 'cus_enth_r1', status: 'trialing', trial_end: liveEnd,
        items: { data: [{ id: 'si_enth_r1', price: PRICES.trainer_beta_monthly, quantity: 1 }] },
        metadata: { trial_flow: '1', plan: 'trainer' }
      }
    }
  })
  const db = enthusiastDb()
  const res = await enthusiastTrial(stripe, db)
  assert.equal(res.status, 200)
  assert.equal(res.body.started, true)
  assert.equal(res.body.trial, true)
  assert.equal(res.body.membership, 'trainer')
  assert.equal(res.body.trial_ends_at, new Date(liveEnd * 1000).toISOString())
  assert.equal(db.calls.some((c) => c[0] === 'trial_claim_release'), false)
  const apply = db.calls.find((c) => c[0] === 'apply_stripe_membership')
  assert.ok(apply)
  assert.equal(apply[1].p_billing_status, 'trialing')
  assert.equal(apply[1].p_trial_ends_at, new Date(liveEnd * 1000).toISOString())
})

test('R3-1 ambiguous failure where retrieve fails keeps the claim and throws 502', async () => {
  const stripe = makeStripe({
    subscriptions: [],
    paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } },
    onSubUpdate: async () => { throw new Error('network timeout') }
  })
  stripe.subscriptions.list = async () => ({ data: [enthusiastFixture()] })
  stripe.subscriptions.retrieve = async () => { throw new Error('retrieve down') }
  const db = enthusiastDb()
  await assert.rejects(() => enthusiastTrial(stripe, db), (e) => e.status === 502)
  assert.equal(db.calls.some((c) => c[0] === 'trial_claim_record'), true)
  assert.equal(db.calls.some((c) => c[0] === 'trial_claim_release'), false)
  assert.equal(db.calls.some((c) => c[0] === 'apply_stripe_membership'), false)
})

test('R3-1 ambiguous failure where retrieve shows an unclear changed state keeps the claim', async () => {
  const stripe = makeStripe({
    subscriptions: [enthusiastFixture()],
    paymentMethods: { pm_card_r1: { id: 'pm_card_r1', card: { fingerprint: 'fp_r1' } } },
    onSubUpdate: async () => { throw stripeErr(500) },
    subscriptionById: {
      sub_enth_r1: {
        id: 'sub_enth_r1', customer: 'cus_enth_r1', status: 'active',
        items: { data: [{ id: 'si_enth_r1', price: PRICES.trainer_beta_monthly, quantity: 1 }] },
        metadata: {}
      }
    }
  })
  const db = enthusiastDb()
  await assert.rejects(() => enthusiastTrial(stripe, db), (e) => e.status === 502)
  assert.equal(db.calls.some((c) => c[0] === 'trial_claim_release'), false)
})

const CONFIRM_SESSION_ID = 'cs_test_trialconfirm001'

function trialConfirmSub(extra) {
  return Object.assign({
    id: 'sub_trial_confirm',
    customer: 'cus_001',
    status: 'trialing',
    trial_end: TRIAL_END_UNIX,
    current_period_end: TRIAL_END_UNIX,
    default_payment_method: 'pm_ok',
    items: { data: [{ id: 'si_1', price: PRICES.trainer_beta_monthly }] },
    metadata: { supabase_user_id: USER_ID, user_id: USER_ID, plan: 'trainer', tier: 'beta', trial_flow: '1' }
  }, extra || {})
}

function trialConfirmSession(extra) {
  return Object.assign({
    id: CONFIRM_SESSION_ID,
    status: 'complete',
    customer: 'cus_001',
    client_reference_id: USER_ID,
    subscription: 'sub_trial_confirm',
    setup_intent: 'seti_confirm',
    payment_status: 'no_payment_required',
    mode: 'subscription',
    metadata: { user_id: USER_ID, plan: 'trainer', trial_flow: '1' }
  }, extra || {})
}

function makeConfirmDb(overrides = {}) {
  const state = {
    profile: Object.assign({
      id: USER_ID,
      email: 'coach.jane@gmail.com',
      display_name: 'Jane Smith',
      membership: 'none',
      access_approved: true,
      banned_at: null,
      beta_locked: false,
      plan_ended_at: null,
      stripe_customer_id: 'cus_001',
      complimentary: false,
      stripe_subscription_id: null,
      billing_status: null,
      had_trainer_tier: false,
      trial_ends_at: null,
      trial_rejected_at: null
    }, overrides.profile || {})
  }
  const db = makeDb(overrides)
  db.state = state
  db.loadProfile = async (id) => {
    db.calls.push(['loadProfile', id])
    if (overrides.profile === null) return null
    return Object.assign({}, state.profile)
  }
  db.findProfile = async (customerId, userId) => {
    db.calls.push(['findProfile', customerId, userId])
    if (overrides.profile === null) return null
    return Object.assign({}, state.profile)
  }
  const baseRpc = db.rpc
  db.rpc = async (name, args) => {
    const result = await baseRpc(name, args)
    if (name === 'billing_write' && args && args.p_action === 'grant' && args.p_billing_status === 'trialing') {
      state.profile.membership = args.p_plan
      state.profile.billing_status = 'trialing'
      state.profile.trial_ends_at = args.p_trial_ends_at || TRIAL_END_ISO
      state.profile.stripe_subscription_id = args.p_subscription_id
      state.profile.stripe_customer_id = args.p_customer_id || state.profile.stripe_customer_id
    }
    if (name === 'billing_write' && args && args.p_action === 'grant' && args.p_billing_status !== 'trialing') {
      state.profile.membership = args.p_plan
      state.profile.billing_status = 'active'
      state.profile.stripe_subscription_id = args.p_subscription_id
    }
    if (name === 'trial_mark_rejected') {
      state.profile.trial_rejected_at = '2026-12-21T14:00:00.000Z'
    }
    if (name === 'apply_stripe_membership' && args && args.p_action === 'end') {
      state.profile.membership = 'none'
      state.profile.billing_status = 'canceled'
    }
    return result
  }
  return db
}

function confirmInput(stripe, db, body) {
  return {
    stripe,
    db,
    userId: USER_ID,
    body: body || { session_id: CONFIRM_SESSION_ID },
    log: function () {}
  }
}

test('confirmCheckoutSession rejects missing or invalid session_id with 400', async () => {
  const stripe = makeStripe()
  const db = makeConfirmDb()
  await assert.rejects(() => confirmCheckoutSession(confirmInput(stripe, db, {})), (e) => e.status === 400 && e.message === 'That checkout session is not valid.')
  await assert.rejects(() => confirmCheckoutSession(confirmInput(stripe, db, { session_id: 'not-a-session' })), (e) => e.status === 400 && e.message === 'That checkout session is not valid.')
  await assert.rejects(() => confirmCheckoutSession(confirmInput(stripe, db, { session_id: 'cs_test_' })), (e) => e.status === 400 && e.message === 'That checkout session is not valid.')
  assert.equal(publicMessage(new BillingError('That checkout session is not valid.', 400), 'Checkout could not be confirmed.'), 'That checkout session is not valid.')
  assert.equal(publicMessage(new Error('stripe raw detail'), 'Checkout could not be confirmed.'), 'Checkout could not be confirmed.')
})

test('confirmCheckoutSession returns 404 when Stripe reports resource_missing', async () => {
  const stripe = makeStripe({
    onSessionRetrieve: async () => {
      const err = new Error('No such checkout.session')
      err.code = 'resource_missing'
      throw err
    }
  })
  await assert.rejects(
    () => confirmCheckoutSession(confirmInput(stripe, makeConfirmDb())),
    (e) => e.status === 404 && e.message === 'That checkout session was not found.'
  )
  assert.equal(publicMessage(new BillingError('That checkout session was not found.', 404), 'Checkout could not be confirmed.'), 'That checkout session was not found.')
})

test('confirmCheckoutSession returns 403 for the wrong user or customer', async () => {
  const otherUser = '22222222-2222-4222-8222-222222222222'
  const stripeWrongUser = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession({ client_reference_id: otherUser, metadata: { user_id: otherUser, trial_flow: '1' } }) },
    subscriptionById: { sub_trial_confirm: trialConfirmSub() }
  })
  await assert.rejects(
    () => confirmCheckoutSession(confirmInput(stripeWrongUser, makeConfirmDb())),
    (e) => e.status === 403 && e.message === 'That checkout session does not belong to this account.'
  )

  const stripeWrongCustomer = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession({ customer: 'cus_other' }) },
    subscriptionById: { sub_trial_confirm: trialConfirmSub() }
  })
  await assert.rejects(
    () => confirmCheckoutSession(confirmInput(stripeWrongCustomer, makeConfirmDb())),
    (e) => e.status === 403 && e.message === 'That checkout session does not belong to this account.'
  )
  assert.equal(publicMessage(new BillingError('That checkout session does not belong to this account.', 403), 'Checkout could not be confirmed.'), 'That checkout session does not belong to this account.')
})

test('confirmCheckoutSession returns 400 when the Checkout Session is not a subscription', async () => {
  const stripe = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession({ mode: 'setup' }) },
    subscriptionById: { sub_trial_confirm: trialConfirmSub() }
  })
  await assert.rejects(
    () => confirmCheckoutSession(confirmInput(stripe, makeConfirmDb())),
    (e) => e.status === 400 && e.message === 'That checkout session is not a free trial.'
  )
  assert.equal(publicMessage(new BillingError('That checkout session is not a free trial.', 400), 'Checkout could not be confirmed.'), 'That checkout session is not a free trial.')
})

test('confirmCheckoutSession public messages cover expired sessions and signed-out callers', async () => {
  const expired = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession({ status: 'expired' }) },
    subscriptionById: { sub_trial_confirm: trialConfirmSub() }
  })
  await assert.rejects(
    () => confirmCheckoutSession(confirmInput(expired, makeConfirmDb())),
    (e) => e.status === 400 && e.message === 'That checkout session has expired.'
  )
  await assert.rejects(
    () => confirmCheckoutSession({ stripe: makeStripe(), db: makeConfirmDb(), userId: '', body: { session_id: CONFIRM_SESSION_ID }, log: function () {} }),
    (e) => e.status === 401 && e.message === 'Sign in first.'
  )
  assert.equal(publicMessage(new BillingError('That checkout session has expired.', 400), 'Checkout could not be confirmed.'), 'That checkout session has expired.')
  assert.equal(publicMessage(new BillingError('Sign in first.', 401), 'Checkout could not be confirmed.'), 'Sign in first.')
  const confirmSrc = fs.readFileSync(path.join(__dirname, '../supabase/functions/confirm-checkout-session/index.ts'), 'utf8')
  assert.match(confirmSrc, /publicMessage\(err, 'Checkout could not be confirmed\.'\)/)
})

test('confirmCheckoutSession returns pending while the Checkout Session is still open', async () => {
  const stripe = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession({ status: 'open', subscription: null }) }
  })
  const res = await confirmCheckoutSession(confirmInput(stripe, makeConfirmDb()))
  assert.deepEqual(res, { status: 200, body: { status: 'pending' } })
})

test('confirmCheckoutSession activates a completed trial and grants trialing', async () => {
  const sub = trialConfirmSub()
  const stripe = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession() },
    subscriptionById: { sub_trial_confirm: sub },
    paymentMethods: { pm_ok: { id: 'pm_ok', card: { fingerprint: 'fp_confirm' } } }
  })
  const db = makeConfirmDb()
  const res = await confirmCheckoutSession(confirmInput(stripe, db))
  assert.equal(res.status, 200)
  assert.equal(res.body.status, 'activated')
  assert.equal(res.body.membership, 'trainer')
  assert.equal(res.body.trial_ends_at, TRIAL_END_ISO)
  assert.equal(db.calls.some((c) => c[0] === 'trial_claim_record'), true)
  assert.equal(db.calls.some((c) => c[0] === 'billing_write'), true)
})

test('confirmCheckoutSession returns active when the trial already converted to paid', async () => {
  const sub = trialConfirmSub({ status: 'active', trial_end: null })
  const stripe = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession() },
    subscriptionById: { sub_trial_confirm: sub }
  })
  const db = makeConfirmDb({
    profile: { membership: 'trainer', billing_status: 'active', stripe_subscription_id: 'sub_trial_confirm' }
  })
  const res = await confirmCheckoutSession(confirmInput(stripe, db))
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { status: 'active', membership: 'trainer' })
})

test('confirmCheckoutSession returns rejected when a repeat email or card is refused', async () => {
  const sub = trialConfirmSub({ default_payment_method: null })
  const stripe = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession() },
    subscriptionById: { sub_trial_confirm: sub },
    setupIntents: { seti_confirm: { id: 'seti_confirm', payment_method: 'pm_dup' } },
    paymentMethods: { pm_dup: { id: 'pm_dup', card: { fingerprint: 'fp_already_used' } } }
  })
  const db = makeConfirmDb({ trialClaimRecord: { claimed: false, reason: 'card' } })
  const res = await confirmCheckoutSession(confirmInput(stripe, db))
  assert.equal(res.status, 200)
  assert.equal(res.body.status, 'rejected')
  assert.equal(res.body.code, 'trial_already_used')
  assert.equal(db.calls.some((c) => c[0] === 'trial_mark_rejected'), true)
  assert.equal(db.calls.some((c) => c[0] === 'billing_write'), false)
})

test('confirmCheckoutSession returns ended when the trial subscription was canceled', async () => {
  const sub = trialConfirmSub({ status: 'canceled' })
  const stripe = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession() },
    subscriptionById: { sub_trial_confirm: sub }
  })
  const db = makeConfirmDb({
    profile: { membership: 'none', billing_status: 'canceled', stripe_subscription_id: 'sub_trial_confirm' }
  })
  const res = await confirmCheckoutSession(confirmInput(stripe, db))
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { status: 'ended' })
})

test('confirmCheckoutSession webhook-then-confirm race still answers activated', async () => {
  const sub = trialConfirmSub()
  const stripe = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession() },
    subscriptionById: { sub_trial_confirm: sub },
    paymentMethods: { pm_ok: { id: 'pm_ok', card: { fingerprint: 'fp_race' } } }
  })
  const db = makeConfirmDb()
  const webhook = await handleWebhook({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    constructEvent: async () => ({
      id: 'evt_race_webhook_first',
      type: 'checkout.session.completed',
      data: { object: trialConfirmSession() }
    })
  })
  assert.equal(webhook.status, 200)
  assert.equal(db.state.profile.billing_status, 'trialing')
  const res = await confirmCheckoutSession(confirmInput(stripe, db))
  assert.equal(res.status, 200)
  assert.equal(res.body.status, 'activated')
  assert.equal(res.body.membership, 'trainer')
})

test('confirmCheckoutSession confirm-then-webhook race still answers activated', async () => {
  const sub = trialConfirmSub()
  const stripe = makeStripe({
    checkoutSessions: { [CONFIRM_SESSION_ID]: trialConfirmSession() },
    subscriptionById: { sub_trial_confirm: sub },
    paymentMethods: { pm_ok: { id: 'pm_ok', card: { fingerprint: 'fp_race2' } } }
  })
  const db = makeConfirmDb()
  const res = await confirmCheckoutSession(confirmInput(stripe, db))
  assert.equal(res.body.status, 'activated')
  const webhook = await handleWebhook({
    stripe,
    db,
    secretKey: 'sk_test_1',
    testMode: true,
    webhookSecret: 'whsec_1',
    rawBody: '{}',
    signature: 'sig',
    constructEvent: async () => ({
      id: 'evt_race_confirm_first',
      type: 'checkout.session.completed',
      data: { object: trialConfirmSession() }
    })
  })
  assert.equal(webhook.status, 200)
  assert.equal(db.state.profile.billing_status, 'trialing')
})

// Stripe refunds and disputes. No network and no live keys.
const assert = require('assert');
const path = require('path');

const shared = path.join(__dirname, '..', 'supabase/functions/_shared');
const USER = '44444444-4444-4444-8444-444444444444';
const TEST_KEY = 'sk_' + 'test_example';

function names(calls) {
  return calls.map(function (row) { return row[0]; });
}

function payer(extra) {
  return Object.assign({
    id: USER,
    complimentary: false,
    billing_status: 'active',
    stripe_subscription_id: 'sub_payer001',
    stripe_customer_id: 'cus_Existing1',
    email: 'payer@example.com',
    display_name: 'Ada',
    membership: 'trainer',
    beta_locked: true,
    plan_ended_at: null,
    cancel_at: null,
    deletion_started_at: null,
    plan_end_email_kind: null
  }, extra || {});
}

function dbMock(setup) {
  const calls = [];
  setup = setup || {};
  const profile = setup.profile === undefined ? payer() : setup.profile;
  const refunded = setup.refunded instanceof Set ? setup.refunded : new Set(setup.refunded || []);
  const duplicateCleanup = setup.duplicateCleanup instanceof Set ? setup.duplicateCleanup : new Set(setup.duplicateCleanup || []);
  return {
    calls: calls,
    refunded: refunded,
    duplicateCleanup: duplicateCleanup,
    findProfile: async function (customerId, userId) {
      calls.push(['findProfile', customerId, userId]);
      if (!profile) return null;
      return profile;
    },
    rpc: async function (name, args) {
      calls.push([name, args]);
      if (setup.failRpc === name) throw new Error(setup.failMessage || 'failed');
      if (name === 'stripe_event_claim') {
        if (setup.claim) return setup.claim;
        return setup.seen === true ? 'done' : 'claimed';
      }
      if (name === 'stripe_event_finish' || name === 'stripe_event_release') return null;
      if (name === 'stripe_event_begin') return setup.begin === false ? false : true;
      if (name === 'record_refunded_subscription') {
        if (args && args.p_subscription_id) {
          refunded.add(args.p_subscription_id);
          if (args.p_duplicate_cleanup === true) duplicateCleanup.add(args.p_subscription_id);
        }
        return true;
      }
      if (name === 'subscription_is_refunded') {
        return refunded.has(args && args.p_subscription_id);
      }
      if (name === 'subscription_is_duplicate_cleanup') {
        return duplicateCleanup.has(args && args.p_subscription_id);
      }
      if (name === 'subscription_refund_state') {
        const id = args && args.p_subscription_id;
        const recorded = refunded.has(id);
        return {
          recorded: recorded,
          duplicate_cleanup: duplicateCleanup.has(id),
          refund_completed: recorded
        };
      }
      if (name === 'billing_write') {
        if (args && refunded.has(args.p_subscription_id)) {
          return { applied: false, duplicate: false, refunded: true };
        }
        return { applied: true, duplicate: false };
      }
      if (name === 'apply_stripe_membership') {
        return {
          applied: true,
          newly_ended: true,
          membership: profile && profile.complimentary ? profile.membership : 'none',
          billing_status: 'canceled',
          beta_locked: profile && profile.beta_locked === true,
          complimentary: !!(profile && profile.complimentary),
          plan_ended_at: '2026-12-20T00:00:00.000Z'
        };
      }
      if (name === 'clear_personal_beta_lock') return true;
      if (name === 'set_subscription_cancel') return null;
      if (name === 'claim_plan_end_email') return { kind: args && args.p_kind, claimed: true };
      return { applied: true };
    }
  };
}

function stripeMock(setup) {
  const calls = [];
  setup = setup || {};
  const status = { value: setup.status || 'active' };
  return {
    calls: calls,
    status: status,
    prices: {
      retrieve: async function (id) {
        calls.push(['prices.retrieve', id]);
        return { id: id, lookup_key: 'trainer_beta_monthly' };
      }
    },
    charges: {
      retrieve: async function (id) {
        calls.push(['charges.retrieve', id]);
        return setup.charge || {
          id: id,
          customer: 'cus_Existing1',
          amount: 1999,
          amount_refunded: 1999,
          refunded: true,
          payment_intent: 'pi_payer001',
          metadata: { supabase_user_id: USER }
        };
      }
    },
    invoicePayments: {
      list: async function (params) {
        calls.push(['invoicePayments.list', params]);
        if (params && params.payment && params.payment.type === 'charge') {
          throw new Error('unsupported invoice payment filter');
        }
        if (setup.invoiceId === null) return { data: [] };
        return { data: [{ invoice: setup.invoiceId || 'in_payer001', payment: params.payment }] };
      }
    },
    invoices: {
      retrieve: async function (id) {
        calls.push(['invoices.retrieve', id]);
        return {
          id: id,
          customer: 'cus_Existing1',
          parent: { subscription_details: { subscription: setup.subscriptionId || 'sub_payer001' } }
        };
      }
    },
    subscriptions: {
      retrieve: async function (id) {
        calls.push(['subscriptions.retrieve', id]);
        if (setup.retrieveError && (!setup.retrieveErrorId || setup.retrieveErrorId === id)) {
          const err = new Error('stripe retrieve failed');
          err.statusCode = 500;
          throw err;
        }
        if (setup.missing) {
          const err = new Error('No such subscription');
          err.code = 'resource_missing';
          err.statusCode = 404;
          throw err;
        }
        const created = setup.created && setup.created[id] != null
          ? setup.created[id]
          : (id === 'sub_duplicate' ? 200 : 100);
        return { id: id, status: status.value, created: created };
      },
      cancel: async function (id, params, opts) {
        calls.push(['subscriptions.cancel', id, params, opts]);
        if (setup.cancelError) {
          const err = new Error('cancel failed');
          err.statusCode = 500;
          throw err;
        }
        status.value = 'canceled';
        return { id: id, status: 'canceled' };
      }
    }
  };
}

async function post(webhook, stripe, db, event) {
  return webhook.handleWebhook({
    stripe: stripe,
    secretKey: TEST_KEY,
    testMode: 'true',
    webhookSecret: 'whsec_' + 'example',
    rawBody: '{}',
    signature: 'good',
    constructEvent: function () { return event; },
    db: db
  });
}

function refundEvent(id, charge) {
  return {
    id: id,
    type: 'charge.refunded',
    data: { object: charge }
  };
}

function disputeEvent(id, type, chargeId) {
  return {
    id: id,
    type: type,
    data: { object: { id: 'dp_payer001', charge: chargeId || 'ch_payer001' } }
  };
}

function fullCharge(extra) {
  return Object.assign({
    id: 'ch_payer001',
    customer: 'cus_Existing1',
    amount: 1999,
    amount_refunded: 1999,
    refunded: true,
    payment_intent: 'pi_payer001',
    metadata: { supabase_user_id: USER }
  }, extra || {});
}

async function main() {
  const webhook = await import(path.join(shared, 'billing-webhook.mjs'));

  const fullDb = dbMock();
  const fullStripe = stripeMock();
  const fullLogs = [];
  const full = await webhook.handleWebhook({
    stripe: fullStripe,
    secretKey: TEST_KEY,
    testMode: 'true',
    webhookSecret: 'whsec_' + 'example',
    rawBody: '{}',
    signature: 'good',
    log: function (fields) { fullLogs.push(fields); },
    constructEvent: function () { return refundEvent('evt_full_refund', fullCharge()); },
    db: fullDb
  });
  assert.strictEqual(full.status, 200);
  const canceled = fullStripe.calls.filter(function (row) { return row[0] === 'subscriptions.cancel'; })[0];
  assert.strictEqual(canceled[1], 'sub_payer001');
  assert.deepStrictEqual(canceled[2], { prorate: false, invoice_now: false });
  const ended = fullDb.calls.filter(function (row) { return row[0] === 'apply_stripe_membership'; })[0][1];
  assert.strictEqual(ended.p_action, 'end');
  assert.strictEqual(ended.p_billing_status, 'canceled');
  assert.strictEqual(ended.p_subscription_id, 'sub_payer001');
  assert.strictEqual(ended.p_period_end, null);
  assert.strictEqual(fullDb.calls.filter(function (row) { return row[0] === 'clear_personal_beta_lock'; })[0][1].p_profile, USER);
  const recordedAt = names(fullDb.calls).indexOf('record_refunded_subscription');
  const endedAt = names(fullDb.calls).indexOf('apply_stripe_membership');
  const cancelAt = names(fullStripe.calls).indexOf('subscriptions.cancel');
  assert.ok(recordedAt !== -1 && endedAt !== -1 && recordedAt < endedAt);
  assert.ok(cancelAt !== -1);
  assert.ok(fullDb.calls.findIndex(function (row) { return row[0] === 'apply_stripe_membership'; }) < fullDb.calls.length);
  assert.ok(names(fullDb.calls).indexOf('claim_plan_end_email') === -1);
  assert.ok(!fullLogs.some(function (row) {
    return String(row.result || '').indexOf('email') !== -1;
  }));

  const amountDb = dbMock();
  const amountStripe = stripeMock();
  const byAmount = await post(webhook, amountStripe, amountDb, refundEvent('evt_full_amount', fullCharge({
    refunded: false,
    amount: 1999,
    amount_refunded: 1999
  })));
  assert.strictEqual(byAmount.status, 200);
  assert.ok(names(amountStripe.calls).indexOf('subscriptions.cancel') !== -1);
  assert.ok(names(amountDb.calls).indexOf('clear_personal_beta_lock') !== -1);

  const partialDb = dbMock();
  const partialStripe = stripeMock();
  const partial = await post(webhook, partialStripe, partialDb, refundEvent('evt_partial', fullCharge({
    refunded: false,
    amount: 1999,
    amount_refunded: 500
  })));
  assert.strictEqual(partial.status, 200);
  assert.ok(names(partialStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(partialDb.calls).indexOf('apply_stripe_membership') === -1);
  assert.ok(names(partialDb.calls).indexOf('clear_personal_beta_lock') === -1);
  assert.ok(names(partialDb.calls).indexOf('stripe_event_claim') !== -1);
  assert.ok(names(partialDb.calls).indexOf('stripe_event_finish') !== -1);

  const dupCharge = fullCharge({
    refunds: { data: [{ id: 're_dup', metadata: { duplicate_cleanup: 'true' } }] }
  });
  const dupDb = dbMock({ profile: payer({ stripe_subscription_id: 'sub_kept001' }) });
  const dupStripe = stripeMock({ subscriptionId: 'sub_duplicate' });
  const dup = await post(webhook, dupStripe, dupDb, refundEvent('evt_dup_refund', dupCharge));
  assert.strictEqual(dup.status, 200);
  assert.ok(names(dupStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(dupDb.calls).indexOf('apply_stripe_membership') === -1);
  assert.ok(names(dupDb.calls).indexOf('clear_personal_beta_lock') === -1);
  assert.ok(dupDb.calls.some(function (row) {
    return row[0] === 'record_refunded_subscription'
      && row[1].p_subscription_id === 'sub_duplicate'
      && row[1].p_duplicate_cleanup === true;
  }));

  const keptCancel = [];
  const keptStripe = stripeMock({ subscriptionId: 'sub_duplicate' });
  keptStripe.subscriptions.cancel = async function (id) {
    keptCancel.push(id);
    return { id: id, status: 'canceled' };
  };
  const keptDb = dbMock({ profile: payer({ stripe_subscription_id: 'sub_kept001' }) });
  await post(webhook, keptStripe, keptDb, refundEvent('evt_dup_kept', dupCharge));
  assert.deepStrictEqual(keptCancel, []);

  const compDb = dbMock({
    profile: payer({
      complimentary: true,
      membership: 'master_trainer',
      stripe_subscription_id: 'sub_payer001'
    })
  });
  const compStripe = stripeMock();
  const comp = await post(webhook, compStripe, compDb, refundEvent('evt_comp_refund', fullCharge()));
  assert.strictEqual(comp.status, 200);
  assert.ok(names(compStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(compDb.calls).indexOf('apply_stripe_membership') === -1);
  assert.ok(names(compDb.calls).indexOf('clear_personal_beta_lock') === -1);

  const alreadyStripe = stripeMock({ status: 'canceled' });
  const alreadyDb = dbMock({
    profile: payer({
      billing_status: 'canceled',
      membership: 'none',
      beta_locked: false,
      plan_ended_at: '2026-12-20T00:00:00.000Z'
    })
  });
  const already = await post(webhook, alreadyStripe, alreadyDb, refundEvent('evt_already_canceled', fullCharge()));
  assert.strictEqual(already.status, 200);
  assert.ok(names(alreadyStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(alreadyDb.calls).indexOf('apply_stripe_membership') !== -1);
  assert.ok(names(alreadyDb.calls).indexOf('clear_personal_beta_lock') !== -1);

  const missingStripe = stripeMock({ missing: true });
  const missingDb = dbMock();
  const missing = await post(webhook, missingStripe, missingDb, refundEvent('evt_missing_sub', fullCharge()));
  assert.strictEqual(missing.status, 200);
  assert.ok(names(missingDb.calls).indexOf('apply_stripe_membership') !== -1);

  const disputeDb = dbMock();
  const disputeStripe = stripeMock();
  const disputed = await post(webhook, disputeStripe, disputeDb, disputeEvent('evt_dispute_created', 'charge.dispute.created'));
  assert.strictEqual(disputed.status, 200);
  assert.ok(names(disputeStripe.calls).indexOf('charges.retrieve') !== -1);
  assert.ok(names(disputeStripe.calls).indexOf('subscriptions.cancel') !== -1);
  assert.ok(names(disputeDb.calls).indexOf('apply_stripe_membership') !== -1);
  assert.ok(names(disputeDb.calls).indexOf('clear_personal_beta_lock') !== -1);
  assert.ok(names(disputeDb.calls).indexOf('claim_plan_end_email') === -1);

  const withdrawnDb = dbMock({
    profile: payer({
      billing_status: 'canceled',
      membership: 'none',
      beta_locked: false
    })
  });
  const withdrawnStripe = stripeMock({ status: 'canceled' });
  const withdrawn = await post(
    webhook,
    withdrawnStripe,
    withdrawnDb,
    disputeEvent('evt_dispute_withdrawn', 'charge.dispute.funds_withdrawn')
  );
  assert.strictEqual(withdrawn.status, 200);
  assert.ok(names(withdrawnStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(withdrawnDb.calls).indexOf('clear_personal_beta_lock') !== -1);

  const replayDb = dbMock({ seen: true });
  const replayStripe = stripeMock();
  const replay = await post(webhook, replayStripe, replayDb, refundEvent('evt_full_refund', fullCharge()));
  assert.strictEqual(replay.status, 200);
  assert.deepStrictEqual(replay.body, { received: true });
  assert.ok(names(replayStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(replayDb.calls).indexOf('apply_stripe_membership') === -1);
  assert.ok(names(replayDb.calls).indexOf('clear_personal_beta_lock') === -1);

  const replayDisputeDb = dbMock({ seen: true });
  const replayDisputeStripe = stripeMock();
  const replayDispute = await post(
    webhook,
    replayDisputeStripe,
    replayDisputeDb,
    disputeEvent('evt_dispute_created', 'charge.dispute.created')
  );
  assert.strictEqual(replayDispute.status, 200);
  assert.ok(names(replayDisputeStripe.calls).indexOf('charges.retrieve') === -1);

  const invoiceChargeDb = dbMock();
  const invoiceChargeStripe = stripeMock();
  const invoiceCharge = await post(webhook, invoiceChargeStripe, invoiceChargeDb, refundEvent('evt_invoice_field', fullCharge({
    invoice: 'in_legacy001',
    payment_intent: null
  })));
  assert.strictEqual(invoiceCharge.status, 200);
  assert.strictEqual(invoiceChargeStripe.calls.filter(function (row) { return row[0] === 'invoices.retrieve'; })[0][1], 'in_legacy001');

  const lookupDb = dbMock();
  const lookupStripe = stripeMock();
  const lookup = await post(webhook, lookupStripe, lookupDb, refundEvent('evt_pi_lookup', fullCharge({ invoice: null })));
  assert.strictEqual(lookup.status, 200);
  const paymentLookups = lookupStripe.calls.filter(function (row) { return row[0] === 'invoicePayments.list'; });
  assert.ok(paymentLookups.length >= 1);
  paymentLookups.forEach(function (row) {
    assert.strictEqual(row[1].payment.type, 'payment_intent');
    assert.strictEqual(row[1].payment.payment_intent, 'pi_payer001');
    assert.strictEqual(row[1].payment.charge, undefined);
  });

  const staleRefunded = new Set(['sub_payer001']);
  const stalePaidDb = dbMock({
    refunded: staleRefunded,
    profile: payer({
      billing_status: 'canceled',
      membership: 'none',
      beta_locked: false,
      plan_ended_at: '2026-12-20T00:00:00.000Z'
    })
  });
  const stalePaid = await post(webhook, stripeMock({ status: 'canceled' }), stalePaidDb, {
    id: 'evt_stale_paid',
    type: 'invoice.paid',
    data: {
      object: {
        id: 'in_stale',
        customer: 'cus_Existing1',
        total: 1999,
        parent: { subscription_details: { subscription: 'sub_payer001', metadata: { supabase_user_id: USER, lock_eligible: 'true' } } },
        lines: {
          data: [{
            type: 'subscription',
            amount: 1999,
            proration: false,
            period: { end: Date.parse('2027-04-01T00:00:00.000Z') / 1000 },
            pricing: { price_details: { price: { id: 'price_1', lookup_key: 'trainer_beta_monthly' } } }
          }]
        }
      }
    }
  });
  assert.strictEqual(stalePaid.status, 200);
  assert.ok(names(stalePaidDb.calls).indexOf('billing_write') === -1);

  const staleUpdatedDb = dbMock({
    refunded: staleRefunded,
    profile: payer({
      billing_status: 'canceled',
      membership: 'none',
      beta_locked: false
    })
  });
  const staleUpdatedStripe = stripeMock({ status: 'active' });
  staleUpdatedStripe.prices = {
    retrieve: async function (id) {
      staleUpdatedStripe.calls.push(['prices.retrieve', id]);
      return { id: id, lookup_key: 'trainer_beta_monthly' };
    }
  };
  const staleUpdated = await post(webhook, staleUpdatedStripe, staleUpdatedDb, {
    id: 'evt_stale_updated',
    type: 'customer.subscription.updated',
    data: {
      object: {
        id: 'sub_payer001',
        customer: 'cus_Existing1',
        status: 'active',
        metadata: { supabase_user_id: USER },
        items: { data: [{ price: { id: 'price_1', lookup_key: 'trainer_beta_monthly' }, current_period_end: 1798329600 }] }
      }
    }
  });
  assert.strictEqual(staleUpdated.status, 200);
  assert.ok(names(staleUpdatedDb.calls).indexOf('billing_write') === -1);

  const rejoinDb = dbMock({
    refunded: staleRefunded,
    profile: payer({
      billing_status: 'canceled',
      membership: 'none',
      beta_locked: false,
      stripe_subscription_id: 'sub_payer001'
    })
  });
  const rejoin = await post(webhook, stripeMock(), rejoinDb, {
    id: 'evt_rejoin_paid',
    type: 'invoice.paid',
    data: {
      object: {
        id: 'in_rejoin',
        customer: 'cus_Existing1',
        total: 1999,
        parent: { subscription_details: { subscription: 'sub_newpayer1', metadata: { supabase_user_id: USER, lock_eligible: 'true' } } },
        lines: {
          data: [{
            type: 'subscription',
            amount: 1999,
            proration: false,
            period: { end: Date.parse('2027-04-01T00:00:00.000Z') / 1000 },
            pricing: { price_details: { price: { id: 'price_1', lookup_key: 'trainer_beta_monthly' } } }
          }]
        }
      }
    }
  });
  assert.strictEqual(rejoin.status, 200);
  const rejoinWrite = rejoinDb.calls.filter(function (row) { return row[0] === 'billing_write'; })[0][1];
  assert.strictEqual(rejoinWrite.p_subscription_id, 'sub_newpayer1');
  assert.strictEqual(rejoinWrite.p_action, 'grant');

  const earlierDb = dbMock({
    profile: payer({
      stripe_subscription_id: 'sub_newpayer1',
      billing_status: 'active',
      membership: 'trainer',
      beta_locked: true
    })
  });
  const earlierStripe = stripeMock({
    subscriptionId: 'sub_oldpayer1',
    created: { sub_oldpayer1: 50, sub_newpayer1: 150 }
  });
  const earlier = await post(webhook, earlierStripe, earlierDb, refundEvent('evt_earlier_refund', fullCharge()));
  assert.strictEqual(earlier.status, 200);
  assert.ok(names(earlierDb.calls).indexOf('clear_personal_beta_lock') !== -1);
  assert.ok(names(earlierDb.calls).indexOf('record_refunded_subscription') !== -1);
  assert.strictEqual(earlierDb.calls.filter(function (row) { return row[0] === 'record_refunded_subscription'; })[0][1].p_subscription_id, 'sub_oldpayer1');
  assert.ok(names(earlierStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(earlierDb.calls).indexOf('apply_stripe_membership') === -1);

  const deletedDb = dbMock({
    refunded: new Set(['sub_payer001']),
    profile: payer({ cancel_at: '2027-01-01T00:00:00.000Z' })
  });
  const deletedLogs = [];
  const deleted = await webhook.handleWebhook({
    stripe: stripeMock({ status: 'canceled' }),
    secretKey: TEST_KEY,
    testMode: 'true',
    webhookSecret: 'whsec_' + 'example',
    rawBody: '{}',
    signature: 'good',
    log: function (fields) { deletedLogs.push(fields); },
    constructEvent: function () {
      return {
        id: 'evt_refund_deleted',
        type: 'customer.subscription.deleted',
        data: {
          object: {
            id: 'sub_payer001',
            customer: 'cus_Existing1',
            status: 'canceled',
            cancel_at: Date.parse('2027-01-01T00:00:00.000Z') / 1000,
            metadata: { user_id: USER }
          }
        }
      };
    },
    db: deletedDb
  });
  assert.strictEqual(deleted.status, 200);
  assert.ok(names(deletedDb.calls).indexOf('apply_stripe_membership') !== -1);
  assert.ok(names(deletedDb.calls).indexOf('claim_plan_end_email') === -1);
  assert.ok(!deletedLogs.some(function (row) {
    return String(row.result || '').indexOf('email') !== -1;
  }));

  const endedKeptDb = dbMock({
    refunded: new Set(['sub_duplicate']),
    duplicateCleanup: new Set(['sub_duplicate']),
    profile: payer({
      stripe_subscription_id: 'sub_kept001',
      billing_status: 'canceled',
      membership: 'none',
      beta_locked: true
    })
  });
  const endedKeptPaid = await post(webhook, stripeMock(), endedKeptDb, {
    id: 'evt_dup_stale_paid',
    type: 'invoice.paid',
    data: {
      object: {
        id: 'in_dup_stale',
        customer: 'cus_Existing1',
        total: 1999,
        parent: { subscription_details: { subscription: 'sub_duplicate', metadata: { supabase_user_id: USER } } },
        lines: {
          data: [{
            type: 'subscription',
            amount: 1999,
            proration: false,
            period: { end: Date.parse('2027-04-01T00:00:00.000Z') / 1000 },
            pricing: { price_details: { price: { id: 'price_1', lookup_key: 'trainer_beta_monthly' } } }
          }]
        }
      }
    }
  });
  assert.strictEqual(endedKeptPaid.status, 200);
  assert.ok(names(endedKeptDb.calls).indexOf('billing_write') === -1);

  const delayedDb = dbMock({
    duplicateCleanup: new Set(['sub_duplicate']),
    refunded: new Set(['sub_duplicate']),
    profile: payer({
      stripe_subscription_id: 'sub_rejoin001',
      billing_status: 'active',
      membership: 'trainer',
      beta_locked: true
    })
  });
  const delayedStripe = stripeMock({
    subscriptionId: 'sub_duplicate',
    created: { sub_duplicate: 200, sub_rejoin001: 400 }
  });
  const delayed = await post(webhook, delayedStripe, delayedDb, refundEvent('evt_delayed_dup', fullCharge()));
  assert.strictEqual(delayed.status, 200);
  assert.ok(names(delayedDb.calls).indexOf('clear_personal_beta_lock') === -1);
  assert.ok(names(delayedStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(delayedDb.calls).indexOf('apply_stripe_membership') === -1);

  const retrieveDb = dbMock({
    profile: payer({
      stripe_subscription_id: 'sub_kept001',
      billing_status: 'active',
      membership: 'trainer',
      beta_locked: true
    })
  });
  const retrieveStripe = stripeMock({
    subscriptionId: 'sub_duplicate',
    retrieveError: true,
    retrieveErrorId: 'sub_duplicate'
  });
  await assert.rejects(function () {
    return post(webhook, retrieveStripe, retrieveDb, refundEvent('evt_retrieve_fail', fullCharge()));
  });
  assert.ok(names(retrieveDb.calls).indexOf('clear_personal_beta_lock') === -1);
  assert.ok(names(retrieveDb.calls).indexOf('stripe_event_finish') === -1);
  assert.ok(names(retrieveDb.calls).indexOf('stripe_event_release') !== -1);

  const unrecordedDb = dbMock({
    profile: payer({
      stripe_subscription_id: 'sub_kept001',
      billing_status: 'active',
      membership: 'trainer',
      beta_locked: true
    })
  });
  const unrecordedStripe = stripeMock({
    subscriptionId: 'sub_duplicate',
    created: { sub_duplicate: 200, sub_kept001: 100 }
  });
  const unrecorded = await post(webhook, unrecordedStripe, unrecordedDb, refundEvent('evt_unrecorded_dup', fullCharge()));
  assert.strictEqual(unrecorded.status, 200);
  assert.ok(names(unrecordedDb.calls).indexOf('clear_personal_beta_lock') === -1);
  assert.ok(names(unrecordedStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(unrecordedDb.calls).indexOf('apply_stripe_membership') === -1);
  assert.ok(unrecordedDb.calls.some(function (row) {
    return row[0] === 'record_refunded_subscription'
      && row[1].p_subscription_id === 'sub_duplicate'
      && row[1].p_duplicate_cleanup === true;
  }));

  const unrecordedDisputeDb = dbMock({
    profile: payer({
      stripe_subscription_id: 'sub_kept001',
      billing_status: 'active',
      membership: 'trainer',
      beta_locked: true
    })
  });
  const unrecordedDisputeStripe = stripeMock({
    subscriptionId: 'sub_duplicate',
    created: { sub_duplicate: 200, sub_kept001: 100 }
  });
  const unrecordedDispute = await post(
    webhook,
    unrecordedDisputeStripe,
    unrecordedDisputeDb,
    disputeEvent('evt_unrecorded_dup_dispute', 'charge.dispute.created')
  );
  assert.strictEqual(unrecordedDispute.status, 200);
  assert.ok(names(unrecordedDisputeDb.calls).indexOf('clear_personal_beta_lock') === -1);
  assert.ok(unrecordedDisputeDb.calls.some(function (row) {
    return row[0] === 'record_refunded_subscription' && row[1].p_duplicate_cleanup === true;
  }));

  console.log('stripe refunds ok');
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});

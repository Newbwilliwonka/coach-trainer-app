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
  return {
    calls: calls,
    eventSeen: async function (id) {
      calls.push(['eventSeen', id]);
      return setup.seen === true;
    },
    findProfile: async function (customerId, userId) {
      calls.push(['findProfile', customerId, userId]);
      if (!profile) return null;
      return profile;
    },
    rpc: async function (name, args) {
      calls.push([name, args]);
      if (setup.failRpc === name) throw new Error(setup.failMessage || 'failed');
      if (name === 'stripe_event_begin') return setup.begin === false ? false : true;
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
        if (setup.missing) {
          const err = new Error('No such subscription');
          err.code = 'resource_missing';
          err.statusCode = 404;
          throw err;
        }
        return { id: id, status: status.value };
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
  assert.ok(names(partialDb.calls).indexOf('stripe_event_begin') !== -1);

  const dupDb = dbMock({ profile: payer({ stripe_subscription_id: 'sub_kept001' }) });
  const dupStripe = stripeMock({ subscriptionId: 'sub_duplicate' });
  const dup = await post(webhook, dupStripe, dupDb, refundEvent('evt_dup_refund', fullCharge()));
  assert.strictEqual(dup.status, 200);
  assert.ok(names(dupStripe.calls).indexOf('subscriptions.cancel') === -1);
  assert.ok(names(dupDb.calls).indexOf('apply_stripe_membership') === -1);
  assert.ok(names(dupDb.calls).indexOf('clear_personal_beta_lock') === -1);

  const keptCancel = [];
  const keptStripe = stripeMock({ subscriptionId: 'sub_duplicate' });
  keptStripe.subscriptions.cancel = async function (id) {
    keptCancel.push(id);
    return { id: id, status: 'canceled' };
  };
  const keptDb = dbMock({ profile: payer({ stripe_subscription_id: 'sub_kept001' }) });
  await post(webhook, keptStripe, keptDb, refundEvent('evt_dup_kept', fullCharge()));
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

  console.log('stripe refunds ok');
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});

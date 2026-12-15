// Payment-failed email, plan-ended email, and the delete guard.
// No network, no live keys, no live database.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const shared = path.join(root, 'supabase/functions/_shared');
const USER = '44444444-4444-4444-8444-444444444444';
const TEST_KEY = 'sk_' + 'test_example';
const RESEND = 're_' + 'test_example';
const ENDED = '2026-12-15T12:00:00.000Z';
const LINK = 'https://coachtrainerapp.com/#/subscriptions';
const BETA = 'If you renew within the grace period, you also keep your Beta rate.';

const PAYMENT_BODY = [
  'Hi Ada,',
  '',
  'Your subscription payment did not go through on Coach Trainer App, so your Trainer plan has ended.',
  '',
  "We'll keep your clients, workouts and history until December 29, 2026 (UTC). If you'd like to renew your plan before the end of this grace period, you can click here:",
  LINK,
  '',
  "If you don't renew by then, that data will be deleted.",
  '',
  'Thank you,',
  'Coach Trainer App'
].join('\n');

const PAYMENT_BETA = [
  'Hi Ada,',
  '',
  'Your subscription payment did not go through on Coach Trainer App, so your Trainer plan has ended.',
  '',
  "We'll keep your clients, workouts and history until December 29, 2026 (UTC). If you'd like to renew your plan before the end of this grace period, you can click here:",
  LINK,
  '',
  BETA,
  "If you don't renew by then, that data will be deleted.",
  '',
  'Thank you,',
  'Coach Trainer App'
].join('\n');

const PLAN_BODY = [
  'Hi there,',
  '',
  'Your paid time on Coach Trainer App has run out, so your Master Trainer plan has ended.',
  '',
  "We'll keep your clients, workouts and history until December 29, 2026 (UTC). If you'd like to renew your plan before then, you can click here:",
  LINK,
  '',
  "If you don't renew by then, that data will be deleted.",
  '',
  'Thank you,',
  'Coach Trainer App'
].join('\n');

const PLAN_BETA = [
  'Hi Ada,',
  '',
  'Your paid time on Coach Trainer App has run out, so your Enthusiast plan has ended.',
  '',
  "We'll keep your clients, workouts and history until December 29, 2026 (UTC). If you'd like to renew your plan before then, you can click here:",
  LINK,
  '',
  BETA,
  "If you don't renew by then, that data will be deleted.",
  '',
  'Thank you,',
  'Coach Trainer App'
].join('\n');

function profile(extra) {
  return Object.assign({
    id: USER,
    complimentary: false,
    billing_status: 'active',
    stripe_subscription_id: 'sub_payer001',
    stripe_customer_id: 'cus_Existing1',
    email: 'ada@example.com',
    display_name: 'Ada Lee',
    membership: 'trainer',
    beta_locked: false,
    plan_ended_at: null,
    cancel_at: null,
    deletion_started_at: null
  }, extra || {});
}

function endedWrite(extra) {
  return Object.assign({
    applied: true,
    newly_ended: true,
    membership: 'none',
    plan_ended_at: ENDED,
    complimentary: false,
    beta_locked: false
  }, extra || {});
}

function dbMock(row, write) {
  const calls = [];
  return {
    calls: calls,
    eventSeen: async function (id) {
      calls.push(['eventSeen', id]);
      return false;
    },
    findProfile: async function (customerId) {
      calls.push(['findProfile', customerId]);
      return row;
    },
    rpc: async function (name, args) {
      calls.push([name, args]);
      if (name === 'stripe_event_begin') return true;
      if (typeof write === 'function') return write(name, args);
      if (name === 'apply_stripe_membership' || name === 'billing_write') return endedWrite();
      return { applied: true };
    }
  };
}

function stripeMock(status) {
  const calls = [];
  return {
    calls: calls,
    subscriptions: {
      retrieve: async function (id) {
        calls.push(['subscriptions.retrieve', id]);
        return { id: id, status: status || 'past_due' };
      },
      cancel: async function (id, params, opts) {
        calls.push(['subscriptions.cancel', id, params, opts]);
        return { id: id, status: 'canceled' };
      }
    }
  };
}

function fetchMock(mode) {
  const calls = [];
  return {
    calls: calls,
    fetch: async function (url, opts) {
      calls.push({ url: url, opts: opts });
      if (mode === 'throw') throw new Error('connect failed for ada@example.com Ada Lee');
      return {
        ok: mode !== 'fail',
        status: mode === 'fail' ? 500 : 200,
        text: async function () { return '{"id":"email_1","to":"ada@example.com"}'; }
      };
    }
  };
}

function renewalInvoice(extra) {
  return Object.assign({
    id: 'in_fail_cycle',
    customer: 'cus_Existing1',
    billing_reason: 'subscription_cycle',
    parent: { subscription_details: { subscription: 'sub_payer001', metadata: { user_id: USER } } },
    lines: { data: [] }
  }, extra || {});
}

function event(id, type, object) {
  return { id: id, type: type, data: { object: object } };
}

function mailOf(net) {
  assert.ok(net.calls.length >= 1);
  const call = net.calls[net.calls.length - 1];
  return {
    url: call.url,
    headers: call.opts.headers,
    body: JSON.parse(call.opts.body)
  };
}

function privateLogs(logs) {
  const dump = JSON.stringify(logs);
  assert.strictEqual(dump.indexOf('ada@example.com'), -1);
  assert.strictEqual(dump.indexOf('Ada'), -1);
  assert.strictEqual(dump.indexOf(RESEND), -1);
  assert.strictEqual(dump.indexOf('Bearer'), -1);
}

async function main() {
  const email = await import(path.join(shared, 'plan-end-email.mjs'));
  const webhook = await import(path.join(shared, 'billing-webhook.mjs'));

  assert.strictEqual(email.firstNameOf('Ada Lee'), 'Ada');
  assert.strictEqual(email.firstNameOf('  Mary Ann '), 'Mary');
  assert.strictEqual(email.firstNameOf(''), 'there');
  assert.strictEqual(email.firstNameOf(null), 'there');
  assert.strictEqual(email.planLabel('trainer'), 'Trainer');
  assert.strictEqual(email.planLabel('master_trainer'), 'Master Trainer');
  assert.strictEqual(email.planLabel('Master Trainer'), 'Master Trainer');
  assert.strictEqual(email.planLabel('none'), '');
  assert.strictEqual(email.holdUntilLabel(ENDED), 'December 29, 2026 (UTC)');
  assert.strictEqual(email.holdUntilLabel('2026-01-20T00:00:00.000Z'), 'February 3, 2026 (UTC)');
  assert.strictEqual(email.idempotencyKey('payment-failed', USER, ENDED), 'payment-failed/' + USER + '/' + ENDED);
  assert.strictEqual(email.idempotencyKey('plan-ended', USER, ENDED), 'plan-ended/' + USER + '/' + ENDED);
  assert.strictEqual(email.paymentFailedText({
    firstName: 'Ada',
    planName: 'Trainer',
    holdUntil: 'December 29, 2026 (UTC)',
    link: LINK,
    beta: false
  }), PAYMENT_BODY);
  assert.strictEqual(email.paymentFailedText({
    firstName: 'Ada',
    planName: 'Trainer',
    holdUntil: 'December 29, 2026 (UTC)',
    link: LINK,
    beta: true
  }), PAYMENT_BETA);
  assert.strictEqual(email.planEndedText({
    firstName: 'there',
    planName: 'Master Trainer',
    holdUntil: 'December 29, 2026 (UTC)',
    link: LINK,
    beta: false
  }), PLAN_BODY);
  assert.strictEqual(email.planEndedText({
    firstName: 'Ada',
    planName: 'Enthusiast',
    holdUntil: 'December 29, 2026 (UTC)',
    link: LINK,
    beta: true
  }), PLAN_BETA);
  assert.strictEqual(email.FROM, 'Coach Trainer App <noreply@mail.coachtrainerapp.com>');
  assert.strictEqual(email.PAYMENT_FAILED_SUBJECT, 'Your Coach Trainer App payment failed');
  assert.strictEqual(email.PLAN_ENDED_SUBJECT, 'Your Coach Trainer App plan ended');

  async function run(evt, options) {
    const logs = [];
    const db = options.db;
    const stripe = options.stripe || stripeMock('past_due');
    const net = options.net || fetchMock();
    const sent = options.sent || new Set();
    let wrote = false;
    const rpc = db.rpc;
    db.rpc = async function (name, args) {
      if (name === 'apply_stripe_membership' || name === 'billing_write') wrote = true;
      return rpc(name, args);
    };
    const fetchImpl = net.fetch;
    net.fetch = async function (url, opts) {
      assert.strictEqual(wrote, true, 'email waited until the plan write');
      return fetchImpl(url, opts);
    };
    const result = await webhook.handleWebhook({
      stripe: stripe,
      secretKey: TEST_KEY,
      testMode: 'true',
      webhookSecret: 'whsec_' + 'example',
      rawBody: '{}',
      signature: 'good',
      log: function (fields) { logs.push(fields); },
      constructEvent: function () { return evt; },
      db: db,
      fetch: net.fetch,
      resendKey: Object.prototype.hasOwnProperty.call(options, 'resendKey') ? options.resendKey : RESEND,
      sentEmails: sent
    });
    return { result: result, logs: logs, db: db, net: net, sent: sent };
  }

  function posted(net) {
    const mail = mailOf(net);
    assert.strictEqual(mail.url, 'https://api.resend.com/emails');
    assert.strictEqual(mail.headers.authorization, 'Bearer ' + RESEND);
    assert.strictEqual(mail.body.from, email.FROM);
    assert.deepStrictEqual(mail.body.to, ['ada@example.com']);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(mail.body, 'html'), false);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(mail.body, 'reply_to'), false);
    return mail;
  }

  const renewal = await run(event('evt_renew1', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile()),
    stripe: stripeMock('past_due')
  });
  assert.strictEqual(renewal.result.status, 200);
  assert.strictEqual(renewal.net.calls.length, 1);
  const renewalMail = posted(renewal.net);
  assert.strictEqual(renewalMail.body.subject, 'Your Coach Trainer App payment failed');
  assert.strictEqual(renewalMail.body.text, PAYMENT_BODY);
  assert.strictEqual(renewalMail.headers['Idempotency-Key'], 'payment-failed/' + USER + '/' + ENDED);
  assert.ok(renewal.logs.some(function (row) { return row.result === 'payment_failed_email_sent'; }));
  assert.ok(!renewal.logs.some(function (row) { return String(row.result || '').indexOf('plan_ended_email') === 0; }));
  assert.ok(renewal.db.calls.some(function (row) { return row[0] === 'apply_stripe_membership' && row[1].p_action === 'end'; }));
  assert.ok(renewal.db.calls.some(function (row) { return row[0] === 'stripe_event_begin'; }));
  privateLogs(renewal.logs);

  const beta = await run(event('evt_renew_beta', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile({ beta_locked: true }), function (name) {
      if (name === 'apply_stripe_membership') return endedWrite({ beta_locked: true });
      return true;
    })
  });
  assert.strictEqual(posted(beta.net).body.text, PAYMENT_BETA);
  assert.strictEqual(posted(beta.net).body.subject, 'Your Coach Trainer App payment failed');

  const there = await run(event('evt_renew_noname', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile({ display_name: '   ', membership: 'enthusiast' }))
  });
  assert.ok(posted(there.net).body.text.indexOf('Hi there,\n') === 0);
  assert.ok(posted(there.net).body.text.indexOf('your Enthusiast plan has ended.') !== -1);

  const pastDue = await run(event('evt_due1', 'customer.subscription.updated', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'past_due',
    metadata: { user_id: USER },
    items: { data: [{ price: { id: 'price_trainer', lookup_key: 'trainer_beta_monthly' } }] }
  }), { db: dbMock(profile()), stripe: stripeMock('past_due') });
  assert.strictEqual(posted(pastDue.net).body.subject, 'Your Coach Trainer App payment failed');
  assert.strictEqual(posted(pastDue.net).body.text, PAYMENT_BODY);
  assert.ok(!pastDue.logs.some(function (row) { return String(row.result || '').indexOf('plan_ended_email') === 0; }));

  const pastAlready = await run(event('evt_due_old', 'customer.subscription.updated', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'past_due',
    metadata: { user_id: USER }
  }), {
    db: dbMock(profile(), function () { return endedWrite({ newly_ended: false }); }),
    stripe: stripeMock('past_due')
  });
  assert.strictEqual(pastAlready.net.calls.length, 0);
  assert.ok(!pastAlready.logs.some(function (row) { return String(row.result || '').indexOf('email') !== -1; }));

  const scheduled = await run(event('evt_del_plan', 'customer.subscription.deleted', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    metadata: { user_id: USER },
    items: { data: [{ current_period_end: Date.parse('2026-12-15T12:00:00.000Z') / 1000 }] }
  }), {
    db: dbMock(profile({
      display_name: null,
      membership: 'master_trainer',
      cancel_at: '2026-12-15T12:00:00.000Z'
    }))
  });
  const planMail = posted(scheduled.net);
  assert.strictEqual(planMail.body.subject, 'Your Coach Trainer App plan ended');
  assert.strictEqual(planMail.body.text, PLAN_BODY);
  assert.strictEqual(planMail.headers['Idempotency-Key'], 'plan-ended/' + USER + '/' + ENDED);
  assert.ok(scheduled.logs.some(function (row) { return row.result === 'plan_ended_email_sent'; }));
  assert.ok(!scheduled.logs.some(function (row) { return String(row.result || '').indexOf('payment_failed_email') === 0; }));
  privateLogs(scheduled.logs);

  const planBeta = await run(event('evt_del_beta', 'customer.subscription.deleted', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at_period_end: true,
    metadata: { user_id: USER }
  }), {
    db: dbMock(profile({ membership: 'enthusiast', beta_locked: true, cancel_at: null }))
  });
  assert.strictEqual(posted(planBeta.net).body.text, PLAN_BETA);

  const noSchedule = await run(event('evt_del_plain', 'customer.subscription.deleted', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at: null,
    cancel_at_period_end: false,
    metadata: { user_id: USER }
  }), { db: dbMock(profile({ cancel_at: null })) });
  assert.strictEqual(noSchedule.net.calls.length, 0);
  assert.ok(noSchedule.db.calls.some(function (row) { return row[0] === 'apply_stripe_membership'; }));
  assert.ok(!noSchedule.logs.some(function (row) { return String(row.result || '').indexOf('email') !== -1; }));

  const canceledUpdate = await run(event('evt_upd_cancel', 'customer.subscription.updated', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at: null,
    cancel_at_period_end: true,
    metadata: { user_id: USER },
    items: { data: [{ current_period_end: Date.parse('2026-12-15T12:00:00.000Z') / 1000 }] }
  }), {
    db: dbMock(profile({ display_name: null, membership: 'master_trainer', cancel_at: null }), function (name) {
      if (name === 'billing_write') return endedWrite();
      return { applied: true };
    })
  });
  assert.strictEqual(posted(canceledUpdate.net).body.text, PLAN_BODY);
  assert.strictEqual(posted(canceledUpdate.net).body.subject, 'Your Coach Trainer App plan ended');

  const canceledBare = await run(event('evt_upd_bare', 'customer.subscription.updated', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at: null,
    cancel_at_period_end: false,
    metadata: { user_id: USER }
  }), {
    db: dbMock(profile({ cancel_at: null }), function (name) {
      if (name === 'billing_write') return endedWrite();
      return { applied: true };
    })
  });
  assert.strictEqual(canceledBare.net.calls.length, 0);

  const stillActive = await run(event('evt_upd_active', 'customer.subscription.updated', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'active',
    cancel_at: Date.parse('2026-12-27T12:00:00.000Z') / 1000,
    cancel_at_period_end: false,
    metadata: { supabase_user_id: USER },
    items: { data: [{ price: { id: 'price_trainer', lookup_key: 'trainer_beta_monthly' }, current_period_end: 1798329600 }] }
  }), {
    db: dbMock(profile(), function () { return { applied: true, newly_ended: false, membership: 'trainer' }; }),
    stripe: stripeMock('active')
  });
  assert.strictEqual(stillActive.net.calls.length, 0);

  const compLie = await run(event('evt_comp_lie', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile({ complimentary: true }), function () { return endedWrite({ complimentary: true, newly_ended: true }); })
  });
  assert.strictEqual(compLie.net.calls.length, 0);
  assert.ok(compLie.logs.some(function (row) { return row.result === 'payment_failed_email_skipped' && row.note === 'Complimentary account.'; }));

  const compReal = await run(event('evt_comp_real', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile({ complimentary: true, membership: 'trainer' }), function () {
      return { applied: true, newly_ended: false, membership: 'trainer', complimentary: true, plan_ended_at: null };
    })
  });
  assert.strictEqual(compReal.net.calls.length, 0);
  assert.ok(!compReal.logs.some(function (row) { return String(row.result || '').indexOf('email') !== -1; }));

  const deleting = await run(event('evt_del_guard', 'customer.subscription.deleted', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at_period_end: true,
    metadata: { user_id: USER }
  }), {
    db: dbMock(profile({
      cancel_at: '2026-12-15T12:00:00.000Z',
      deletion_started_at: '2026-12-14T12:00:00.000Z'
    }))
  });
  assert.strictEqual(deleting.net.calls.length, 0);
  assert.ok(deleting.logs.some(function (row) {
    return row.result === 'plan_ended_email_skipped' && row.note === 'Account deletion started.';
  }));
  assert.ok(deleting.db.calls.some(function (row) { return row[0] === 'apply_stripe_membership' && row[1].p_action === 'end'; }));

  const deletingPay = await run(event('evt_del_pay', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile({ deletion_started_at: '2026-12-14T12:00:00.000Z' }))
  });
  assert.strictEqual(deletingPay.net.calls.length, 0);
  assert.ok(deletingPay.logs.some(function (row) {
    return row.result === 'payment_failed_email_skipped' && row.note === 'Account deletion started.';
  }));

  const duplicate = await run(event('evt_dup_sub', 'customer.subscription.deleted', {
    id: 'sub_other',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at_period_end: true,
    metadata: { user_id: USER }
  }), { db: dbMock(profile({ cancel_at: '2026-12-15T12:00:00.000Z' })) });
  assert.strictEqual(duplicate.net.calls.length, 0);
  assert.ok(!duplicate.db.calls.some(function (row) { return row[0] === 'apply_stripe_membership'; }));

  const sent = new Set();
  const firstGone = await run(event('evt_order_del', 'customer.subscription.deleted', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at: null,
    cancel_at_period_end: false,
    metadata: { user_id: USER }
  }), {
    db: dbMock(profile({ membership: 'trainer', cancel_at: null, beta_locked: true })),
    sent: sent
  });
  assert.strictEqual(firstGone.net.calls.length, 0);
  assert.strictEqual(sent.size, 0);
  const lateInvoice = renewalInvoice({
    lines: {
      data: [{
        type: 'subscription',
        amount: 1999,
        proration: false,
        pricing: { price_details: { price: { id: 'price_trainer', lookup_key: 'trainer_beta_monthly' } } }
      }]
    }
  });
  const second = await run(event('evt_order_inv', 'invoice.payment_failed', lateInvoice), {
    db: dbMock(profile({
      membership: 'none',
      billing_status: 'canceled',
      beta_locked: true,
      plan_ended_at: ENDED,
      cancel_at: null
    }), function () {
      return endedWrite({ newly_ended: false, beta_locked: true });
    }),
    sent: sent
  });
  assert.strictEqual(second.net.calls.length, 1);
  assert.strictEqual(posted(second.net).body.subject, 'Your Coach Trainer App payment failed');
  assert.strictEqual(posted(second.net).body.text, PAYMENT_BETA);
  assert.strictEqual(posted(second.net).headers['Idempotency-Key'], 'payment-failed/' + USER + '/' + ENDED);

  const againSent = new Set();
  const firstSend = await run(event('evt_once_a', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile()),
    sent: againSent
  });
  assert.strictEqual(firstSend.net.calls.length, 1);
  const secondSend = await run(event('evt_once_b', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile()),
    sent: againSent
  });
  assert.strictEqual(secondSend.net.calls.length, 0);
  assert.ok(secondSend.logs.some(function (row) {
    return row.result === 'payment_failed_email_skipped' && row.note === 'Already sent.';
  }));
  assert.strictEqual(secondSend.result.status, 200);

  const both = new Set();
  await run(event('evt_both_pay', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile()),
    sent: both
  });
  const bothEnd = await run(event('evt_both_end', 'customer.subscription.deleted', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at_period_end: true,
    metadata: { user_id: USER }
  }), {
    db: dbMock(profile({ cancel_at: '2026-12-15T12:00:00.000Z' })),
    sent: both
  });
  assert.strictEqual(bothEnd.net.calls.length, 0);
  assert.ok(bothEnd.logs.some(function (row) { return row.result === 'plan_ended_email_skipped' && row.note === 'Already sent.'; }));

  const failedNet = fetchMock('throw');
  const failed = await run(event('evt_mail_fail', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile()),
    net: failedNet
  });
  assert.strictEqual(failed.result.status, 200);
  assert.strictEqual(failed.result.body.received, true);
  assert.ok(failed.db.calls.some(function (row) { return row[0] === 'apply_stripe_membership' && row[1].p_action === 'end'; }));
  assert.ok(failed.db.calls.some(function (row) { return row[0] === 'stripe_event_begin'; }));
  assert.ok(failed.logs.some(function (row) { return row.result === 'payment_failed_email_failed' && row.note === 'Send failed.'; }));
  privateLogs(failed.logs);
  assert.strictEqual(failed.sent.has(USER + '/' + ENDED), false);

  const retrySent = failed.sent;
  const retried = await run(event('evt_mail_retry', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile()),
    sent: retrySent
  });
  assert.strictEqual(retried.net.calls.length, 1);
  assert.strictEqual(posted(retried.net).body.text, PAYMENT_BODY);

  const httpFail = await run(event('evt_mail_http', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile()),
    net: fetchMock('fail')
  });
  assert.strictEqual(httpFail.result.status, 200);
  assert.ok(httpFail.logs.some(function (row) { return row.result === 'payment_failed_email_failed'; }));
  assert.ok(httpFail.db.calls.some(function (row) { return row[0] === 'stripe_event_begin'; }));
  privateLogs(httpFail.logs);

  const noKey = await run(event('evt_no_key', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile()),
    resendKey: ''
  });
  assert.strictEqual(noKey.net.calls.length, 0);
  assert.strictEqual(noKey.result.status, 200);
  assert.ok(noKey.logs.some(function (row) {
    return row.result === 'payment_failed_email_skipped' && row.note === 'Email is not configured.';
  }));
  assert.ok(noKey.db.calls.some(function (row) { return row[0] === 'apply_stripe_membership'; }));

  const upgrade = await run(event('evt_upgrade_fail', 'invoice.payment_failed', renewalInvoice({
    id: 'in_update_due',
    billing_reason: 'subscription_update'
  })), {
    db: dbMock(profile()),
    stripe: stripeMock('past_due')
  });
  assert.strictEqual(upgrade.net.calls.length, 0);
  assert.ok(upgrade.db.calls.some(function (row) { return row[0] === 'apply_stripe_membership' && row[1].p_action === 'end'; }));
  assert.ok(!upgrade.logs.some(function (row) { return String(row.result || '').indexOf('email') !== -1; }));

  const clearDb = dbMock(profile({
    display_name: null,
    membership: 'master_trainer',
    cancel_at: '2026-12-15T12:00:00.000Z'
  }), function (name) {
    if (name === 'set_subscription_cancel') throw new Error('cancel clear failed');
    if (name === 'apply_stripe_membership') return endedWrite();
    return true;
  });
  const clearNet = fetchMock();
  await assert.rejects(function () {
    return webhook.handleWebhook({
      stripe: stripeMock(),
      secretKey: TEST_KEY,
      testMode: 'true',
      webhookSecret: 'whsec_' + 'example',
      rawBody: '{}',
      signature: 'good',
      constructEvent: function () {
        return event('evt_clear_after_mail', 'customer.subscription.deleted', {
          id: 'sub_payer001',
          customer: 'cus_Existing1',
          status: 'canceled',
          metadata: { user_id: USER }
        });
      },
      db: clearDb,
      fetch: clearNet.fetch,
      resendKey: RESEND,
      sentEmails: new Set()
    });
  });
  assert.strictEqual(posted(clearNet).body.text, PLAN_BODY);
  const clearApply = clearDb.calls.findIndex(function (row) { return row[0] === 'apply_stripe_membership'; });
  const clearCancel = clearDb.calls.findIndex(function (row) { return row[0] === 'set_subscription_cancel'; });
  assert.ok(clearApply >= 0 && clearApply < clearCancel);

  const syncClearDb = dbMock(profile({
    display_name: null,
    membership: 'master_trainer',
    cancel_at: null
  }), function (name) {
    if (name === 'set_subscription_cancel') throw new Error('cancel clear failed');
    if (name === 'billing_write') return endedWrite();
    return { applied: true };
  });
  const syncClearNet = fetchMock();
  await assert.rejects(function () {
    return webhook.handleWebhook({
      stripe: stripeMock(),
      secretKey: TEST_KEY,
      testMode: 'true',
      webhookSecret: 'whsec_' + 'example',
      rawBody: '{}',
      signature: 'good',
      constructEvent: function () {
        return event('evt_sync_clear_after_mail', 'customer.subscription.updated', {
          id: 'sub_payer001',
          customer: 'cus_Existing1',
          status: 'canceled',
          cancel_at_period_end: true,
          metadata: { user_id: USER }
        });
      },
      db: syncClearDb,
      fetch: syncClearNet.fetch,
      resendKey: RESEND,
      sentEmails: new Set()
    });
  });
  assert.strictEqual(posted(syncClearNet).body.subject, 'Your Coach Trainer App plan ended');

  const recovered = await run(event('evt_recovered', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile()),
    stripe: stripeMock('active')
  });
  assert.strictEqual(recovered.net.calls.length, 0);
  assert.ok(!recovered.db.calls.some(function (row) { return row[0] === 'apply_stripe_membership'; }));

  function scheduledProfile(extra) {
    return profile(Object.assign({
      display_name: null,
      membership: 'master_trainer',
      cancel_at: '2026-12-15T12:00:00.000Z'
    }, extra || {}));
  }

  function assertOnlyPlanEnded(result) {
    assert.strictEqual(result.net.calls.length, 1);
    const mail = posted(result.net);
    assert.strictEqual(mail.body.subject, 'Your Coach Trainer App plan ended');
    assert.strictEqual(mail.body.text, PLAN_BODY);
    assert.strictEqual(mail.headers['Idempotency-Key'], 'plan-ended/' + USER + '/' + ENDED);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(mail.body, 'reply_to'), false);
    assert.ok(result.logs.some(function (row) { return row.result === 'plan_ended_email_sent'; }));
    assert.ok(!result.logs.some(function (row) { return String(row.result || '').indexOf('payment_failed_email') === 0; }));
    privateLogs(result.logs);
    return mail;
  }

  function alreadyEnded(extra) {
    return endedWrite(Object.assign({ newly_ended: false }, extra || {}));
  }

  // Scheduled cancel, then a failed renewal. Only the plan-ended email, in
  // either event order. A failed renewal with no scheduled cancel stays the
  // payment-failed email (evt_renew1 above). The delete guard still blocks.
  const plainRenewal = await run(event('evt_sched_plain', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(profile({ cancel_at: null }))
  });
  assert.strictEqual(plainRenewal.net.calls.length, 1);
  assert.strictEqual(posted(plainRenewal.net).body.subject, 'Your Coach Trainer App payment failed');
  assert.ok(!plainRenewal.logs.some(function (row) { return String(row.result || '').indexOf('plan_ended_email') === 0; }));

  const payFirstSent = new Set();
  const payFirst = await run(event('evt_sched_pay_first', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(scheduledProfile()),
    sent: payFirstSent
  });
  assertOnlyPlanEnded(payFirst);
  assert.ok(payFirst.db.calls.some(function (row) {
    return row[0] === 'set_subscription_cancel' && row[1].p_cancel_at === null;
  }));
  const deletedAfterPay = await run(event('evt_sched_del_after_pay', 'customer.subscription.deleted', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at: null,
    cancel_at_period_end: false,
    metadata: { user_id: USER }
  }), {
    db: dbMock(scheduledProfile({
      membership: 'none',
      billing_status: 'canceled',
      plan_ended_at: ENDED,
      cancel_at: null
    }), function () { return alreadyEnded(); }),
    sent: new Set()
  });
  assert.strictEqual(deletedAfterPay.net.calls.length, 0);
  assert.ok(!deletedAfterPay.logs.some(function (row) { return String(row.result || '').indexOf('payment_failed_email') === 0; }));

  const delFirst = await run(event('evt_sched_del_first', 'customer.subscription.deleted', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    cancel_at: null,
    cancel_at_period_end: false,
    metadata: { user_id: USER }
  }), { db: dbMock(scheduledProfile()) });
  assertOnlyPlanEnded(delFirst);
  const payAfterDel = await run(event('evt_sched_pay_after_del', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(scheduledProfile({
      membership: 'none',
      billing_status: 'canceled',
      plan_ended_at: ENDED,
      cancel_at: '2026-12-15T12:00:00.000Z'
    }), function () { return alreadyEnded(); }),
    sent: new Set()
  });
  assert.strictEqual(payAfterDel.net.calls.length, 0);
  assert.ok(!payAfterDel.logs.some(function (row) { return String(row.result || '').indexOf('payment_failed_email') === 0; }));
  assert.ok(!payAfterDel.logs.some(function (row) { return String(row.result || '').indexOf('plan_ended_email_sent') === 0; }));

  const delFirstShared = new Set();
  const delFirstMarked = await run(event('evt_sched_del_mark', 'customer.subscription.deleted', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'canceled',
    metadata: { user_id: USER }
  }), { db: dbMock(scheduledProfile()), sent: delFirstShared });
  assertOnlyPlanEnded(delFirstMarked);
  const payAfterClear = await run(event('evt_sched_pay_after_clear', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(scheduledProfile({
      membership: 'none',
      billing_status: 'canceled',
      plan_ended_at: ENDED,
      cancel_at: null
    }), function () { return alreadyEnded(); }),
    sent: delFirstShared
  });
  assert.strictEqual(payAfterClear.net.calls.length, 0);
  assert.ok(!payAfterClear.logs.some(function (row) { return String(row.result || '').indexOf('payment_failed_email') === 0; }));

  const pastScheduledSent = new Set();
  const pastScheduled = await run(event('evt_sched_past_due', 'customer.subscription.updated', {
    id: 'sub_payer001',
    customer: 'cus_Existing1',
    status: 'past_due',
    cancel_at: null,
    cancel_at_period_end: false,
    metadata: { user_id: USER }
  }), {
    db: dbMock(scheduledProfile()),
    stripe: stripeMock('past_due'),
    sent: pastScheduledSent
  });
  assertOnlyPlanEnded(pastScheduled);
  const payAfterPast = await run(event('evt_sched_pay_after_past', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(scheduledProfile({
      membership: 'none',
      billing_status: 'canceled',
      plan_ended_at: ENDED,
      cancel_at: null
    }), function () { return alreadyEnded(); }),
    sent: pastScheduledSent
  });
  assert.strictEqual(payAfterPast.net.calls.length, 0);
  assert.ok(!payAfterPast.logs.some(function (row) { return String(row.result || '').indexOf('payment_failed_email') === 0; }));

  const guardedFail = await run(event('evt_sched_guard', 'invoice.payment_failed', renewalInvoice()), {
    db: dbMock(scheduledProfile({ deletion_started_at: '2026-12-14T12:00:00.000Z' }))
  });
  assert.strictEqual(guardedFail.net.calls.length, 0);
  assert.ok(guardedFail.logs.some(function (row) {
    return row.result === 'plan_ended_email_skipped' && row.note === 'Account deletion started.';
  }));
  assert.ok(!guardedFail.logs.some(function (row) { return String(row.result || '').indexOf('payment_failed_email') === 0; }));
  assert.ok(guardedFail.db.calls.some(function (row) { return row[0] === 'apply_stripe_membership' && row[1].p_action === 'end'; }));

  const emailSrc = fs.readFileSync(path.join(shared, 'plan-end-email.mjs'), 'utf8');
  const webhookSrc = fs.readFileSync(path.join(shared, 'billing-webhook.mjs'), 'utf8');
  const hookSrc = fs.readFileSync(path.join(root, 'supabase/functions/stripe-webhook/index.ts'), 'utf8');
  const deleteSrc = fs.readFileSync(path.join(root, 'supabase/functions/delete-account/index.ts'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261215160000_account_deletion_started.sql'), 'utf8');
  const rollback = fs.readFileSync(path.join(root, 'supabase/migrations/rollback/20261215160000_account_deletion_started.sql'), 'utf8');
  assert.ok(emailSrc.indexOf('trial ends soon') === -1);
  assert.ok(webhookSrc.indexOf('trial_will_end') === -1);
  assert.ok(webhookSrc.indexOf('notePlanEnded') === -1);
  assert.ok(hookSrc.indexOf('RESEND_API_KEY') !== -1);
  assert.ok(hookSrc.indexOf('deletion_started_at') !== -1);
  assert.ok(!/console\.log\([^)]*RESEND_API_KEY/.test(hookSrc));
  assert.ok(deleteSrc.indexOf('mark_account_deletion_started') !== -1);
  [
    'deletion_started_at',
    'mark_account_deletion_started',
    'rollback_trainer_departure',
    'grant execute on function public.mark_account_deletion_started(uuid) to service_role',
    'revoke all on function public.mark_account_deletion_started(uuid) from public, anon, authenticated'
  ].forEach(function (bit) {
    assert.ok(migration.indexOf(bit) !== -1, bit);
  });
  assert.ok(rollback.indexOf('drop column if exists deletion_started_at') !== -1);
  assert.ok(rollback.indexOf('drop function if exists public.mark_account_deletion_started(uuid)') !== -1);
  const restored = rollback.slice(rollback.indexOf('as $fn$'), rollback.indexOf('$fn$;'));
  assert.ok(restored.indexOf('deletion_started_at') === -1);
  assert.ok(!/\b(sk|rk)_(live|test)_/i.test(migration + rollback + emailSrc));
  assert.ok(emailSrc.indexOf(RESEND) === -1);

  console.log('PLAN END EMAIL OK');
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});

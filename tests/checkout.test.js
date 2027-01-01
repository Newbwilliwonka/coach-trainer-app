// Checkout result parsing and the service-role grant file. No network.
// node tests/checkout.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Bill = require('../billing.js');
const Mem = require('../membership.js');

assert.deepStrictEqual(
  Bill.outcome({ url: 'https://checkout.stripe.com/c/pay/cs_test_123' }, 'Checkout could not be started.'),
  { url: 'https://checkout.stripe.com/c/pay/cs_test_123' }
);
assert.deepStrictEqual(
  Bill.outcome({ url: 'https://billing.stripe.com/p/session/test_123' }, 'The billing page could not be opened.'),
  { url: 'https://billing.stripe.com/p/session/test_123' }
);
assert.deepStrictEqual(
  Bill.outcome({ error: 'You already have a subscription. Use Manage billing to change it.' }, 'Checkout could not be started.'),
  { error: 'You already have a subscription. Use Manage billing to change it.' }
);
assert.deepStrictEqual(
  Bill.outcome({ error: 'Checkout is starting, try again in a moment.' }, 'Checkout could not be started.'),
  { error: 'Checkout is starting, try again in a moment.' }
);
assert.deepStrictEqual(
  Bill.outcome({ error: 'This account keeps its current plan. Checkout is not used.' }, 'Checkout could not be started.'),
  { error: 'This account keeps its current plan. Checkout is not used.' }
);
assert.deepStrictEqual(Bill.outcome({ url: 'http://evil.example/checkout' }, 'Checkout could not be started.'), {
  error: 'Checkout could not be started.'
});
assert.deepStrictEqual(Bill.outcome({ url: 'javascript:alert(1)' }, 'Checkout could not be started.'), {
  error: 'Checkout could not be started.'
});
assert.deepStrictEqual(Bill.outcome(null, 'The billing page could not be opened.'), {
  error: 'The billing page could not be opened.'
});
assert.strictEqual(Bill.httpsUrl('https://checkout.stripe.com/c/pay/cs_test_123'), 'https://checkout.stripe.com/c/pay/cs_test_123');
assert.strictEqual(Bill.httpsUrl('http://checkout.stripe.com/c/pay/cs_test_123'), '');
assert.deepStrictEqual(Bill.switchOutcome({ status: 'ok' }, 'That plan could not be changed.'), { status: 'ok' });
assert.deepStrictEqual(Bill.switchOutcome({ status: 'payment_failed' }, 'That plan could not be changed.'), { status: 'payment_failed' });
assert.deepStrictEqual(
  Bill.switchOutcome({ status: 'requires_action', url: 'https://invoice.stripe.com/i/confirm' }, 'That plan could not be changed.'),
  { status: 'requires_action', url: 'https://invoice.stripe.com/i/confirm' }
);
assert.deepStrictEqual(Bill.switchOutcome({ status: 'requires_action', url: 'http://evil.example/i' }, 'That plan could not be changed.'), {
  error: 'That plan could not be changed.'
});
assert.deepStrictEqual(Bill.switchOutcome({ error: 'Subscribe to a plan before switching.' }, 'That plan could not be changed.'), {
  error: 'Subscribe to a plan before switching.'
});
assert.deepStrictEqual(Bill.switchOutcome({ error: 'You are already on that plan.' }, 'That plan could not be changed.'), {
  error: 'You are already on that plan.'
});
assert.deepStrictEqual(
  Bill.trialOutcome({ url: 'https://checkout.stripe.com/c/pay/cs_trial_123' }, 'Checkout could not be started.'),
  { url: 'https://checkout.stripe.com/c/pay/cs_trial_123' }
);
assert.deepStrictEqual(
  Bill.trialOutcome({ started: true, trial: true, membership: 'trainer', trial_ends_at: '2027-01-04T12:00:00.000Z' }, 'Checkout could not be started.'),
  { started: true, trial: true, membership: 'trainer', trial_ends_at: '2027-01-04T12:00:00.000Z' }
);
assert.deepStrictEqual(
  Bill.trialOutcome({ error: 'Free trials are one per person and card. You can subscribe as a paid member instead.', code: 'trial_already_used' }, 'Checkout could not be started.'),
  { error: 'Free trials are one per person and card. You can subscribe as a paid member instead.', code: 'trial_already_used' }
);

assert.strictEqual(Mem.activePaidPlan({ membership: 'enthusiast', billing_status: 'active' }), 'enthusiast');
assert.strictEqual(Mem.activePaidPlan({ membership: 'free_client', billing_status: 'active' }), null);

const root = path.join(__dirname, '..');
const grants = fs.readFileSync(path.join(root, 'supabase/migrations/20261125235000_service_role_billing_grants.sql'), 'utf8');
assert.deepStrictEqual(grants.split('\n').filter(function (line) { return line.length; }), [
  'grant select, insert, update, delete on table public.profiles to service_role;',
  'grant select, insert, update, delete on table public.stripe_events to service_role;'
]);

const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const auth = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
assert.ok(app.indexOf("if (!currentId) h += \"<p class=\\\"foot\\\">You'll finish payment on Stripe Checkout.</p>\";") !== -1);
assert.ok(app.indexOf("titleEl.textContent = 'Change subscription';") !== -1);
assert.strictEqual(app.indexOf("titleEl.textContent = 'Subscriptions';"), -1);
assert.strictEqual(app.indexOf('Upgrade subscription'), -1);
(function () {
  var start = app.indexOf('function drawSubscriptions(');
  var end = app.indexOf('function renderSimpleAccount(');
  assert.ok(start > 0 && end > start);
  var body = app.slice(start, end);
  assert.strictEqual(body.indexOf('redeemCard'), -1);
  // R326: the Free Client card is shown again on Choose a plan, first, with its own invite button.
  assert.strictEqual(body.indexOf("if (t.id === 'free_client' || t.inviteOnly) return;"), -1);
  assert.strictEqual(body.indexOf('inviteOnly) return'), -1);
  assert.ok(body.indexOf('fcInnerHtml()') !== -1);
  var landing = fs.readFileSync(path.join(__dirname, '..', 'landing.js'), 'utf8');
  var landStart = landing.indexOf('function landingPlansHtml(');
  var landEnd = landing.indexOf('function readBetaRpc(');
  assert.ok(landStart > 0 && landEnd > landStart);
  var land = landing.slice(landStart, landEnd);
  assert.ok(land.indexOf('WBMembership.TIERS.forEach') !== -1);
  assert.strictEqual(land.indexOf("t.id === 'free_client'"), -1);
  assert.strictEqual(land.indexOf('inviteOnly) return'), -1);
})();
assert.ok(app.indexOf('Starting checkout…') !== -1);
assert.ok(app.indexOf('Payment received, your plan is activating.') !== -1);
assert.strictEqual(app.indexOf('wb.checkout.wait'), -1);
assert.strictEqual(app.indexOf('checkoutWaitActive'), -1);
assert.ok(app.indexOf("Checkout was canceled. You can subscribe whenever you're ready.") !== -1);
assert.ok(app.indexOf('Manage billing') !== -1);
assert.ok(fs.readFileSync(path.join(root, 'landing.js'), 'utf8').indexOf('>Subscribe</button>') !== -1);
assert.ok(fs.readFileSync(path.join(root, 'landing.js'), 'utf8').indexOf('Lifetime beta pricing for the first 100 subscribers') !== -1);
assert.ok(app.indexOf('Choosing a plan saves your selection.') === -1);
assert.ok(!/sold out|beta has ended|Beta ended/i.test(app));
assert.ok(auth.indexOf("callBilling('create-checkout-session', { plan: planId }, 'Checkout could not be started.')") !== -1);
assert.ok(auth.indexOf('startTrialCheckout') !== -1);
assert.ok(auth.indexOf("{ plan: planId, trial: true }") !== -1);
assert.ok(auth.indexOf("{ end_trial_now: true }") !== -1);
assert.ok(auth.indexOf('trial_ends_at,trial_rejected_at,had_trainer_tier') !== -1);
assert.ok(app.indexOf('Start 2-week free trial') !== -1);
assert.ok(app.indexOf('Your 2-week free trial is activating.') !== -1);
assert.ok(app.indexOf('Free trial already used') !== -1);
assert.ok(app.indexOf('End trial &amp; pay now') !== -1);
assert.ok(app.indexOf('Cancel your trial first to switch to Enthusiast.') !== -1);
assert.ok(auth.indexOf('opts.timeout = 20000') !== -1);
assert.ok(auth.indexOf('checkoutFlight') !== -1);
assert.ok(auth.indexOf("callBilling('create-portal-session', {}, 'The billing page could not be opened.')") !== -1);
assert.ok(auth.indexOf("c.functions.invoke('change-subscription', { body: { plan: planId } })") !== -1);
assert.ok(app.indexOf('Today your card is charged only the difference for the rest of this billing month.') !== -1);
assert.ok(app.indexOf('Your remaining plan will be credited towards your next bills.') !== -1);
assert.ok(app.indexOf("monthly ? 'Starts now, ' + monthly + '.' : 'Starts now.'") !== -1);
assert.ok(app.indexOf('Nothing is refunded to your card.') === -1);
assert.ok(app.indexOf('Confirm upgrade') !== -1);
assert.ok(app.indexOf('Confirm switch') !== -1);
assert.ok(app.indexOf('>Not now</button>') !== -1);
assert.ok(app.indexOf("Your payment didn't go through. You're still on ") !== -1);
assert.ok(app.indexOf('data-switch') !== -1);
(function () {
  var start = app.indexOf('function confirmSwitch()');
  var end = app.indexOf('app.onkeydown = function', start);
  assert.ok(start > 0 && end > start);
  assert.strictEqual(app.slice(start, end).indexOf('route()'), -1);
})();
(function () {
  var start = auth.indexOf('function withBilling(');
  var end = auth.indexOf('function withGrace(', start);
  assert.ok(start > 0 && end > start);
  var billing = auth.slice(start, end);
  assert.strictEqual((billing.match(/\.select\(/g) || []).length, 1, 'withBilling uses one billing read');
  [
    'billing_status',
    'stripe_customer_id',
    'complimentary',
    'beta_locked',
    'plan_ended_at',
    'cancel_at'
  ].forEach(function (col) {
    assert.ok(billing.indexOf(col) !== -1, 'billing select includes ' + col);
  });
  assert.strictEqual(auth.indexOf("var full = 'billing_status,stripe_customer_id,complimentary,beta_locked,plan_ended_at,cancel_at';"), -1);
  assert.strictEqual(auth.indexOf("var held = 'billing_status,stripe_customer_id,complimentary,beta_locked,plan_ended_at';"), -1);
  assert.strictEqual(auth.indexOf("var base = 'billing_status,stripe_customer_id,complimentary,beta_locked';"), -1);
})();
assert.ok(app.indexOf('id="plan-ended-hold"') !== -1);
assert.ok(app.indexOf('Your plan has ended. Rejoin within 2 weeks to keep your clients, workouts and history.') === -1);

const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
assert.ok(app.indexOf("settingsRow('account-billing', 'card'") !== -1, 'Manage billing uses the credit card icon');
assert.ok(app.indexOf("if (kind === 'card')") !== -1, 'settings icons include a credit card');
assert.ok(app.indexOf("kind === 'money'") === -1, 'Manage billing no longer uses the dollar icon');
assert.ok(/function r5Batch5Kind\(\) \{[\s\S]*accountSettingsPage\(\)[\s\S]*page === 'subscriptions'/.test(app), 'Account settings and Change subscription take the r5 background');
assert.ok(/body\.r5-settings \.settings-page \.settings-row,[\s\S]*background:rgba\(243,244,246,0\.30\)/.test(css), 'settings rows are 30% light gray');
assert.ok(/body\.r5-settings \.settings-soon\{border-radius:4px\}/.test(css), 'Coming soon tag uses 4px corners');
assert.ok(/body\.r5-subs \.sales article\.card\.plan\{[^}]*background:rgba\(243,244,246,0\.30\)/.test(css), 'subscription cards are 30% light gray');
assert.ok(/body\.r5-subs \.sales article\.card\.plan\.recommended\{border:2px solid #2563eb;border-radius:4px\}/.test(css), 'Recommended Trainer card keeps the blue border with 4px corners');
assert.ok(/body\.r5-subs \.sales \.pill,[\s\S]*body\.r5-subs \.sales \.hub-badge\{border-radius:4px\}/.test(css), 'subscription pills and Trainer Hub badges use 4px corners');

console.log('CHECKOUT OK');

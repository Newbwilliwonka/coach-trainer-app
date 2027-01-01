// Admin ban/unban Edge Function stubs. No network, no live keys, no email.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'supabase/functions/admin-ban-user/index.ts'), 'utf8');
const envSrc = fs.readFileSync(path.join(root, 'supabase/functions/_shared/stripe-env.ts'), 'utf8');
const corsSrc = fs.readFileSync(path.join(root, 'supabase/functions/_shared/billing-cors.mjs'), 'utf8');
const clientSrc = fs.readFileSync(path.join(root, 'supabase/functions/_shared/stripe-client.ts'), 'utf8');

assert.ok(src.indexOf("from '../_shared/stripe-env.ts'") !== -1);
assert.ok(src.indexOf('bridgeServiceRole') !== -1);
assert.ok(src.indexOf("from '../_shared/billing-cors.mjs'") !== -1);
assert.ok(src.indexOf("from '../_shared/stripe-client.ts'") !== -1);
assert.ok(src.indexOf('readStripeEnv') !== -1);
assert.ok(src.indexOf('stripeClient') !== -1);
assert.ok(src.indexOf('function bridgeServiceRole') === -1);
assert.ok(src.indexOf('function allowedOrigin') === -1);
assert.ok(src.indexOf('function corsHeaders') === -1);
assert.ok(src.indexOf('function preflightResponse') === -1);
assert.ok(src.indexOf('function applyCors') === -1);
assert.ok(src.indexOf('function createStripeClient') === -1);
assert.ok(src.indexOf("npm:stripe@") === -1);
assert.ok(src.indexOf('TEST_MODE_ON') === -1);
assert.ok(envSrc.indexOf('export function bridgeServiceRole') !== -1);
assert.ok(corsSrc.indexOf('export function preflightResponse') !== -1);
assert.ok(clientSrc.indexOf('export function stripeClient') !== -1);
assert.ok(clientSrc.indexOf('assertStripeKeyAllowed') !== -1);

assert.ok(src.indexOf("action !== 'ban' && action !== 'unban'") !== -1);
assert.ok(src.indexOf("ban_duration: 'none'") !== -1);
assert.ok(src.indexOf('prepare_account_ban') !== -1);
assert.ok(src.indexOf('cancelSubscriptionNow') !== -1);
assert.ok(src.indexOf("idempotencyKey: 'admin-ban-'") !== -1);
assert.ok(src.indexOf('https://api.resend.com/emails') !== -1);

async function main() {
  const cors = await import(path.join(root, 'supabase/functions/_shared/billing-cors.mjs'));
  const guard = await import(path.join(root, 'supabase/functions/_shared/billing-guard.mjs'));

  const allowed = cors.preflightResponse('https://coachtrainerapp.com');
  assert.strictEqual(allowed.status, 204);
  assert.strictEqual(allowed.headers.get('access-control-allow-origin'), 'https://coachtrainerapp.com');
  const local = cors.preflightResponse('http://127.0.0.1:8787');
  assert.strictEqual(local.status, 204);
  const denied = cors.preflightResponse('https://evil.example');
  assert.strictEqual(denied.status, 403);

  const wrapped = cors.applyCors(
    new Request('https://coachtrainerapp.com/fn', { headers: { origin: 'https://coachtrainerapp.com' } }),
    new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
  );
  assert.strictEqual(wrapped.status, 200);
  assert.strictEqual(wrapped.headers.get('access-control-allow-origin'), 'https://coachtrainerapp.com');

  assert.throws(function () {
    guard.assertStripeKeyAllowed('', 'true');
  }, /Stripe is not configured/);
  assert.throws(function () {
    guard.assertStripeKeyAllowed('sk_' + 'live_example', 'true');
  }, /TEST_MODE/);
  guard.assertStripeKeyAllowed('sk_' + 'test_example', 'true');

  const calls = [];
  const stripe = {
    subscriptions: {
      retrieve: async function (id) {
        calls.push(['retrieve', id]);
        return { id: id, status: 'active' };
      },
      cancel: async function (id, params, opts) {
        calls.push(['cancel', id, params, opts]);
        return { id: id, status: 'canceled' };
      }
    }
  };

  async function cancelSubscriptionNow(client, subId) {
    if (!subId) return false;
    const loaded = await client.subscriptions.retrieve(subId);
    const status = loaded && loaded.status ? loaded.status : '';
    if (status === 'canceled' || status === 'incomplete_expired') return false;
    await client.subscriptions.cancel(
      subId,
      { prorate: false, invoice_now: false },
      { idempotencyKey: 'admin-ban-' + subId + '-stub' }
    );
    return true;
  }

  async function banStub(setup) {
    const profile = {
      banned_at: null,
      ban_reason: null,
      plan_end_email_kind: null,
      stripe_subscription_id: setup.subId || null
    };
    const updates = [];
    updates.push({ banned_at: 'now', ban_reason: setup.reason, plan_end_email_kind: 'banned' });
    let stripeCanceled = false;
    if (profile.stripe_subscription_id) {
      try {
        stripeCanceled = await cancelSubscriptionNow(setup.stripe, profile.stripe_subscription_id);
      } catch (_err) {
        updates.push({
          banned_at: profile.banned_at,
          ban_reason: profile.ban_reason,
          plan_end_email_kind: profile.plan_end_email_kind
        });
        return { status: 502, error: 'Could not cancel the active Stripe subscription. Ban was rolled back.', updates: updates };
      }
    }
    updates.push({
      banned_at: 'now',
      listed: false,
      membership: profile.stripe_subscription_id ? 'none' : undefined
    });
    return { status: 200, banned: true, stripeCanceled: stripeCanceled, updates: updates };
  }

  async function unbanStub() {
    return {
      status: 200,
      unbanned: true,
      auth: { ban_duration: 'none' },
      profile: { banned_at: null, ban_reason: null }
    };
  }

  const banned = await banStub({ stripe: stripe, subId: 'sub_payer001', reason: 'spam' });
  assert.strictEqual(banned.status, 200);
  assert.strictEqual(banned.banned, true);
  assert.strictEqual(banned.stripeCanceled, true);
  assert.deepStrictEqual(calls[0], ['retrieve', 'sub_payer001']);
  assert.strictEqual(calls[1][0], 'cancel');
  assert.strictEqual(calls[1][2].prorate, false);
  assert.strictEqual(calls[1][2].invoice_now, false);

  const failingStripe = {
    subscriptions: {
      retrieve: async function () { return { status: 'active' }; },
      cancel: async function () { throw new Error('stripe down'); }
    }
  };
  const rolled = await banStub({ stripe: failingStripe, subId: 'sub_payer001', reason: 'spam' });
  assert.strictEqual(rolled.status, 502);
  assert.strictEqual(rolled.updates[1].banned_at, null);

  const noSub = await banStub({ stripe: stripe, reason: 'spam' });
  assert.strictEqual(noSub.status, 200);
  assert.strictEqual(noSub.stripeCanceled, false);

  const unbanned = await unbanStub();
  assert.strictEqual(unbanned.status, 200);
  assert.strictEqual(unbanned.unbanned, true);
  assert.strictEqual(unbanned.auth.ban_duration, 'none');
  assert.strictEqual(unbanned.profile.banned_at, null);

  console.log('admin ban user ok');
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});

// Membership rules without a network: node tests/membership.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Mem = require('../membership.js');

const byId = {};
Mem.TIERS.forEach(function (t) { byId[t.id] = t; });
assert.deepStrictEqual(Object.keys(byId).sort(), ['enthusiast', 'free_client', 'master_trainer', 'trainer']);

assert.strictEqual(byId.free_client.name, 'Free Client');
assert.strictEqual(byId.free_client.priceLabel, 'Free');
assert.strictEqual(byId.free_client.priceCents, 0);
assert.strictEqual(byId.free_client.inviteOnly, true);
assert.strictEqual(byId.free_client.paysInApp, false);
assert.strictEqual(byId.free_client.value, 'Join with an invite from your trainer.');
assert.deepStrictEqual(byId.free_client.available, [
  'Add a photo and bio to your profile',
  'Get personalized workouts and programs from your trainer',
  'Run your sessions from your program calendar, solo or with your trainer',
  'Message your trainer',
  'Find a trainer near you or online in the Trainer Hub, and send a message request',
  'Keep all your data if you switch trainers',
  'View your workout history',
  'Follow custom tracking dashboards set up by your trainer',
  'Track solo sessions and sessions with your trainer'
]);
assert.deepStrictEqual(byId.free_client.comingSoon, []);
byId.free_client.available.forEach(function (line) {
  assert.strictEqual(byId.free_client.comingSoon.indexOf(line), -1);
});
assert.strictEqual(byId.free_client.cta, undefined);
assert.strictEqual(byId.free_client.available.indexOf(byId.free_client.value), -1);
assert.strictEqual(byId.free_client.recommended, false);
assert.strictEqual(Mem.canSelectIntended('free_client'), false);

assert.strictEqual(byId.enthusiast.name, 'Enthusiast');
assert.strictEqual(byId.enthusiast.priceLabel, '$9.99');
assert.strictEqual(byId.enthusiast.priceCents, 999);
assert.strictEqual(byId.enthusiast.standardPriceLabel, '$19.99');
assert.strictEqual(byId.enthusiast.standardPriceCents, 1999);
assert.strictEqual(byId.enthusiast.oldPriceLabel, undefined);
assert.strictEqual(byId.enthusiast.oldPriceCents, undefined);
assert.strictEqual(byId.enthusiast.beta, true);
assert.strictEqual(byId.enthusiast.workoutCap, 6);
assert.strictEqual(byId.enthusiast.clientCap, null);
assert.strictEqual(byId.enthusiast.value, 'Build your own training, and still work with a coach if you have one.');
assert.strictEqual(byId.enthusiast.includes, 'Everything in the Free Client subscription, plus:');
assert.strictEqual(byId.enthusiast.available.indexOf(byId.enthusiast.includes), -1);
assert.deepStrictEqual(byId.enthusiast.available, [
  'Build workouts with sets and reps, intervals, timers, cardio, and supersets',
  'Create your own exercises, rename them, and add an image',
  'Access animations in the exercise library',
  'Save up to 6 of your own workouts',
  'Plan your training on a program calendar',
  'See your progress on a live tracking dashboard',
  'Share your workouts and tracking with your trainer',
  'Join the Trainer Hub forum'
]);
assert.deepStrictEqual(byId.enthusiast.comingSoon, []);
assert.strictEqual(byId.enthusiast.highlight, undefined);
assert.strictEqual(byId.enthusiast.cta, 'Choose Enthusiast');
assert.strictEqual(Mem.priceLine(byId.enthusiast), '$9.99 / month');
assert.strictEqual(Mem.priceLine(byId.enthusiast, true), '$9.99 / month');
assert.strictEqual(Mem.priceLine(byId.enthusiast, false), '$19.99 / month');
assert.strictEqual(Mem.canSelectIntended('enthusiast'), true);

assert.strictEqual(byId.trainer.name, 'Trainer');
assert.strictEqual(byId.trainer.priceLabel, '$19.99');
assert.strictEqual(byId.trainer.priceCents, 1999);
assert.strictEqual(byId.trainer.standardPriceLabel, '$39.99');
assert.strictEqual(byId.trainer.standardPriceCents, 3999);
assert.strictEqual(byId.trainer.oldPriceLabel, undefined);
assert.strictEqual(byId.trainer.oldPriceCents, undefined);
assert.strictEqual(byId.trainer.beta, true);
assert.strictEqual(byId.trainer.clientCap, 15);
assert.strictEqual(byId.trainer.recommended, true);
assert.strictEqual(byId.trainer.value, 'Coach your clients from the workout to the calendar.');
assert.strictEqual(byId.trainer.cta, 'Choose Trainer');
assert.deepStrictEqual(byId.trainer.available, [
  'Build workouts with sets and reps, intervals, timers, cardio, and supersets',
  'Create your own exercises, rename them, and add an image',
  'Access animations in the exercise library',
  'Send workouts and programs to clients and enthusiasts',
  'Plan solo sessions and sessions you attend on a shared calendar',
  'Review the sessions an enthusiast shares with you',
  'Build and share custom tracking dashboards for each client',
  'Message your clients',
  'Invite up to 15 clients and enthusiasts',
  'Keep your workouts if either of you ends the connection',
  'Add a photo, bio, and a private service-location pin. Only your city and state are shown.',
  'Get found in Trainer Hub search for in-person training, online training, or both',
  'Accept message requests from new clients and enthusiasts',
  'Join the Trainer Hub forum'
]);
assert.deepStrictEqual(byId.trainer.comingSoon, []);
assert.strictEqual(byId.trainer.highlight, 'Get found in the Trainer Hub by clients who have trained with a coach');
byId.trainer.comingSoon.forEach(function (line) { assert.strictEqual(byId.trainer.available.indexOf(line), -1); });
assert.strictEqual(byId.trainer.available.indexOf(byId.trainer.highlight), -1);
assert.strictEqual(Mem.canSelectIntended('trainer'), true);
assert.strictEqual(Mem.priceLine(byId.trainer), '$19.99 / month');
assert.strictEqual(Mem.priceLine(byId.trainer, true), '$19.99 / month');
assert.strictEqual(Mem.priceLine(byId.trainer, false), '$39.99 / month');

assert.strictEqual(byId.master_trainer.name, 'Master Trainer');
assert.strictEqual(byId.master_trainer.priceLabel, '$29.99');
assert.strictEqual(byId.master_trainer.priceCents, 2999);
assert.strictEqual(byId.master_trainer.standardPriceLabel, '$59.99');
assert.strictEqual(byId.master_trainer.standardPriceCents, 5999);
assert.strictEqual(byId.master_trainer.oldPriceLabel, undefined);
assert.strictEqual(byId.master_trainer.oldPriceCents, undefined);
assert.strictEqual(byId.master_trainer.beta, true);
assert.strictEqual(byId.master_trainer.clientCap, 30);
assert.strictEqual(byId.master_trainer.value, 'Coach a larger roster.');
assert.strictEqual(byId.master_trainer.cta, 'Choose Master Trainer');
assert.strictEqual(byId.master_trainer.includes, 'Everything in the Trainer subscription, plus:');
assert.strictEqual(byId.master_trainer.available.indexOf(byId.master_trainer.includes), -1);
assert.strictEqual(byId.master_trainer.comingSoon.indexOf(byId.master_trainer.includes), -1);
assert.deepStrictEqual(byId.master_trainer.available, [
  'Invite up to 30 clients and enthusiasts',
  'Show a verified certification on your profile',
  'Group circuit training with tracking',
  'Create group speed and agility drills'
]);
assert.deepStrictEqual(byId.master_trainer.comingSoon, []);
assert.strictEqual(byId.master_trainer.highlight, 'Get found in the Trainer Hub by clients who have trained with a coach');
assert.strictEqual(byId.master_trainer.recommended, false);
assert.strictEqual(Mem.priceLine(byId.master_trainer), '$29.99 / month');
assert.strictEqual(Mem.priceLine(byId.master_trainer, true), '$29.99 / month');
assert.strictEqual(Mem.priceLine(byId.master_trainer, false), '$59.99 / month');
assert.strictEqual(Mem.canSelectIntended('master_trainer'), true);

['enthusiast', 'trainer', 'master_trainer'].forEach(function (id) {
  var tier = byId[id];
  var seen = {};
  tier.available.concat(tier.comingSoon).forEach(function (line) {
    assert.ok(line && /^[A-Z]/.test(line), id + ' line starts plainly: ' + line);
    assert.strictEqual(seen[line], undefined, id + ' repeats: ' + line);
    seen[line] = true;
  });
  if (tier.highlight) {
    assert.strictEqual(seen[tier.highlight], undefined);
    assert.strictEqual(tier.comingSoon.indexOf(tier.highlight), -1);
  }
});
assert.ok(byId.master_trainer.available.indexOf('Invite up to 15 clients and enthusiasts') === -1);
assert.strictEqual(byId.free_client.available.indexOf('Access animations in the exercise library'), -1);
assert.strictEqual(byId.master_trainer.available.indexOf('Access animations in the exercise library'), -1);
assert.ok(byId.enthusiast.available.indexOf('Access animations in the exercise library') >= 0);
assert.ok(byId.trainer.available.indexOf('Access animations in the exercise library') >= 0);
assert.ok(fs.readFileSync(path.join(__dirname, '../membership.js'), 'utf8').indexOf('Search 1,300+ exercises') < 0);
assert.strictEqual(byId.free_client.beta, undefined);
assert.strictEqual(byId.free_client.oldPriceLabel, undefined);
assert.strictEqual(byId.free_client.oldPriceCents, undefined);
assert.strictEqual(byId.free_client.standardPriceLabel, undefined);
assert.strictEqual(byId.free_client.includes, undefined);
assert.strictEqual(Mem.priceLine(byId.free_client), 'Free');
assert.strictEqual(Mem.priceLine(byId.free_client, false), 'Free');
assert.strictEqual(byId.trainer.includes, undefined);
const css = fs.readFileSync(path.join(__dirname, '../style.css'), 'utf8');
assert.ok(css.indexOf('.plan .includes{margin:4px 0 2px;font-size:13px;font-weight:700;line-height:1.35;color:#2563eb}') !== -1);
assert.ok(css.indexOf('.plan .soon{margin:12px 0 2px;font-size:13px;font-weight:700;color:#6b7280}') !== -1);

assert.strictEqual(Mem.canSelectIntended('none'), false);
assert.strictEqual(Mem.canSelectIntended(''), false);

var picked = { membership: Mem.NONE, intended_plan: 'enthusiast' };
assert.deepStrictEqual(Mem.entitlements(picked), { active: false, tier: null, workoutCap: null, clientCap: null });
assert.strictEqual(Mem.isActive(picked, 'enthusiast'), false);

var paid = { membership: 'enthusiast', intended_plan: 'enthusiast' };
assert.strictEqual(Mem.entitlements(paid).active, true);
assert.strictEqual(Mem.entitlements(paid).workoutCap, 6);
assert.strictEqual(Mem.entitlements(paid).clientCap, null);

assert.strictEqual(Mem.entitlements({ membership: 'trainer' }).clientCap, 15);
assert.strictEqual(Mem.entitlements({ membership: 'master_trainer' }).clientCap, 30);
assert.strictEqual(Mem.entitlements({ membership: 'free_client' }).active, true);
assert.strictEqual(Mem.entitlements({ membership: 'free_client' }).workoutCap, null);
assert.strictEqual(Mem.entitlements({ membership: 'free_client' }).tier.inviteOnly, true);

assert.strictEqual(Mem.hasDesignated(null), false);
assert.strictEqual(Mem.hasDesignated({ membership: 'none', intended_plan: null }), false);
assert.strictEqual(Mem.hasDesignated({ membership: 'none', intended_plan: 'free_client' }), false);
assert.strictEqual(Mem.hasDesignated({ membership: 'none', intended_plan: 'enthusiast' }), true);
assert.strictEqual(Mem.hasDesignated({ membership: 'free_client', intended_plan: null }), true);
assert.strictEqual(Mem.hasDesignated({ membership: 'trainer' }), true);

assert.strictEqual(Mem.activePaidPlan(null), null);
assert.strictEqual(Mem.activePaidPlan({ membership: 'none', billing_status: 'active' }), null);
assert.strictEqual(Mem.activePaidPlan({ membership: 'free_client', billing_status: 'active' }), null);
assert.strictEqual(Mem.activePaidPlan({ membership: 'trainer' }), null);
assert.strictEqual(Mem.activePaidPlan({ membership: 'trainer', billing_status: null }), null);
assert.strictEqual(Mem.activePaidPlan({ membership: 'trainer', billing_status: 'canceled' }), null);
assert.strictEqual(Mem.activePaidPlan({ membership: 'trainer', billing_status: 'incomplete' }), null);
assert.strictEqual(Mem.activePaidPlan({ membership: 'trainer', billing_status: 'unpaid' }), null);
assert.strictEqual(Mem.activePaidPlan({ membership: 'enthusiast', billing_status: 'active' }), 'enthusiast');
assert.strictEqual(Mem.activePaidPlan({ membership: 'trainer', billing_status: 'past_due' }), null);
assert.strictEqual(Mem.activePaidPlan({ membership: 'trainer', billing_status: 'unpaid' }), null);
assert.strictEqual(Mem.hasDesignated({ membership: 'trainer', billing_status: 'past_due' }), false);
assert.strictEqual(Mem.hasDesignated({ membership: 'trainer', billing_status: 'unpaid' }), false);
assert.strictEqual(Mem.hasDesignated({ membership: 'free_client', billing_status: 'past_due' }), true);
assert.strictEqual(Mem.entitlements({ membership: 'trainer', billing_status: 'past_due' }).active, false);
var holdNow = Date.parse('2026-11-26T12:00:00Z');
assert.strictEqual(Mem.dataHoldLine({ membership: 'none', plan_ended_at: '2026-11-20T12:00:00Z' }, holdNow), Mem.HOLD_LINE);
assert.strictEqual(Mem.dataHoldLine({ membership: 'none', plan_ended_at: '2026-11-01T12:00:00Z' }, holdNow), '');
assert.strictEqual(Mem.dataHoldLine({ membership: 'none', plan_ended_at: null }, holdNow), '');
assert.strictEqual(Mem.dataHoldLine({ membership: 'free_client', plan_ended_at: '2026-11-20T12:00:00Z' }, holdNow), '');
assert.strictEqual(Mem.dataHoldLine({ membership: 'trainer', billing_status: 'active', plan_ended_at: '2026-11-20T12:00:00Z' }, holdNow), '');
assert.strictEqual(Mem.activePaidPlan({ membership: 'master_trainer', billing_status: 'trialing' }), 'master_trainer');
assert.strictEqual(Mem.isTrialPlan('trainer'), true);
assert.strictEqual(Mem.isTrialPlan('master_trainer'), true);
assert.strictEqual(Mem.isTrialPlan('enthusiast'), false);
assert.strictEqual(Mem.trialStatusLine({ membership: 'trainer', billing_status: 'trialing', trial_ends_at: '2027-01-04T12:00:00.000Z' }, Date.parse('2026-12-21T00:00:00Z')), 'Trainer · 2-week free trial · Ends Jan 4');
assert.strictEqual(Mem.trialStatusLine({ membership: 'master_trainer', billing_status: 'trialing', trial_ends_at: '2027-01-04T12:00:00.000Z' }, Date.parse('2026-12-21T00:00:00Z')), 'Master Trainer · 2-week free trial · Ends Jan 4');
assert.strictEqual(Mem.trialStatusLine({ membership: 'trainer', billing_status: 'active', trial_ends_at: '2027-01-04T12:00:00.000Z' }, Date.parse('2026-12-21T00:00:00Z')), '');
var endsNow = Date.parse('2026-11-27T00:00:00Z');
assert.strictEqual(Mem.planEndsLabel('2026-12-27T12:00:00.000Z', endsNow), 'Ends Dec 27');
assert.strictEqual(Mem.planEndsLabel('2026-01-05T00:00:00.000Z', Date.parse('2025-12-01T00:00:00Z')), 'Ends Jan 5');
assert.strictEqual(Mem.planEndsLabel('2026-11-27T00:00:00.000Z', endsNow), '');
assert.strictEqual(Mem.planEndsLabel('2026-11-26T00:00:00.000Z', endsNow), '');
assert.strictEqual(Mem.planEndsLabel(null, endsNow), '');
assert.strictEqual(Mem.planEndsLabel('', endsNow), '');
assert.strictEqual(Mem.planEndsLabel('not-a-date', endsNow), '');

assert.strictEqual(byId.enthusiast.standardPriceLabel, '$19.99');
assert.strictEqual(byId.enthusiast.standardPriceCents, 1999);
assert.strictEqual(byId.trainer.standardPriceLabel, '$39.99');
assert.strictEqual(byId.trainer.standardPriceCents, 3999);
assert.strictEqual(byId.master_trainer.standardPriceLabel, '$59.99');
assert.strictEqual(byId.master_trainer.standardPriceCents, 5999);
assert.strictEqual(byId.enthusiast.value, 'Build your own training, and still work with a coach if you have one.');
assert.strictEqual(byId.trainer.value, 'Coach your clients from the workout to the calendar.');
assert.strictEqual(byId.master_trainer.value, 'Coach a larger roster.');
assert.strictEqual(byId.free_client.value, 'Join with an invite from your trainer.');
assert.strictEqual(Mem.payable(byId.trainer, true).label, '$19.99');
assert.strictEqual(Mem.payable(byId.trainer, true).cents, 1999);
assert.strictEqual(Mem.payable(byId.master_trainer, true).label, byId.master_trainer.priceLabel);
assert.strictEqual(Mem.payable(byId.enthusiast, false).label, '$19.99');
assert.strictEqual(Mem.payable(byId.trainer, false).cents, 3999);
assert.strictEqual(Mem.payable(byId.master_trainer, false).label, '$59.99');
var graceAt = Date.parse('2026-11-25T18:00:00Z');
assert.strictEqual(Mem.betaLockValid({ beta_locked: true }, graceAt), true);
assert.strictEqual(Mem.betaLockValid({ beta_locked: true, plan_ended_at: '2026-11-11T18:00:00Z' }, graceAt), true);
assert.strictEqual(Mem.betaLockValid({ beta_locked: true, plan_ended_at: '2026-11-10T17:59:59Z' }, graceAt), false);
assert.strictEqual(Mem.betaLockValid({ beta_locked: false, plan_ended_at: '2026-11-01T18:00:00Z' }, graceAt), false);
assert.strictEqual(Mem.payable(byId.free_client, true), null);
assert.ok(Mem.payable(byId.master_trainer, true).cents > Mem.payable(byId.trainer, true).cents);
assert.ok(Mem.payable(byId.trainer, true).cents > Mem.payable(byId.enthusiast, true).cents);

// Card order lives in drawSubscriptions: available list, then Trainer Hub highlight.
(function () {
  var src = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  var start = src.indexOf('function drawSubscriptions(');
  var end = src.indexOf('function renderSimpleAccount(');
  assert.ok(start > 0 && end > start);
  var body = src.slice(start, end);
  var listAt = body.indexOf('t.available.forEach');
  var hubAt = body.indexOf("'<div class=\"hub\">");
  assert.ok(listAt > 0 && hubAt > listAt);
  assert.ok(body.indexOf('if (t.comingSoon.length)') !== -1);
  assert.deepStrictEqual(byId.master_trainer.comingSoon, []);
  assert.strictEqual(body.indexOf("'<p class=\"invite\">'"), -1, 'no "Free with your trainer\'s invite code." line');
  var inviteOnlyAt = body.lastIndexOf('if (t.inviteOnly)');
  var cardAt = body.indexOf('fcInnerHtml()', inviteOnlyAt);
  assert.ok(inviteOnlyAt > hubAt && cardAt > inviteOnlyAt);
})();

console.log('MEMBERSHIP OK');

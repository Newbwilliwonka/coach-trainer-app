// Approval switch (app_settings.approval_removed), invite rights, and the test
// discount allowlist. Local Postgres only.
// node tests/approval-switch-sql.test.js
const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const name = '20261213150000_approval_switch.sql';
const text = fs.readFileSync(path.join(root, 'supabase/migrations', name), 'utf8');
assert.ok(text.indexOf('approval_removed boolean not null default false') > 0, 'switch starts off');
assert.ok(!/drop\s+(column|function|table)/i.test(text), 'nothing is dropped');
assert.ok(text.indexOf('allow_promotion_codes') === -1);

function run(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db, '-f', filePath || '-'];
  return spawnSync('sudo', args, filePath ? { encoding: 'utf8' } : { encoding: 'utf8', input: sql });
}
function psql(db, sql, filePath) {
  const res = run(db, sql, filePath);
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }
  return (res.stdout || '').trim();
}
function last(out) {
  const lines = out.split('\n').filter(function (l) { return l && l !== 'BEGIN' && l !== 'COMMIT' && l !== 'SET'; });
  return lines[lines.length - 1];
}
function fails(db, sql, pattern) {
  const res = run(db, sql);
  assert.notStrictEqual(res.status, 0, 'expected an error from: ' + sql);
  if (pattern) assert.ok(pattern.test(res.stderr), 'error ' + JSON.stringify(res.stderr) + ' should match ' + pattern);
}

const db = 'wb_approval_switch_test';
psql('postgres', 'drop database if exists ' + db + ';\ncreate database ' + db + ';\n');
psql(db, [
  "do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;",
  "do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;",
  "do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;",
  'create schema if not exists auth;',
  'create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);',
  'create or replace function auth.uid() returns uuid language sql stable as $$',
  "  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;",
  '$$;',
  'grant usage on schema auth to authenticated, anon, service_role;',
  'grant execute on function auth.uid() to authenticated, anon, service_role;'
].join('\n'));

const files = fs.readdirSync(path.join(root, 'supabase/migrations')).filter(function (f) { return f.endsWith('.sql'); }).sort();
assert.ok(files.indexOf(name) !== -1);
files.forEach(function (f) { psql(db, null, path.join(root, 'supabase/migrations', f)); });
// Safe to run again.
psql(db, null, path.join(root, 'supabase/migrations', name));

function id(n) { return '00000000-0000-4000-8000-' + String(n).padStart(12, '0'); }
const P = {
  admin: id(1), oldOk: id(2), paidT: id(3), unpaidT: id(4), compT: id(5), fc: id(6), paidE: id(7),
  fresh: id(8), fresh2: id(9), fresh3: id(10), lapsedT: id(11), paidMT: id(12), compE: id(13), tester: id(14),
  pickedE: id(20), pickedE2: id(21), pickedE3: id(22), pickedT: id(23), pastDue: id(24), incompleteE: id(25), noBilling: id(26), fcOnly: id(27)
};
function q(v) { return "'" + v + "'"; }
const seed = ["insert into public.admins (email) values ('admin@example.com') on conflict do nothing;"];
Object.keys(P).forEach(function (k) {
  seed.push('insert into auth.users (id, email) values (' + q(P[k]) + ', ' + q(k.toLowerCase() + '@example.com') + ');');
});
seed.push(
  "update auth.users set email = 'admin@example.com' where id = " + q(P.admin) + ';',
  "update public.profiles set display_name = 'Person';",
  'update public.profiles set access_approved = true where id in (' + [P.oldOk, P.unpaidT, P.compT, P.lapsedT, P.compE].map(q).join(', ') + ');',
  "update public.profiles set membership = 'trainer', billing_status = 'active', stripe_customer_id = 'cus_A3', stripe_subscription_id = 'sub_A3' where id = " + q(P.paidT) + ';',
  "update public.profiles set membership = 'master_trainer', billing_status = 'active', stripe_customer_id = 'cus_A12', stripe_subscription_id = 'sub_A12' where id = " + q(P.paidMT) + ';',
  "update public.profiles set intended_plan = 'trainer' where id = " + q(P.unpaidT) + ';',
  "update public.profiles set membership = 'trainer', complimentary = true where id = " + q(P.compT) + ';',
  "update public.profiles set membership = 'enthusiast', complimentary = true where id = " + q(P.compE) + ';',
  "update public.profiles set membership = 'free_client' where id = " + q(P.fc) + ';',
  "update public.profiles set membership = 'enthusiast', billing_status = 'active', stripe_customer_id = 'cus_A7', stripe_subscription_id = 'sub_A7' where id = " + q(P.paidE) + ';',
  "update public.profiles set membership = 'trainer', billing_status = 'canceled', stripe_customer_id = 'cus_A11', stripe_subscription_id = 'sub_A11' where id = " + q(P.lapsedT) + ';',
  "update public.profiles set intended_plan = 'enthusiast' where id in (" + [P.pickedE, P.pickedE2, P.pickedE3].map(q).join(', ') + ');',
  "update public.profiles set intended_plan = 'master_trainer' where id = " + q(P.pickedT) + ';',
  "update public.profiles set membership = 'trainer', billing_status = 'past_due', stripe_customer_id = 'cus_A24', stripe_subscription_id = 'sub_A24' where id = " + q(P.pastDue) + ';',
  "update public.profiles set membership = 'enthusiast', billing_status = 'incomplete', stripe_customer_id = 'cus_A25', stripe_subscription_id = 'sub_A25' where id = " + q(P.incompleteE) + ';',
  "update public.profiles set membership = 'enthusiast' where id = " + q(P.noBilling) + ';'
);
psql(db, seed.join('\n'));

function approved(who) { return psql(db, 'select private.is_approved(' + q(who) + ');'); }
function as(who, sql) {
  return 'begin;\nselect set_config(' + q('request.jwt.claim.sub') + ', ' + q(who) + ', true);\nset local role authenticated;\n' + sql + '\ncommit;\n';
}
function invite(who) {
  const out = psql(db, as(who, "select public.invite_create() ->> 'code';"));
  const codes = out.split('\n').filter(function (l) { return /^[A-Z0-9]{8}$/.test(l); });
  assert.strictEqual(codes.length, 1, 'one code from ' + out);
  return codes[0];
}
function membership(who) { return psql(db, 'select membership from public.profiles where id = ' + q(who) + ';'); }
function attach(who, code) { return 'select public.invite_attach(' + q(who) + ', ' + q(code) + ', true);'; }

// ---- Switch OFF: the approval gate is exactly as before.
assert.strictEqual(psql(db, 'select approval_removed from public.app_settings where id = 1;'), 'f', 'ships off');
assert.strictEqual(psql(db, 'select public.approval_removed();'), 'f');
const offExpect = { admin: 't', oldOk: 't', paidT: 'f', unpaidT: 't', compT: 't', fc: 'f', paidE: 'f', fresh: 'f', lapsedT: 't', compE: 't' };
Object.keys(offExpect).forEach(function (k) { assert.strictEqual(approved(P[k]), offExpect[k], 'off: ' + k); });
// An unpaid "Trainer" (intended_plan only) can still invite while OFF, as today.
const offCodeUnpaid = invite(P.unpaidT);
// A complimentary account with no Trainer role still cannot invite while OFF, as today.
fails(db, as(P.compE, 'select public.invite_create();'), /Only a Trainer or Master Trainer/);
// Joining as a Free Client is not available while OFF.
fails(db, as(P.pickedE, 'select public.join_as_free_client();'), /not available yet/);
// Admin list and approve tool still work while OFF.
assert.ok(Number(last(psql(db, as(P.admin, 'select count(*) from public.admin_access_accounts();')))) >= 10);
psql(db, as(P.admin, 'select public.access_set(' + q(P.fresh3) + ', true);'));
assert.strictEqual(approved(P.fresh3), 't');
psql(db, as(P.admin, 'select public.access_set(' + q(P.fresh3) + ', false);'));
assert.strictEqual(approved(P.fresh3), 'f');
// Checkout hold still needs approval while OFF.
fails(db, 'select public.beta_reservation_hold(' + q(P.fresh) + ", 'trainer');", /after an admin approves/);
// account_access mirrors the gate.
assert.strictEqual(last(psql(db, as(P.oldOk, 'select public.account_access()::text;'))), '{"full_access": true, "approval_removed": false, "can_join_free_client": false}');
assert.strictEqual(last(psql(db, as(P.paidT, 'select public.account_access()::text;'))), '{"full_access": false, "approval_removed": false, "can_join_free_client": false}');

// Only the admin can flip it. The column is not readable or writable directly.
fails(db, as(P.paidT, 'select public.set_approval_removed(true);'), /Only the admin/);
fails(db, as(P.oldOk, 'update public.app_settings set approval_removed = true where id = 1;'), /permission denied/);
fails(db, as(P.oldOk, 'select public.access_allowed(' + q(P.oldOk) + ');'), /permission denied|not available/);
psql(db, as(P.admin, 'select public.set_approval_removed(true);'));
assert.strictEqual(psql(db, 'select public.approval_removed();'), 't');
assert.strictEqual(psql(db, 'select public.access_allowed(' + q(P.paidT) + ')::text;'), '{"allowed": true, "approval_removed": true}');

// ---- Switch ON.
const onExpect = { admin: 't', oldOk: 'f', paidT: 't', unpaidT: 'f', compT: 't', fc: 't', paidE: 't', fresh: 'f', lapsedT: 'f', paidMT: 't', compE: 't' };
Object.keys(onExpect).forEach(function (k) { assert.strictEqual(approved(P[k]), onExpect[k], 'on: ' + k); });
assert.strictEqual(last(psql(db, as(P.fresh, 'select public.account_access()::text;'))), '{"full_access": false, "approval_removed": true, "can_join_free_client": false}');
assert.strictEqual(last(psql(db, as(P.paidT, 'select public.account_access()::text;'))), '{"full_access": true, "approval_removed": true, "can_join_free_client": false}');

// Admin approval list and tool refuse calls.
fails(db, as(P.admin, 'select count(*) from public.admin_access_accounts();'), /Approval was removed/);
fails(db, as(P.admin, 'select public.access_set(' + q(P.fresh) + ', true);'), /Approval was removed/);

// Anyone signed in can start checkout (the hold no longer needs approval).
assert.ok(psql(db, 'select public.beta_reservation_hold(' + q(P.fresh) + ", 'trainer') ->> 'cohort';").length > 0);

// Invite rights: unpaid "Trainer" by intended_plan cannot invite; lapsed Trainer and Enthusiast cannot.
fails(db, as(P.unpaidT, 'select public.invite_create();'), /Only a Trainer or Master Trainer/);
fails(db, as(P.lapsedT, 'select public.invite_create();'), /Only a Trainer or Master Trainer/);
fails(db, as(P.paidE, 'select public.invite_create();'), /Only a Trainer or Master Trainer/);
// Complimentary Trainer, paid Trainer and paid Master Trainer can.
const compCode = invite(P.compT);
const paidCode = invite(P.paidT);
invite(P.paidMT);

// A code made by the unpaid Trainer while OFF is not honored now.
fails(db, attach(P.fresh, offCodeUnpaid), /That invite could not be used/);
assert.strictEqual(membership(P.fresh), 'none');
assert.strictEqual(approved(P.fresh), 'f');

// A valid code from a paying Trainer lets a Free Client in.
psql(db, attach(P.fresh, paidCode));
assert.strictEqual(membership(P.fresh), 'free_client');
assert.strictEqual(approved(P.fresh), 't');
// Used code: refused.
fails(db, attach(P.fresh2, paidCode), /That invite could not be used/);
// Bad code: refused.
fails(db, attach(P.fresh2, 'ZZZZZZZZ'), /That invite could not be used/);
// Expired code: refused.
const expiring = invite(P.paidMT);
psql(db, "update public.invites set expires_at = now() - interval '1 minute' where code = " + q(expiring) + ';');
fails(db, attach(P.fresh2, expiring), /That invite could not be used/);
assert.strictEqual(approved(P.fresh2), 'f');
// A complimentary inviter's code works at sign-up (handle_new_user).
const signup = id(50);
psql(db, 'insert into auth.users (id, email, raw_user_meta_data) values (' + q(signup) + ", 'signup@example.com', jsonb_build_object('invite_code', " + q(compCode) + '));');
assert.strictEqual(membership(signup), 'free_client');
assert.strictEqual(approved(signup), 't');
// Sign-up with a code from an inviter who stopped paying: account kept, no access.
const lateCode = invite(P.paidT);
psql(db, "update public.profiles set billing_status = 'canceled' where id = " + q(P.paidT) + ';');
const signup2 = id(51);
psql(db, 'insert into auth.users (id, email, raw_user_meta_data) values (' + q(signup2) + ", 'signup2@example.com', jsonb_build_object('invite_code', " + q(lateCode) + '));');
assert.strictEqual(membership(signup2), 'none');
assert.strictEqual(approved(signup2), 'f');
psql(db, "update public.profiles set billing_status = 'active' where id = " + q(P.paidT) + ';');
// Over the cap: a full Trainer's code is refused and no new code is made.
const fullCode = invite(P.paidT);
const fill = [];
for (let i = 0; i < 15; i++) {
  const c = id(100 + i);
  fill.push('insert into auth.users (id, email) values (' + q(c) + ', ' + q('c' + i + '@example.com') + ');');
  fill.push('insert into public.trainer_clients (trainer_id, client_id) values (' + q(P.paidT) + ', ' + q(c) + ');');
}
psql(db, fill.join('\n'));
fails(db, attach(P.fresh2, fullCode), /That invite could not be used/);
assert.strictEqual(last(psql(db, 'begin;\nset local role anon;\nselect public.invite_check(' + q(fullCode) + ');\ncommit;\n')), 'cap');
fails(db, as(P.paidT, 'select public.invite_create();'), /No invite slots left/);
assert.strictEqual(approved(P.fresh2), 'f');

// ---- Complimentary accounts can invite whoever they want (switch ON), cap 30.
const compEnthCode = invite(P.compE);
const rosterComp = last(psql(db, as(P.compE, 'select public.invite_roster()::text;')));
assert.ok(rosterComp.indexOf('"role": "master_trainer"') !== -1 && rosterComp.indexOf('"cap": 30') !== -1, rosterComp);
assert.ok(rosterComp.indexOf('"canCreate": true') !== -1);
const rosterPaid = last(psql(db, as(P.paidMT, 'select public.invite_roster()::text;')));
assert.ok(rosterPaid.indexOf('"cap": 30') !== -1);
fails(db, as(P.pickedE, 'select public.invite_roster();'), /waiting for approval/);
fails(db, as(P.pickedE, 'select public.invite_create();'), /waiting for approval|Only a Trainer/);

// ---- Picked Enthusiast, not paid: no access, until they pay or join as a Free Client.
assert.strictEqual(approved(P.pickedE), 'f');
fails(db, as(P.pickedE, 'select public.join_as_free_client();'), /needs an invite from their trainer/);
assert.strictEqual(membership(P.pickedE), 'none');
assert.strictEqual(last(psql(db, as(P.pickedE, 'select public.account_access()::text;'))), '{"full_access": false, "approval_removed": true, "can_join_free_client": false}');
// ---- Create account asks first (signed out): invite_check.
function check(code) {
  return last(psql(db, 'begin;\nset local role anon;\nselect public.invite_check(' + (code === null ? 'null' : q(code)) + ');\ncommit;\n'));
}
assert.strictEqual(check(compEnthCode), 'ok');
assert.strictEqual(check(compEnthCode.slice(0, 4) + ' - ' + compEnthCode.slice(4).toLowerCase()), 'ok', 'spaces, hyphen and case do not matter');
assert.strictEqual(check('ZZZZ-2222'), 'notFound');
assert.strictEqual(check('ABC'), 'notFound');
assert.strictEqual(check(null), 'notFound');
const checkExpired = invite(P.paidMT);
psql(db, 'update public.invites set expires_at = now() - interval \'1 hour\' where code = ' + q(checkExpired) + ';');
assert.strictEqual(check(checkExpired), 'expired');
const checkCanceled = invite(P.paidMT);
psql(db, as(P.paidMT, 'select public.invite_cancel(' + q(checkCanceled) + ');'));
assert.strictEqual(check(checkCanceled), 'canceled');
assert.strictEqual(psql(db, 'select has_function_privilege(\'anon\', \'public.invite_check(text)\', \'execute\');'), 't');
psql(db, attach(P.pickedE, compEnthCode));
assert.strictEqual(check(compEnthCode), 'used');
assert.strictEqual(membership(P.pickedE), 'none', 'a picked Enthusiast who uses an invite is linked but still unpaid');
assert.strictEqual(approved(P.pickedE), 'f', 'linked is not enough: they must pay or join as a Free Client');
assert.strictEqual(last(psql(db, as(P.pickedE, 'select public.account_access()::text;'))), '{"full_access": false, "approval_removed": true, "can_join_free_client": true}');
psql(db, as(P.pickedE, 'select public.join_as_free_client();'));
assert.strictEqual(membership(P.pickedE), 'free_client');
assert.strictEqual(psql(db, 'select coalesce(intended_plan, \'none\') from public.profiles where id = ' + q(P.pickedE) + ';'), 'none');
assert.strictEqual(approved(P.pickedE), 't');
// Running it again is harmless.
psql(db, as(P.pickedE, 'select public.join_as_free_client();'));
// A link to a trainer who can no longer invite does not count.
psql(db, 'insert into public.trainer_clients (trainer_id, client_id) values (' + q(P.lapsedT) + ', ' + q(P.pickedE2) + ');');
fails(db, as(P.pickedE2, 'select public.join_as_free_client();'), /needs an invite from their trainer/);
assert.strictEqual(approved(P.pickedE2), 'f');
// A picked Trainer or Master Trainer who has not paid cannot join as a Free Client, even when linked.
psql(db, 'insert into public.trainer_clients (trainer_id, client_id) values (' + q(P.compT) + ', ' + q(P.pickedT) + ');');
fails(db, as(P.pickedT, 'select public.join_as_free_client();'), /cannot join as a client/);
assert.strictEqual(approved(P.pickedT), 'f');
fails(db, as(P.unpaidT, 'select public.join_as_free_client();'), /cannot join as a client|needs an invite/);
// A paid member is not changed by it. Signed out gets nothing.
fails(db, as(P.paidE, 'select public.join_as_free_client();'), /not available for your plan/);
fails(db, 'select public.join_as_free_client();', /Sign in first/);
assert.strictEqual(membership(P.paidE), 'enthusiast');

// ---- Nobody gets in without paying, being complimentary, or coming in as a Free Client by an invite.
const sneak = { pickedE3: 'f', pickedE2: 'f', pickedT: 'f', unpaidT: 'f', pastDue: 'f', incompleteE: 'f', noBilling: 'f', lapsedT: 'f', fresh2: 'f' };
Object.keys(sneak).forEach(function (k) { assert.strictEqual(approved(P[k]), sneak[k], 'no sneaking in: ' + k); });
// Signed-in people cannot write their own way in.
['membership = \'free_client\'', 'membership = \'trainer\'', 'billing_status = \'active\'', 'complimentary = true', 'access_approved = true', 'stripe_subscription_id = \'sub_FAKE1\''].forEach(function (setter) {
  const res = run(db, as(P.pickedE3, 'update public.profiles set ' + setter + ' where id = ' + q(P.pickedE3) + ';'));
  const stillOut = approved(P.pickedE3) === 'f';
  assert.ok(res.status !== 0 || stillOut, 'self-update must not grant access: ' + setter);
});
assert.strictEqual(approved(P.pickedE3), 'f');
fails(db, as(P.pickedE3, 'insert into public.trainer_clients (trainer_id, client_id) values (' + q(P.compT) + ', ' + q(P.pickedE3) + ');'), /permission denied|row-level security|violates/);
fails(db, as(P.pickedE3, 'update public.profiles set membership = \'free_client\' where id = ' + q(P.pickedE3) + ';'), /membership changes require/);
// Without a valid code, a sign-up stays out: bad, used, expired and over-cap codes were refused above.
assert.strictEqual(membership(P.pickedE3), 'none');
assert.strictEqual(approved(P.pickedE3), 'f');

// ---- Test discount allowlist.
assert.strictEqual(psql(db, 'select coalesce(public.billing_test_coupon(' + q(P.tester) + "), 'none');"), 'none', 'starts empty');
psql(db, 'insert into private.billing_test_discounts (user_id, coupon_id) values (' + q(P.tester) + ", 'TESTFREE100');");
assert.strictEqual(psql(db, 'select public.billing_test_coupon(' + q(P.tester) + ');'), 'TESTFREE100');
assert.strictEqual(psql(db, 'select coalesce(public.billing_test_coupon(' + q(P.paidT) + "), 'none');"), 'none');
fails(db, as(P.tester, 'select public.billing_test_coupon(' + q(P.tester) + ');'), /permission denied|not available/);
fails(db, as(P.tester, 'select * from private.billing_test_discounts;'), /permission denied/);
fails(db, 'insert into private.billing_test_discounts (user_id, coupon_id) values (' + q(P.paidT) + ", 'bad code;');", /coupon_ok/);

// ---- Switch OFF again: the old gate is back.
psql(db, 'update public.app_settings set approval_removed = false where id = 1;');
Object.keys(offExpect).forEach(function (k) {
  if (k === 'fresh') return;
  assert.strictEqual(approved(P[k]), offExpect[k], 'off again: ' + k);
});
assert.strictEqual(approved(P.fresh), 'f', 'a redeemed Free Client still waits for approval while OFF, as today');
assert.ok(Number(last(psql(db, as(P.admin, 'select count(*) from public.admin_access_accounts();')))) >= 10);
// With the switch OFF an unpaid Trainer's code is honored again, as today.
const offAgain = invite(P.unpaidT);
psql(db, attach(P.fresh2, offAgain));
assert.strictEqual(membership(P.fresh2), 'free_client');

psql('postgres', 'drop database if exists ' + db + ';');
console.log('approval switch sql ok');

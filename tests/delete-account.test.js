// Delete-account copy, Edge Function behavior, and static SQL / legal checks.
// No network and no live project.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const notes = require(path.join(root, 'delete-account.js'));
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261201160000_delete_account.sql'), 'utf8');
const passwordSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261220150000_delete_account_password_check.sql'), 'utf8');
const fn = fs.readFileSync(path.join(root, 'supabase/functions/delete-account/index.ts'), 'utf8');
const shared = fs.readFileSync(path.join(root, 'supabase/functions/_shared/delete-account.mjs'), 'utf8');
const config = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
const privacy = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8');
const terms = fs.readFileSync(path.join(root, 'terms.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const auth = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');

const USER = '44444444-4444-4444-8444-444444444444';
const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

function ids(list) {
  return list.map(function (note) { return note.id; });
}
function byId(list, id) {
  return list.filter(function (note) { return note.id === id; })[0];
}

const free = notes.deleteNotes({ membership: 'free_client' });
assert.deepStrictEqual(ids(free), ['permanent']);
assert.strictEqual(byId(free, 'permanent').text, notes.PERMANENT);
assert.ok(free[0].text.indexOf('Use Download my data in Account settings first if you want a copy.') !== -1);

const enthusiast = notes.deleteNotes({ paidStripe: true, betaLocked: false, membership: 'enthusiast' });
assert.deepStrictEqual(ids(enthusiast), ['permanent', 'billing']);
assert.strictEqual(byId(enthusiast, 'billing').text, notes.BILLING);
assert.ok(byId(enthusiast, 'billing').text.indexOf(notes.BETA) === -1);

const betaTrainer = notes.deleteNotes({ paidStripe: true, betaLocked: true, membership: 'trainer' });
assert.deepStrictEqual(ids(betaTrainer), ['permanent', 'billing', 'clients']);
assert.ok(byId(betaTrainer, 'billing').text.indexOf(notes.BETA) !== -1);
assert.strictEqual(byId(betaTrainer, 'clients').text, notes.CLIENTS);

const comp = notes.deleteNotes({ paidStripe: false, betaLocked: true, membership: 'master_trainer', trainer: true });
assert.deepStrictEqual(ids(comp), ['permanent', 'clients']);
assert.ok(!comp.some(function (note) { return note.id === 'billing'; }));

const compTrainer = notes.deleteNotes({ membership: 'trainer' });
assert.deepStrictEqual(ids(compTrainer), ['permanent', 'clients']);

assert.strictEqual(notes.CONFIRM_WORD, 'DELETE');
assert.strictEqual(notes.canSubmit('', 'DELETE'), false);
assert.strictEqual(notes.canSubmit('secret', ''), false);
assert.strictEqual(notes.canSubmit('secret', 'delete'), true);
assert.strictEqual(notes.canSubmit('secret', ' DELETE'), true);
assert.strictEqual(notes.canSubmit('secret', 'DELETE '), true);
assert.strictEqual(notes.canSubmit('secret', '  DeLeTe  '), true);
assert.strictEqual(notes.canSubmit('secret', '\u00A0DELETE\n'), true);
assert.strictEqual(notes.canSubmit('secret', 'DELETE'), true);
assert.strictEqual(notes.canSubmit('secret', 'DE LETE'), false);
assert.strictEqual(notes.canSubmit('secret', 'DELETE.'), false);
assert.strictEqual(notes.canSubmit('secret', 'ada@example.com'), false);
assert.strictEqual(notes.canSubmit(' ', 'DELETE'), true);
assert.strictEqual(notes.submitHint('', 'DELETE'), 'Enter your password');
assert.strictEqual(notes.submitHint('', 'nope'), 'Enter your password');
assert.strictEqual(notes.submitHint('secret', 'nope'), 'Type DELETE to confirm');
assert.strictEqual(notes.submitHint('secret', 'DELETE '), '');
assert.strictEqual(notes.submitHint('secret', 'delete'), '');
assert.strictEqual(notes.isSubmitHint('Enter your password'), true);
assert.strictEqual(notes.isSubmitHint('Type DELETE to confirm'), true);
assert.strictEqual(notes.isSubmitHint('That password is incorrect.'), false);

assert.strictEqual(notes.graceSpan(new Date(NOW + 3 * 60 * 60 * 1000).toISOString(), NOW), 'less than 24 hours');
assert.strictEqual(notes.graceSpan(new Date(NOW + 30 * 60 * 60 * 1000).toISOString(), NOW), '1 day');
assert.strictEqual(notes.graceSpan(new Date(NOW + 3 * DAY).toISOString(), NOW), '3 days');
assert.strictEqual(notes.graceSpan(new Date(NOW - 1000).toISOString(), NOW), '');

const soon = notes.graceCopy(new Date(NOW + 3 * 60 * 60 * 1000).toISOString(), NOW);
assert.strictEqual(soon.title, 'Your trainer has left Coach Trainer App');
assert.ok(soon.body.indexOf('less than 24 hours') !== -1);
assert.ok(soon.body.indexOf('Your saved workouts and calendar history remain available during this grace period.') !== -1);
const one = notes.graceCopy(new Date(NOW + 30 * 60 * 60 * 1000).toISOString(), NOW);
assert.ok(one.body.indexOf('You have 1 day left') === 0);

assert.strictEqual(notes.graceVisible({ membership: 'free_client', trainer_left_grace_until: new Date(NOW + DAY).toISOString() }, null, NOW), true);
assert.strictEqual(notes.graceVisible({ membership: 'free_client', trainer_left_grace_until: new Date(NOW + DAY).toISOString() }, { trainerId: 't' }, NOW), false);
assert.strictEqual(notes.graceVisible({ membership: 'enthusiast', trainer_left_grace_until: new Date(NOW + DAY).toISOString() }, null, NOW), false);
assert.strictEqual(notes.graceVisible({ membership: 'free_client', trainer_left_grace_until: new Date(NOW - DAY).toISOString() }, null, NOW), false);

[
  'trainer_left_grace_until',
  'interval \'7 days\'',
  'on delete set null',
  'program_entries_author_id_fkey',
  'invites_used_by_fkey',
  'workout_copies_trainer_id_fkey',
  'alter table public.workout_copies alter column trainer_id drop not null',
  'prepare_account_deletion',
  'rollback_trainer_departure',
  'settle_trainer_left_grace',
  'expire_trainer_left_grace',
  'account_is_admin',
  'private.is_admin()',
  'membership = \'none\'',
  'trainer_id is null',
  'security definer',
  'revoke all on function public.prepare_account_deletion(uuid) from public, anon, authenticated',
  'grant execute on function public.prepare_account_deletion(uuid) to service_role',
  'grant execute on function public.settle_trainer_left_grace() to authenticated',
  'grant execute on function public.account_is_admin() to authenticated',
  'No email is returned.'
].forEach(function (bit) {
  assert.ok(sql.indexOf(bit) !== -1, bit);
});
assert.strictEqual((sql.match(/on delete set null/g) || []).length >= 3, true);
assert.ok(sql.indexOf('grant update') === -1);
assert.ok(sql.indexOf('profiles.email') === -1 || sql.indexOf('does not change who can read profiles.email') !== -1);
assert.ok(!/\b(sk|rk)_(live|test)_/i.test(sql));

[
  'verify_jwt = true',
  'delete-account'
].forEach(function (bit) {
  assert.ok(config.indexOf(bit) !== -1, bit);
});
assert.ok(config.indexOf('[functions.delete-account]') !== -1);

[
  'kinisiathletics@gmail.com',
  'The admin account cannot be deleted.',
  'Type DELETE to confirm.',
  'That password is incorrect.',
  'prorate: false',
  'invoice_now: false',
  'prepare_account_deletion',
  'mark_account_deletion_started',
  'markDeletionStarted',
  'deleteUser',
  'hub_events',
  'avatars',
  'avatar.jpg',
  'exercise-images',
  'removeStorageFolder',
  'deleteExerciseImages',
  'verify_user_password',
  'Do not deploy until William says so.',
  'disconnectGoogle',
  'disconnectUser'
].forEach(function (bit) {
  assert.ok(fn.indexOf(bit) !== -1 || shared.indexOf(bit) !== -1, bit);
});
assert.ok(fn.indexOf('stripe_events') === -1);
assert.ok(fn.indexOf('customers.del') === -1 && fn.indexOf('customers.delete') === -1);
assert.ok(fn.indexOf('grant_type=password') === -1);
assert.ok(fn.indexOf("admin.rpc('verify_user_password'") !== -1);
assert.ok(fn.indexOf("typeof data !== 'boolean'") !== -1);
assert.ok(fn.indexOf("throw new DeleteAccountError('Could not delete the account.', 500)") !== -1);
[
  'verify_user_password',
  'language plpgsql',
  'security definer',
  "set search_path = ''",
  'private.billing_service_only()',
  'p_user is null',
  'p_password is null',
  'char_length(p_password) = 0',
  'auth.users',
  'encrypted_password',
  'extensions.crypt(p_password, v_hash) = v_hash',
  'create extension pgcrypto with schema extensions',
  'grant select on table public.admins to service_role',
  'revoke all on function public.verify_user_password(uuid, text) from public, anon, authenticated',
  "if exists (select 1 from pg_roles where rolname = 'service_role')",
  'grant execute on function public.verify_user_password(uuid, text) to service_role'
].forEach(function (bit) {
  assert.ok(passwordSql.indexOf(bit) !== -1, bit);
});
assert.ok(passwordSql.indexOf('u.email') === -1);
assert.ok(!/\b(sk|rk)_(live|test)_/i.test(passwordSql));
assert.ok(shared.indexOf('customers.del') === -1);
assert.ok(app.indexOf('id="settings-delete"') !== -1 || app.indexOf("'settings-delete'") !== -1);
assert.ok(app.indexOf('settings-delete') !== -1);
assert.ok(app.indexOf('trainer-left-banner') !== -1);
var deletedFn = app.slice(app.indexOf('function finishDeletedAccount'), app.indexOf('function submitDeleteAccount'));
assert.ok(deletedFn.indexOf('libraryFlight') !== -1);
assert.ok(deletedFn.indexOf('reloadDeletedAccount') !== -1);
assert.strictEqual(deletedFn.indexOf('signingOut = false'), -1);
assert.ok(app.indexOf("path + '?wbout=1&wbd=' + Date.now()") !== -1);
assert.ok(app.indexOf('location.reload()') !== -1);
assert.ok(app.indexOf('wb.exercise-images') === -1);
var paintFn = app.slice(app.indexOf('function paintDeleteSheet'), app.indexOf('function openDeleteAccount'));
[
  'name="account-delete-phrase"',
  'autocomplete="off"',
  'autocorrect="off"',
  'autocapitalize="characters"',
  'spellcheck="false"',
  'autocomplete="current-password"',
  "addEventListener('input', syncDeleteSubmit)",
  "addEventListener('change', syncDeleteSubmit)",
  "addEventListener('keyup', syncDeleteSubmit)",
  "addEventListener('blur', syncDeleteSubmit, true)"
].forEach(function (bit) {
  assert.ok(paintFn.indexOf(bit) !== -1, bit);
});
assert.ok(paintFn.indexOf("addEventListener('paste'") !== -1);
assert.ok(paintFn.indexOf("goBtn.addEventListener('click', submitDeleteAccount)") !== -1);
assert.strictEqual(paintFn.split('submitDeleteAccount').length - 1, 1);
assert.strictEqual(paintFn.indexOf('hitDeleteGo'), -1);
assert.strictEqual(paintFn.indexOf('pointOnDeleteGo'), -1);
assert.strictEqual(paintFn.indexOf('pressOnGo'), -1);
assert.strictEqual(paintFn.indexOf('pointerEvents'), -1);
assert.ok(paintFn.indexOf('aria-disabled="true"') !== -1);
var syncFn = app.slice(app.indexOf('function syncDeleteSubmit'), app.indexOf('function showDeleteError'));
assert.strictEqual(syncFn.indexOf('pointerEvents'), -1);
assert.strictEqual(syncFn.indexOf('.disabled = !'), -1);
assert.ok(syncFn.indexOf("setAttribute('aria-disabled', 'true')") !== -1);
var submitFn = app.slice(app.indexOf('function submitDeleteAccount'), app.indexOf('function drawAccount(session'));
assert.ok(submitFn.indexOf('syncDeleteSubmit()') !== -1);
assert.ok(submitFn.indexOf('showDeleteError(WBDeleteAccount.submitHint(') !== -1);
assert.ok(submitFn.indexOf('showDeleteError(deleteFailureText(err))') !== -1);
assert.strictEqual(submitFn.indexOf('err.message'), -1);
var failFn = app.slice(app.indexOf('function deleteFailureText'), app.indexOf('function submitDeleteAccount'));
assert.ok(failFn.indexOf("Couldn't delete. Please try again.") !== -1);
assert.ok(failFn.indexOf("return 'That password is incorrect.';") !== -1);
assert.ok(failFn.indexOf("return 'The admin account cannot be deleted.';") !== -1);
assert.ok(submitFn.indexOf('WBAuth.deleteAccount(password, WBDeleteAccount.CONFIRM_WORD)') !== -1);
assert.ok(submitFn.indexOf('WBAuth.deleteAccount(password, confirmText)') === -1);
assert.ok(auth.indexOf("invoke('delete-account'") !== -1);
assert.ok(auth.indexOf('settle_trainer_left_grace') !== -1);
assert.ok(auth.indexOf('trainer_left_grace_until') !== -1);

const choices = privacy.slice(privacy.indexOf('id="choices"'), privacy.indexOf('id="sale"'));
[
  'Account settings',
  'support@coachtrainerapp.com',
  'closes it immediately',
  'permanently erase your profile, workouts, history, tracking data, 1:1 messages, and Hub posts and replies',
  'cancels that subscription immediately',
  'partial-month refund',
  'Stripe billing and tax records',
  'seven days',
  'Free Client'
].forEach(function (bit) {
  assert.ok(choices.indexOf(bit) !== -1, bit);
});
[
  'delete your account in Account settings',
  'seven days',
  'no partial-month refund',
  'Stripe billing and tax records'
].forEach(function (bit) {
  assert.ok(terms.indexOf(bit) !== -1, bit);
});

function stripeMock(status) {
  const calls = [];
  return {
    calls: calls,
    customers: {
      del: async function (id) { calls.push(['customers.del', id]); }
    },
    subscriptions: {
      retrieve: async function (id) {
        calls.push(['subscriptions.retrieve', id]);
        if (status === 'missing') {
          const err = new Error('missing');
          err.code = 'resource_missing';
          err.statusCode = 404;
          throw err;
        }
        return { id: id, status: status || 'active' };
      },
      cancel: async function (id, params, opts) {
        calls.push(['subscriptions.cancel', id, params, opts]);
        if (status === 'cancel-missing') {
          const err = new Error('missing');
          err.code = 'resource_missing';
          throw err;
        }
        if (status === 'cancel-fails') throw new Error('stripe down');
        return { id: id, status: 'canceled' };
      }
    }
  };
}

function dbMock(setup) {
  const calls = [];
  setup = setup || {};
  return {
    calls: calls,
    isAdmin: async function (email) {
      calls.push(['isAdmin', email]);
      return setup.admin === true;
    },
    loadProfile: async function (id) {
      calls.push(['loadProfile', id]);
      return setup.profile || null;
    },
    markDeletionStarted: async function (id) {
      calls.push(['markDeletionStarted', id]);
      if (setup.failMark) throw new Error('mark failed');
    },
    prepareDeletion: async function (id) {
      calls.push(['prepareDeletion', id]);
      if (setup.failPrepare) throw new Error('prepare failed');
    },
    rollbackDeparture: async function (id) {
      calls.push(['rollbackDeparture', id]);
    },
    deleteHubEvents: async function (id) {
      calls.push(['deleteHubEvents', id]);
    },
    deleteAvatar: async function (id) {
      calls.push(['deleteAvatar', id]);
    },
    deleteExerciseImages: async function (id) {
      calls.push(['deleteExerciseImages', id]);
    },
    deleteAuthUser: async function (id) {
      calls.push(['deleteAuthUser', id]);
      if (setup.failDelete) throw new Error('delete failed');
    }
  };
}

async function main() {
  const mod = await import(path.join(root, 'supabase/functions/_shared/delete-account.mjs'));
  assert.strictEqual(mod.isProtectedAdmin('KinisiAthletics@gmail.com', false), true);
  assert.strictEqual(mod.isProtectedAdmin('ada@example.com', true), true);
  assert.strictEqual(mod.isProtectedAdmin('ada@example.com', false), false);

  const adminDb = dbMock({ admin: true, profile: { stripe_subscription_id: 'sub_admin' } });
  const adminStripe = stripeMock('active');
  let passwords = 0;
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'ada@example.com',
      body: { password: 'secret', confirm: 'DELETE' },
      db: adminDb,
      stripe: adminStripe,
      verifyPassword: function () { passwords += 1; return true; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 403);
    assert.strictEqual(err.message, 'The admin account cannot be deleted.');
    return true;
  });
  assert.strictEqual(passwords, 0);
  assert.deepStrictEqual(adminStripe.calls, []);
  assert.ok(!adminDb.calls.some(function (row) { return row[0] === 'deleteAuthUser'; }));

  const known = dbMock();
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'kinisiathletics@gmail.com',
      body: { password: 'secret', confirm: 'DELETE' },
      db: known,
      stripe: stripeMock('active'),
      verifyPassword: function () { return true; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 403);
    return true;
  });

  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'ada@example.com',
      body: { password: 'secret', confirm: 'delete' },
      db: dbMock(),
      verifyPassword: function () { return true; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 400);
    return true;
  });

  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'ada@example.com',
      body: { password: 'nope', confirm: 'DELETE' },
      db: dbMock(),
      verifyPassword: function () { return false; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 401);
    assert.strictEqual(err.message, 'That password is incorrect.');
    return true;
  });

  const freeDb = dbMock({ profile: { id: USER, membership: 'free_client', stripe_subscription_id: null } });
  const freeStripe = stripeMock('active');
  let seenPassword = '';
  const freeResult = await mod.deleteAccount({
    userId: USER,
    email: 'ada@example.com',
    body: { password: 'secret', confirm: 'DELETE' },
    db: freeDb,
    stripe: freeStripe,
    verifyPassword: function (email, password) {
      assert.strictEqual(email, 'ada@example.com');
      seenPassword = password;
      return true;
    }
  });
  assert.strictEqual(seenPassword, 'secret');
  assert.deepStrictEqual(freeResult, { status: 200, body: { ok: true } });
  assert.deepStrictEqual(freeStripe.calls, []);
  assert.deepStrictEqual(freeDb.calls.map(function (row) { return row[0]; }), [
    'isAdmin', 'loadProfile', 'markDeletionStarted', 'prepareDeletion', 'deleteHubEvents', 'deleteAvatar', 'deleteExerciseImages', 'deleteAuthUser'
  ]);

  const paidDb = dbMock({
    profile: { id: USER, membership: 'trainer', stripe_subscription_id: 'sub_payer001', stripe_customer_id: 'cus_payer' }
  });
  const paidStripe = stripeMock('active');
  const paid = await mod.deleteAccount({
    userId: USER,
    email: 'coach@example.com',
    body: { password: 'secret', confirm: 'DELETE' },
    db: paidDb,
    stripe: paidStripe,
    verifyPassword: function () { return true; }
  });
  assert.strictEqual(paid.body.ok, true);
  const cancel = paidStripe.calls.filter(function (row) { return row[0] === 'subscriptions.cancel'; })[0];
  assert.strictEqual(cancel[1], 'sub_payer001');
  assert.deepStrictEqual(cancel[2], { prorate: false, invoice_now: false });
  assert.ok(paidStripe.calls.every(function (row) { return row[0] !== 'customers.del'; }));
  assert.ok(paidDb.calls.some(function (row) { return row[0] === 'prepareDeletion'; }));

  const gone = stripeMock('canceled');
  await mod.deleteAccount({
    userId: USER,
    email: 'coach@example.com',
    body: { password: 'secret', confirm: 'DELETE' },
    db: dbMock({ profile: { stripe_subscription_id: 'sub_old' } }),
    stripe: gone,
    verifyPassword: function () { return true; }
  });
  assert.ok(gone.calls.every(function (row) { return row[0] !== 'subscriptions.cancel'; }));

  const missing = stripeMock('missing');
  await mod.deleteAccount({
    userId: USER,
    email: 'coach@example.com',
    body: { password: 'secret', confirm: 'DELETE' },
    db: dbMock({ profile: { stripe_subscription_id: 'sub_gone' } }),
    stripe: missing,
    verifyPassword: function () { return true; }
  });
  assert.deepStrictEqual(missing.calls.map(function (row) { return row[0]; }), ['subscriptions.retrieve']);

  const failed = dbMock({ profile: { membership: 'trainer' }, failDelete: true });
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'coach@example.com',
      body: { password: 'secret', confirm: 'DELETE' },
      db: failed,
      verifyPassword: function () { return true; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 500);
    return true;
  });
  assert.ok(failed.calls.some(function (row) { return row[0] === 'rollbackDeparture'; }));

  const order = [];
  const googleDb = dbMock({ profile: { membership: 'free_client' } });
  await mod.deleteAccount({
    userId: USER,
    email: 'ada@example.com',
    body: { password: 'secret', confirm: 'DELETE' },
    db: googleDb,
    verifyPassword: function () { return true; },
    disconnectGoogle: async function (id) {
      order.push('google:' + id);
      throw new Error('google down');
    }
  });
  assert.deepStrictEqual(order, ['google:' + USER]);
  assert.ok(googleDb.calls.some(function (row) { return row[0] === 'deleteAuthUser'; }));
  const prepareAt = googleDb.calls.findIndex(function (row) { return row[0] === 'prepareDeletion'; });
  assert.ok(prepareAt >= 0);

  const badPassword = dbMock({ profile: { stripe_subscription_id: 'sub_payer001' } });
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'coach@example.com',
      body: { password: 'nope', confirm: 'DELETE' },
      db: badPassword,
      stripe: stripeMock('active'),
      verifyPassword: function () { return false; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 401);
    assert.strictEqual(err.message, 'That password is incorrect.');
    return true;
  });
  assert.ok(!badPassword.calls.some(function (row) { return row[0] === 'markDeletionStarted'; }));

  const rpcFail = dbMock({ profile: { stripe_subscription_id: 'sub_payer001' } });
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'coach@example.com',
      body: { password: 'secret', confirm: 'DELETE' },
      db: rpcFail,
      stripe: stripeMock('active'),
      verifyPassword: function () {
        throw new mod.DeleteAccountError('Could not delete the account.', 500);
      }
    });
  }, function (err) {
    assert.strictEqual(err.status, 500);
    assert.strictEqual(err.message, 'Could not delete the account.');
    assert.notStrictEqual(err.message, 'That password is incorrect.');
    return true;
  });
  assert.ok(!rpcFail.calls.some(function (row) { return row[0] === 'markDeletionStarted'; }));
  assert.ok(!rpcFail.calls.some(function (row) { return row[0] === 'deleteAuthUser'; }));

  const unmarked = dbMock({ profile: { stripe_subscription_id: 'sub_payer001' } });
  delete unmarked.markDeletionStarted;
  const unmarkedStripe = stripeMock('active');
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'coach@example.com',
      body: { password: 'secret', confirm: 'DELETE' },
      db: unmarked,
      stripe: unmarkedStripe,
      verifyPassword: function () { return true; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 500);
    return true;
  });
  assert.deepStrictEqual(unmarkedStripe.calls, []);

  const markFail = dbMock({ profile: { stripe_subscription_id: 'sub_payer001' }, failMark: true });
  const markFailStripe = stripeMock('active');
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'coach@example.com',
      body: { password: 'secret', confirm: 'DELETE' },
      db: markFail,
      stripe: markFailStripe,
      verifyPassword: function () { return true; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 500);
    return true;
  });
  assert.ok(markFail.calls.some(function (row) { return row[0] === 'markDeletionStarted'; }));
  assert.deepStrictEqual(markFailStripe.calls, []);
  assert.ok(!markFail.calls.some(function (row) { return row[0] === 'rollbackDeparture'; }));
  assert.ok(!markFail.calls.some(function (row) { return row[0] === 'prepareDeletion'; }));

  const markedBeforeCancel = [];
  const orderedDb = dbMock({ profile: { stripe_subscription_id: 'sub_payer001' } });
  const orderedMark = orderedDb.markDeletionStarted;
  orderedDb.markDeletionStarted = async function (id) {
    markedBeforeCancel.push('mark');
    return orderedMark(id);
  };
  const orderedStripe = stripeMock('active');
  const orderedCancel = orderedStripe.subscriptions.cancel;
  orderedStripe.subscriptions.cancel = async function (id, params, opts) {
    markedBeforeCancel.push('cancel');
    return orderedCancel(id, params, opts);
  };
  await mod.deleteAccount({
    userId: USER,
    email: 'coach@example.com',
    body: { password: 'secret', confirm: 'DELETE' },
    db: orderedDb,
    stripe: orderedStripe,
    verifyPassword: function () { return true; }
  });
  assert.deepStrictEqual(markedBeforeCancel, ['mark', 'cancel']);

  const early = dbMock({ profile: { stripe_subscription_id: 'sub_payer001' }, failPrepare: true });
  const earlyStripe = stripeMock('active');
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'coach@example.com',
      body: { password: 'secret', confirm: 'DELETE' },
      db: early,
      stripe: earlyStripe,
      verifyPassword: function () { return true; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 500);
    return true;
  });
  const earlyMark = early.calls.findIndex(function (row) { return row[0] === 'markDeletionStarted'; });
  const earlyPrepare = early.calls.findIndex(function (row) { return row[0] === 'prepareDeletion'; });
  const earlyRollback = early.calls.findIndex(function (row) { return row[0] === 'rollbackDeparture'; });
  assert.ok(earlyMark >= 0 && earlyMark < earlyPrepare);
  assert.ok(earlyStripe.calls.some(function (row) { return row[0] === 'subscriptions.cancel'; }));
  assert.ok(earlyRollback > earlyPrepare);
  assert.ok(!early.calls.some(function (row) { return row[0] === 'deleteAuthUser'; }));

  const cancelFail = dbMock({ profile: { stripe_subscription_id: 'sub_payer001' } });
  const cancelFailStripe = stripeMock('cancel-fails');
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'coach@example.com',
      body: { password: 'secret', confirm: 'DELETE' },
      db: cancelFail,
      stripe: cancelFailStripe,
      verifyPassword: function () { return true; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 502);
    return true;
  });
  assert.ok(cancelFail.calls.some(function (row) { return row[0] === 'markDeletionStarted'; }));
  assert.ok(cancelFail.calls.some(function (row) { return row[0] === 'rollbackDeparture'; }));
  assert.ok(!cancelFail.calls.some(function (row) { return row[0] === 'prepareDeletion'; }));

  const retryDb = dbMock({ profile: { membership: 'trainer' }, failDelete: true });
  let rolls = 0;
  retryDb.rollbackDeparture = async function (id) {
    rolls += 1;
    retryDb.calls.push(['rollbackDeparture', id]);
    if (rolls < 3) throw new Error('rollback down');
  };
  await assert.rejects(function () {
    return mod.deleteAccount({
      userId: USER,
      email: 'coach@example.com',
      body: { password: 'secret', confirm: 'DELETE' },
      db: retryDb,
      verifyPassword: function () { return true; }
    });
  }, function (err) {
    assert.strictEqual(err.status, 500);
    assert.strictEqual(err.message, 'Could not delete the account.');
    return true;
  });
  assert.strictEqual(rolls, 3);

  const listed = [];
  const removedFolders = [];
  let remaining = [];
  for (let i = 0; i < 250; i++) remaining.push({ name: 'img_' + i + '.jpg' });
  await mod.removeStorageFolder({
    from: function (bucket) {
      assert.strictEqual(bucket, 'exercise-images');
      return {
        list: async function (folder, opts) {
          listed.push({ folder: folder, limit: opts.limit, offset: opts.offset });
          return { data: remaining.slice(0, opts.limit), error: null };
        },
        remove: async function (paths) {
          removedFolders.push(paths.slice());
          const gone = {};
          paths.forEach(function (item) { gone[item.split('/').pop()] = true; });
          remaining = remaining.filter(function (row) { return !gone[row.name]; });
          return { data: paths, error: null };
        }
      };
    }
  }, 'exercise-images', USER);
  assert.strictEqual(remaining.length, 0);
  assert.ok(listed.length >= 3, 'account delete pages through a large exercise image folder');
  assert.ok(listed.every(function (row) { return row.folder === USER && row.offset === 0; }));
  assert.strictEqual(removedFolders[0].length, 100);
  assert.strictEqual(removedFolders[0][0], USER + '/img_0.jpg');

  const missingBucket = await mod.removeStorageFolder({
    from: function () {
      return {
        list: async function () { return { data: null, error: { message: 'Bucket not found' } }; },
        remove: async function () { throw new Error('should not remove'); }
      };
    }
  }, 'exercise-images', USER);
  assert.strictEqual(missingBucket, undefined);

  await assert.rejects(function () {
    return mod.removeStorageFolder({
      from: function () {
        return {
          list: async function () {
            return { data: null, error: { message: 'permission denied for bucket exercise-images', statusCode: 403 } };
          },
          remove: async function () { throw new Error('should not remove'); }
        };
      }
    }, 'exercise-images', USER);
  }, function (err) {
    assert.ok(/permission denied for bucket/i.test(String(err && err.message)));
    return true;
  });

  await assert.rejects(function () {
    return mod.removeStorageFolder({
      from: function () {
        return {
          list: async function () { return { data: [{ name: 'img_left.jpg' }], error: null }; },
          remove: async function () { return { data: null, error: { message: 'storage unavailable', statusCode: 500 } }; }
        };
      }
    }, 'exercise-images', USER);
  }, function (err) {
    assert.ok(/storage unavailable/i.test(String(err && err.message)));
    return true;
  });

  console.log('DELETE ACCOUNT OK');
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});

// The admin lists read through admin-only functions, not the email views. No live database.
// node tests/admin-rpc.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const auth = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
assert.ok(auth.indexOf("c.rpc('admin_verification_queue').order('created_at', { ascending: true })") !== -1);
assert.ok(auth.indexOf("c.rpc('admin_access_accounts')") === -1);
assert.ok(auth.indexOf('setAccess:') === -1);
assert.ok(auth.indexOf("c.from('verification_queue')") === -1);
assert.ok(auth.indexOf("c.from('access_accounts')") === -1);

const rpc = fs.readFileSync(path.join(root, 'supabase/migrations/20261208203145_admin_rpc_verification_queue_access_accounts.sql'), 'utf8');
['admin_verification_queue', 'admin_access_accounts'].forEach(function (name) {
  assert.ok(rpc.indexOf('create or replace function public.' + name + '()') !== -1, name);
  assert.ok(rpc.indexOf('revoke all on function public.' + name + '() from public, anon;') !== -1, name);
  assert.ok(rpc.indexOf('grant execute on function public.' + name + '() to authenticated;') !== -1, name);
  assert.ok(rpc.indexOf('service_role') === -1, 'no unconditional service_role revoke');
});
assert.strictEqual((rpc.match(/^security definer$/gm) || []).length, 2);
assert.strictEqual((rpc.match(/set search_path = ''/g) || []).length, 2);
assert.strictEqual((rpc.match(/if not private\.is_admin\(\) then/g) || []).length, 2);
assert.strictEqual((rpc.match(/raise exception 'not authorized';/g) || []).length, 2);
assert.ok(rpc.indexOf("where r.status = 'pending';") !== -1);
assert.ok(rpc.indexOf('drop view') === -1);
assert.ok(rpc.indexOf('private.is_approved(p.id)') !== -1);

const pin = fs.readFileSync(path.join(root, 'supabase/migrations/20261208203116_pin_search_path_helper_functions.sql'), 'utf8');
['account_ms', 'account_from_ms', 'account_workout_json', 'invite_role', 'invite_cap', 'invite_norm'].forEach(function (name) {
  assert.ok(new RegExp('alter function public\\.' + name + '\\([^)]*\\) set search_path = \'\';').test(pin), name);
});
console.log('admin rpc ok');

// Complimentary invite role: only complimentary or active paid Trainers and Master Trainers can invite.
// Local Postgres only. Does not touch the live project.
// node tests/complimentary-invite-role-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261225220000_complimentary_invite_role_fix.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');
['security definer', "set search_path = ''",
  'revoke all on function private.invite_role_now(public.profiles) from public, anon;',
  'grant execute on function private.invite_role_now(public.profiles) to authenticated;'
].forEach(function (bit) { assert.ok(sqlText.indexOf(bit) !== -1, bit); });
assert.ok(sqlText.indexOf("coalesce(public.invite_role(p), 'master_trainer')") === -1, 'old complimentary fallback is gone');
assert.ok(sqlText.indexOf("when p.membership = 'none' and p.intended_plan in ('trainer', 'master_trainer') then p.intended_plan") !== -1, 'intended_plan only counts while membership is none');

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else { args.push('-f', '-'); opts.input = sql; }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) { console.error(res.stdout); console.error(res.stderr); process.exit(res.status || 1); }
  return (res.stdout || '').trim();
}

const db = 'wb_complimentary_invite_role_test';
psql('postgres', 'drop database if exists ' + db + ';\ncreate database ' + db + ';\n');
psql(db, [
  "do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;",
  "do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;",
  "do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;",
  'create schema if not exists auth;',
  'create table auth.users (id uuid primary key, email text);',
  'create or replace function auth.uid() returns uuid language sql stable as $$',
  "  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;",
  '$$;',
  'grant usage on schema auth to authenticated, anon, service_role;',
  'grant execute on function auth.uid() to authenticated, anon, service_role;'
].join('\n'));
fs.readdirSync(path.join(root, 'supabase/migrations')).filter(function (f) { return f.endsWith('.sql'); }).sort()
  .forEach(function (f) { psql(db, null, path.join(root, 'supabase/migrations', f)); });

assert.strictEqual(psql(db, "select prosecdef::text from pg_proc where oid = 'private.invite_role_now(public.profiles)'::regprocedure;"), 'true');
assert.ok(psql(db, "select array_to_string(proconfig, ',') from pg_proc where oid = 'private.invite_role_now(public.profiles)'::regprocedure;").indexOf('search_path=') !== -1);
assert.strictEqual(psql(db, "select has_function_privilege('anon', 'private.invite_role_now(public.profiles)', 'execute')::text;"), 'false');
assert.strictEqual(psql(db, "select has_function_privilege('authenticated', 'private.invite_role_now(public.profiles)', 'execute')::text;"), 'true');

function id(n) { return '00000000-0000-4000-8000-' + String(n).padStart(12, '0'); }
const rows = [
  [1, 'free_client', true, null, null, null],
  [2, 'enthusiast', true, null, null, null],
  [3, 'trainer', true, null, null, null],
  [4, 'master_trainer', true, null, null, null],
  [5, 'free_client', true, 'trainer', null, null],
  [6, 'enthusiast', true, 'trainer', null, null],
  [7, 'trainer', false, null, 'active', 'sub_T'],
  [8, 'master_trainer', false, null, 'active', 'sub_M'],
  [9, 'trainer', false, null, 'canceled', 'sub_L'],
  [10, 'master_trainer', false, null, 'canceled', 'sub_X']
];
const seed = [];
rows.forEach(function (r) {
  seed.push("insert into auth.users (id, email) values ('" + id(r[0]) + "', 'u" + r[0] + "@example.com');");
  seed.push("update public.profiles set membership = '" + r[1] + "', complimentary = " + r[2] +
    ", intended_plan = " + (r[3] ? "'" + r[3] + "'" : 'null') +
    ", billing_status = " + (r[4] ? "'" + r[4] + "'" : 'null') +
    ", stripe_subscription_id = " + (r[5] ? "'" + r[5] + "'" : 'null') +
    " where id = '" + id(r[0]) + "';");
});
psql(db, seed.join('\n'));

function role(n) {
  return psql(db, "select coalesce(private.invite_role_now(p), 'null') from public.profiles p where p.id = '" + id(n) + "';");
}
assert.strictEqual(role(1), 'null', 'complimentary free_client');
assert.strictEqual(role(2), 'null', 'complimentary enthusiast');
assert.strictEqual(role(3), 'trainer', 'complimentary trainer');
assert.strictEqual(role(4), 'master_trainer', 'complimentary master_trainer');
assert.strictEqual(role(5), 'null', 'complimentary free_client with stale intended_plan');
assert.strictEqual(role(6), 'null', 'complimentary enthusiast with stale intended_plan');
assert.strictEqual(role(7), 'trainer', 'active paid trainer');
assert.strictEqual(role(8), 'master_trainer', 'active paid master_trainer');
assert.strictEqual(role(9), 'null', 'inactive paid trainer');
assert.strictEqual(role(10), 'null', 'inactive paid master_trainer');


// public.invite_role: a stale intended_plan must not make a complimentary Free Client or Enthusiast a trainer.
function publicRole(n) {
  return psql(db, "select coalesce(public.invite_role(p), 'null') from public.profiles p where p.id = '" + id(n) + "';");
}
assert.strictEqual(publicRole(1), 'null', 'public invite_role complimentary free_client');
assert.strictEqual(publicRole(2), 'null', 'public invite_role complimentary enthusiast');
assert.strictEqual(publicRole(5), 'null', 'public invite_role complimentary free_client with stale intended_plan');
assert.strictEqual(publicRole(6), 'null', 'public invite_role complimentary enthusiast with stale intended_plan');
assert.strictEqual(publicRole(3), 'trainer', 'public invite_role complimentary trainer');
assert.strictEqual(publicRole(4), 'master_trainer', 'public invite_role complimentary master_trainer');

// An account that has not chosen a plan yet still gets its intended trainer plan.
psql(db, "insert into auth.users (id, email) values ('" + id(11) + "', 'u11@example.com');\n" +
  "update public.profiles set membership = 'none', complimentary = false, intended_plan = 'trainer' where id = '" + id(11) + "';");
assert.strictEqual(publicRole(11), 'trainer', 'membership none with intended_plan trainer');

assert.strictEqual(psql(db, "select array_to_string(proconfig, ',') from pg_proc where oid = 'public.invite_role(public.profiles)'::regprocedure;").indexOf('search_path=') !== -1, true, 'public invite_role keeps empty search_path');

// Complimentary Free Client and Enthusiast with a stale intended_plan can redeem a trainer invite and join as clients.
psql(db, "insert into public.invites (trainer_id, code, expires_at) values " +
  "('" + id(3) + "', 'ABCD2345', now() + interval '1 day'), " +
  "('" + id(3) + "', 'EFGH6789', now() + interval '1 day');");
psql(db, "select public.invite_attach('" + id(5) + "', 'ABCD2345', true);");
psql(db, "select public.invite_attach('" + id(6) + "', 'EFGH6789', true);");
assert.strictEqual(psql(db, "select membership from public.profiles where id = '" + id(5) + "';"), 'free_client', 'stale complimentary free_client joined as free_client');
assert.strictEqual(psql(db, "select membership from public.profiles where id = '" + id(6) + "';"), 'enthusiast', 'stale complimentary enthusiast joined and kept enthusiast');
assert.strictEqual(psql(db, "select count(*)::text from public.trainer_clients where trainer_id = '" + id(3) + "' and client_id in ('" + id(5) + "', '" + id(6) + "') and ended_at is null;"), '2', 'both stale complimentary clients are connected');

psql('postgres', 'drop database if exists ' + db + ';');
console.log('complimentary invite role sql ok');

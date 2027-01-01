// program_entries_guard and circuit_guest_remove keep an empty search_path and still run.
// Local Postgres only. Does not touch the live project.
// node tests/pin-program-search-path-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const forwardName = '20270101171000_pin_program_search_path.sql';
const forward = fs.readFileSync(path.join(root, 'supabase/migrations', forwardName), 'utf8');
const rollback = fs.readFileSync(path.join(root, 'supabase/migrations/rollback', forwardName), 'utf8');
assert.ok(forward.indexOf("alter function public.program_entries_guard() set search_path = '';") !== -1);
assert.ok(forward.indexOf("alter function public.circuit_guest_remove(text) set search_path = '';") !== -1);
assert.ok(rollback.indexOf('alter function public.program_entries_guard() set search_path = public;') !== -1);
assert.ok(rollback.indexOf('alter function public.circuit_guest_remove(text) set search_path = public;') !== -1);

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else {
    args.push('-f', '-');
    opts.input = sql;
  }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }
  return (res.stdout || '').trim();
}

function as(uid, body) {
  return "set role authenticated;\nselect set_config('request.jwt.claim.sub', '" + uid + "', false);\n" + body;
}

function searchPathOf(db, signature) {
  return psql(db, "select proconfig = array['search_path=\"\"'] from pg_proc where oid = '" + signature + "'::regprocedure;");
}

function publicSearchPathOf(db, signature) {
  return psql(db, "select proconfig = array['search_path=public'] from pg_proc where oid = '" + signature + "'::regprocedure;");
}

const files = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .filter(function (name) { return name.endsWith('.sql'); })
  .sort();
assert.ok(files.indexOf(forwardName) !== -1);
assert.ok(files[files.length - 1] >= forwardName, 'pin migration sorts after earlier files');

const db = 'wb_pin_program_search_path_test';
psql('postgres', 'drop database if exists ' + db + ';');
psql('postgres', 'create database ' + db + ';');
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
files.forEach(function (name) {
  psql(db, null, path.join(root, 'supabase/migrations', name));
});

assert.strictEqual(searchPathOf(db, 'public.program_entries_guard()'), 't', 'program_entries_guard search_path is empty');
assert.strictEqual(searchPathOf(db, 'public.circuit_guest_remove(text)'), 't', 'circuit_guest_remove search_path is empty');

const M = '11111111-1111-4111-8111-111111111111';
const E = '44444444-4444-4444-8444-444444444444';
psql(db, `
insert into auth.users (id, email) values
  ('${M}', 'master@example.com'),
  ('${E}', 'fan@example.com');
update public.profiles set membership = 'master_trainer', access_approved = true, complimentary = true, display_name = 'Master' where id = '${M}';
update public.profiles set membership = 'enthusiast', access_approved = true, complimentary = true, display_name = 'Fan', share_with_trainer = true where id = '${E}';
insert into public.trainer_clients (trainer_id, client_id) values ('${M}', '${E}');
`);

psql(db, as(M, `
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values ('${M}', 'lift1', 'w-lift', 'Morning lift', '[{"name":"Press"}]'::jsonb, '2026-12-29', 'solo');
`));
assert.strictEqual(psql(db, "select presence || ',' || author_id::text from public.program_entries where local_id = 'lift1';"), 'solo,' + M);

const circuitBody = JSON.stringify({
  stations: [{ id: 'st_squat01', col: 0, row: 0, exercise: { source: 'manual', name: 'Squat', libraryId: null } }],
  order: ['st_squat01'],
  clients: [],
  clock: { workSec: 30, moveSec: 10, rounds: 1 }
});
psql(db, as(M, `
insert into public.circuits (id, owner_id, name, data)
values ('99999999-9999-4999-8999-999999999999', '${M}', 'Boot Camp', $json$${circuitBody}$json$::jsonb);
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence, invitees)
values ('${M}', 'boot1', '99999999-9999-4999-8999-999999999999', 'Boot Camp',
  '[{"source":"circuit","circuitId":"99999999-9999-4999-8999-999999999999"}]'::jsonb,
  '2026-12-29', 'solo', array['${E}']::uuid[]);
`));
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'boot1';"), 'trainer');
psql(db, as(E, "select public.circuit_guest_remove('boot1');"));
assert.strictEqual(psql(db, "select invitees::text from public.program_entries where local_id = 'boot1';"), '{}');
assert.strictEqual(psql(db, "select count(*)::text from public.circuit_placement_invites where placement_id = 'boot1' and client_id = '" + E + "';"), '0');

psql(db, null, path.join(root, 'supabase/migrations/rollback', forwardName));
assert.strictEqual(publicSearchPathOf(db, 'public.program_entries_guard()'), 't', 'rollback restores program_entries_guard search_path');
assert.strictEqual(publicSearchPathOf(db, 'public.circuit_guest_remove(text)'), 't', 'rollback restores circuit_guest_remove search_path');

psql(db, as(M, `
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence, invitees)
values ('${M}', 'boot2', '99999999-9999-4999-8999-999999999999', 'Boot Camp',
  '[{"source":"circuit","circuitId":"99999999-9999-4999-8999-999999999999"}]'::jsonb,
  '2026-12-30', 'solo', array['${E}']::uuid[]);
`));
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'boot2';"), 'trainer');
psql(db, as(E, "select public.circuit_guest_remove('boot2');"));
assert.strictEqual(psql(db, "select invitees::text from public.program_entries where local_id = 'boot2';"), '{}');

psql('postgres', 'drop database if exists ' + db + ';');
console.log('pin program search_path sql ok');

// Speed Skills saved sessions, send copies, calendar snapshots, and run cap.
// Local Postgres only. Does not touch the live project.
// node tests/speed-skills-sessions-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261229210000_speed_skills_sessions.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');
[
  'create table if not exists public.saved_drill_sessions',
  'create table if not exists public.saved_drill_session_drills',
  'create table if not exists public.drill_session_copies',
  'saved_drill_session_save',
  'saved_drill_sessions_reorder',
  'drill_session_send',
  'drill_session_copies_mine',
  'private.drill_session_snapshot',
  '2 * 1024 * 1024',
  "drill_session",
  'drill_session_copies'
].forEach(function (bit) {
  assert.ok(sqlText.indexOf(bit) !== -1, bit);
});

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else { args.push('-f', '-'); opts.input = sql; }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }
  return (res.stdout || '').trim();
}
function fails(db, sql, pattern) {
  const res = spawnSync('sudo', ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db, '-f', '-'], {
    encoding: 'utf8',
    input: sql
  });
  assert.notStrictEqual(res.status, 0, 'expected failure: ' + sql);
  const text = String(res.stderr || '') + String(res.stdout || '');
  assert.ok(pattern.test(text), text);
}

const db = 'wb_speed_skills_sessions_test';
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
fs.readdirSync(path.join(root, 'supabase/migrations')).filter(function (f) { return f.endsWith('.sql'); }).sort()
  .forEach(function (f) {
    if (f === '20261229210000_speed_skills_sessions.sql') return;
    // The search_path pin alters functions created by the sessions migration.
    if (f === '20270101171000_pin_program_search_path.sql') return;
    psql(db, null, path.join(root, 'supabase/migrations', f));
  });

const M = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const E = '44444444-4444-4444-8444-444444444444';
const U = '55555555-5555-4555-8555-555555555555';
const OTHER = '66666666-6666-4666-8666-666666666666';

psql(db, `
insert into auth.users (id, email) values
  ('${M}', 'master@example.com'),
  ('${T}', 'coach@example.com'),
  ('${C}', 'client@example.com'),
  ('${E}', 'fan@example.com'),
  ('${U}', 'waiting@example.com'),
  ('${OTHER}', 'other@example.com');
update public.profiles set membership = 'master_trainer', access_approved = true, complimentary = true, display_name = 'Master' where id = '${M}';
update public.profiles set membership = 'trainer', access_approved = true, complimentary = true where id = '${T}';
update public.profiles set membership = 'free_client', access_approved = true, complimentary = true, display_name = 'Client' where id = '${C}';
update public.profiles set membership = 'enthusiast', access_approved = true, complimentary = true, display_name = 'Fan', share_with_trainer = true where id = '${E}';
update public.profiles set membership = 'none', access_approved = false, complimentary = false where id = '${U}';
update public.profiles set membership = 'master_trainer', access_approved = true, complimentary = true where id = '${OTHER}';
insert into public.trainer_clients (trainer_id, client_id) values ('${M}', '${C}'), ('${M}', '${E}');
`);

const priorCircuit = JSON.stringify({
  stations: [{ id: 'st_squat01', col: 0, row: 0, exercise: { source: 'manual', name: 'Squat', libraryId: null } }],
  order: ['st_squat01'],
  clients: [],
  clock: { workSec: 30, moveSec: 10, rounds: 1 }
});
psql(db, `
insert into public.circuits (id, owner_id, name, data)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9', '${M}', 'Old Boot Camp', $json$${priorCircuit}$json$::jsonb);
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values
  ('${M}', 'oldBoot', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9', 'Old Boot Camp',
   '[{"source":"circuit","circuitId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9"}]'::jsonb, '2026-12-20', 'solo'),
  ('${M}', 'oldLift', 'w-lift', 'Morning lift', '[{"name":"Press"}]'::jsonb, '2026-12-20', 'solo');
`);
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'oldBoot';"), 'solo');
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'oldLift';"), 'solo');
psql(db, null, path.join(root, migration));
psql(db, null, path.join(root, 'supabase/migrations/20270101171000_pin_program_search_path.sql'));
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'oldBoot';"), 'trainer');
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'oldLift';"), 'solo');

function as(uid, body) {
  return "set role authenticated;\nselect set_config('request.jwt.claim.sub', '" + uid + "', false);\n" + body;
}

const drillData = JSON.stringify({
  cones: [{ n: 1, x: 10, y: 20 }, { n: 2, x: 40, y: 20 }],
  segments: [{ from: 1, to: 2, distance: 30, distanceUnit: 'yd', angle: 0, side: null, event: '' }]
});

psql(db, as(M, `
insert into public.saved_drills (name, unit, data) values
  ('Shuttle', 'imperial', $json$${drillData}$json$::jsonb),
  ('Pro agility', 'imperial', $json$${drillData}$json$::jsonb);
`));
const shuttle = psql(db, "select id from public.saved_drills where name = 'Shuttle';");
const pro = psql(db, "select id from public.saved_drills where name = 'Pro agility';");

const sessionId = psql(db, as(M, `select public.saved_drill_session_save(null, 'Speed day', array['${shuttle}','${pro}']::uuid[]);`)).split('\n').pop();
assert.ok(/^[0-9a-f-]{36}$/.test(sessionId), sessionId);
assert.strictEqual(psql(db, "select count(*)::text from public.saved_drill_session_drills where session_id = '" + sessionId + "';"), '2');

psql(db, as(M, `select public.saved_drill_session_save('${sessionId}', 'Speed day', array['${pro}','${shuttle}']::uuid[]);`));
assert.strictEqual(psql(db, "select drill_id::text from public.saved_drill_session_drills where session_id = '" + sessionId + "' and position = 1;"), pro);

const oneId = psql(db, as(M, `select public.saved_drill_session_save(null, 'Ladder session', array['${shuttle}']::uuid[]);`)).split('\n').pop();
psql(db, as(M, `select public.saved_drill_sessions_reorder(array['${oneId}','${sessionId}']::uuid[]);`));
assert.strictEqual(psql(db, "select name from public.saved_drill_sessions where sort_order = 0;"), 'Ladder session');

psql(db, as(M, `delete from public.saved_drill_sessions where id = '${oneId}';`));
assert.strictEqual(psql(db, "select count(*)::text from public.saved_drills;"), '2');

fails(db, as(M, `select public.saved_drill_session_save(null, '', array['${shuttle}']::uuid[]);`), /Name this session/);
fails(db, as(T, `select public.saved_drill_session_save(null, 'Nope', array['${shuttle}']::uuid[]);`), /Master Trainer/);
fails(db, as(E, `select public.saved_drill_sessions_reorder(array['${sessionId}']::uuid[]);`), /Master Trainer/);
fails(db, as(C, `select public.drill_session_send('[]'::jsonb, '${sessionId}');`), /Master Trainer|Choose a linked client/);
fails(db, as(U, `select public.saved_drill_session_save(null, 'Nope', array['${shuttle}']::uuid[]);`), /plan|Master Trainer|approval/i);

psql(db, as(OTHER, `
insert into public.saved_drills (name, unit, data) values ('Other drill', 'imperial', $json$${drillData}$json$::jsonb);
`));
const otherDrill = psql(db, "select id from public.saved_drills where name = 'Other drill';");
fails(db, as(M, `select public.saved_drill_session_save(null, 'Stolen', array['${otherDrill}']::uuid[]);`), /could not be saved/);

const copyC = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const copyE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
psql(db, as(M, `select public.drill_session_send('[{"id":"${copyC}","clientId":"${C}"},{"id":"${copyE}","clientId":"${E}"}]'::jsonb, '${sessionId}');`));
assert.strictEqual(psql(db, "select name from public.drill_session_copies where id = '" + copyC + "';"), 'Speed day');
psql(db, as(M, `select public.saved_drill_session_save('${sessionId}', 'Changed', array['${shuttle}']::uuid[]);`));
assert.strictEqual(psql(db, "select name from public.drill_session_copies where id = '" + copyC + "';"), 'Speed day');
assert.strictEqual(psql(db, "select jsonb_array_length(drills)::text from public.drill_session_copies where id = '" + copyC + "';"), '2');
fails(db, as(C, `update public.drill_session_copies set name = 'Hacked' where id = '${copyC}';`), /permission denied|policy/i);
fails(db, as(E, `delete from public.drill_session_copies where id = '${copyE}';`), /permission denied|policy/i);

assert.strictEqual(psql(db, as(C, "select public.nav_badges()->>'workouts';")).split('\n').pop(), '1');
psql(db, as(C, "select public.nav_mark_seen('workouts');"));
assert.strictEqual(psql(db, as(C, "select public.nav_badges()->>'workouts';")).split('\n').pop(), '0');

psql(db, as(M, `
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values ('${C}', 'sess1', '${sessionId}', 'Browser name', '[{"source":"drill_session","sessionId":"${sessionId}","drills":[]}]'::jsonb, '2026-12-29', 'solo');
`));
assert.strictEqual(psql(db, "select workout_name from public.program_entries where local_id = 'sess1';"), 'Changed');
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'sess1';"), 'trainer');
assert.strictEqual(psql(db, "select jsonb_array_length(items->0->'drills')::text from public.program_entries where local_id = 'sess1';"), '1');
// Enthusiast cannot create a new scheduled session.
fails(db, as(E, `
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values ('${E}', 'fake', '${sessionId}', 'Fake', '[{"source":"drill_session","sessionId":"${sessionId}","drills":[]}]'::jsonb, '2026-12-30', 'solo');
`), /Only your Master Trainer|Master Trainer|cannot schedule/);

// Master schedules on the enthusiast. The enthusiast cannot retime it.
psql(db, as(M, `
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values ('${E}', 'sessKeep', '${sessionId}', 'Changed', '[{"source":"drill_session","sessionId":"${sessionId}"}]'::jsonb, '2026-12-29', 'solo');
`));
const snapBefore = psql(db, "select items::text from public.program_entries where local_id = 'sessKeep';");
fails(db, as(E, `
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence, starts_at, ends_at)
values ('${E}', 'sessKeep', 'other', 'Hacked', '[{"source":"drill_session","sessionId":"${sessionId}","drills":[{"name":"Nope"}]}]'::jsonb, '2026-12-31', 'trainer', '11:00', '12:00')
on conflict (owner_id, local_id) do update set
  day = excluded.day, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
  items = excluded.items, workout_name = excluded.workout_name, workout_local_id = excluded.workout_local_id, presence = excluded.presence;
`), /Only your Master Trainer/);
assert.strictEqual(psql(db, "select items::text from public.program_entries where local_id = 'sessKeep';"), snapBefore);
assert.strictEqual(psql(db, "select day::text from public.program_entries where local_id = 'sessKeep';"), '2026-12-29');
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'sessKeep';"), 'trainer');
fails(db, as(E, `
update public.program_entries set day = '2026-12-31', starts_at = '11:00', ends_at = '12:00'
where owner_id = '${E}' and local_id = 'sessKeep';
`), /Only your Master Trainer/);
fails(db, as(E, `
update public.program_entries set presence = 'solo'
where owner_id = '${E}' and local_id = 'sessKeep';
`), /Only your Master Trainer/);
psql(db, as(E, `delete from public.program_entries where owner_id = '${E}' and local_id = 'sessKeep';`));
assert.strictEqual(psql(db, "select count(*)::text from public.program_entries where local_id = 'sessKeep';"), '0');
assert.strictEqual(psql(db, "select count(*)::text from public.saved_drill_sessions where id = '" + sessionId + "';"), '1');

fails(db, as(T, `
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values ('${T}', 't1', '${sessionId}', 'Nope', '[{"source":"drill_session","sessionId":"${sessionId}"}]'::jsonb, '2026-12-29', 'solo');
`), /Master Trainer/);

psql(db, as(M, `delete from public.saved_drills where id = '${pro}';`));
assert.strictEqual(psql(db, "select count(*)::text from public.saved_drill_sessions where id = '" + sessionId + "';"), '1');
assert.strictEqual(psql(db, "select count(*)::text from public.saved_drill_session_drills where session_id = '" + sessionId + "';"), '1');
psql(db, as(M, `delete from public.saved_drills where id = '${shuttle}';`));
assert.strictEqual(psql(db, "select count(*)::text from public.saved_drill_sessions where id = '" + sessionId + "';"), '0');
assert.strictEqual(psql(db, "select jsonb_array_length(drills)::text from public.drill_session_copies where id = '" + copyC + "';"), '2');

const big = 'x'.repeat(210000);
const run = {
  runId: 'run_big_1',
  startedAt: new Date(Date.now() - 60000).toISOString(),
  endedAt: new Date().toISOString(),
  timezone: 'UTC',
  localDate: new Date().toISOString().slice(0, 10),
  drills: [{ position: 1, drillName: 'Shuttle', unit: 'yd', word: 'lap', triesPerPlayer: 1, drillSnapshot: JSON.parse(drillData), note: big }],
  players: [{ lineOrder: 1, displayName: 'Walk On' }],
  tries: [{ drillPosition: 1, lineOrder: 1, tryNumber: 1, totalMs: 1000, lapSplitsMs: [1000], eventResults: {} }]
};
// Payload over 200 KB must save after the cap raise. note is ignored by the saver if unknown, but size still counts.
psql(db, as(M, "insert into public.saved_drills (name, unit, data) values ('Run drill', 'imperial', $json$" + drillData + "$json$::jsonb);"));
const saved = psql(db, as(M, "select public.drill_save_run($json$" + JSON.stringify(run) + "$json$::jsonb);"));
assert.ok(saved.length > 10, saved);

const E2 = '77777777-7777-4777-8777-777777777777';
const E3 = '88888888-8888-4888-8888-888888888888';
psql(db, `
insert into auth.users (id, email) values ('${E2}', 'fan2@example.com'), ('${E3}', 'fan3@example.com');
update public.profiles set membership = 'enthusiast', access_approved = true, complimentary = true, display_name = 'Fan Two', share_with_trainer = true where id = '${E2}';
update public.profiles set membership = 'enthusiast', access_approved = true, complimentary = true, display_name = 'Fan Three', share_with_trainer = true where id = '${E3}';
insert into public.trainer_clients (trainer_id, client_id) values ('${M}', '${E2}');
`);

fails(db, as(E, `
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values ('${E}', 'circFake', '99999999-9999-4999-8999-999999999999', 'Boot Camp',
  '[{"source":"circuit","circuitId":"99999999-9999-4999-8999-999999999999"}]'::jsonb, '2026-12-30', 'solo');
`), /Only your Master Trainer/);

const circuitBody = JSON.stringify({
  stations: [{ id: 'st_squat01', col: 0, row: 0, exercise: { source: 'manual', name: 'Squat', libraryId: null } }],
  order: ['st_squat01'],
  clients: [],
  clock: { workSec: 30, moveSec: 10, rounds: 1 }
});
psql(db, as(M, `
insert into public.circuits (id, owner_id, name, data)
values ('99999999-9999-4999-8999-999999999999', '${M}', 'Boot Camp', $json$${circuitBody}$json$::jsonb);
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values ('${E}', 'bootOwn', '99999999-9999-4999-8999-999999999999', 'Boot Camp',
  '[{"source":"circuit","circuitId":"99999999-9999-4999-8999-999999999999"}]'::jsonb,
  '2026-12-29', 'solo');
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values ('${E}', 'lift1', 'w-lift', 'Morning lift', '[{"name":"Press"}]'::jsonb, '2026-12-29', 'solo');
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence, invitees)
values ('${M}', 'boot1', '99999999-9999-4999-8999-999999999999', 'Boot Camp',
  '[{"source":"circuit","circuitId":"99999999-9999-4999-8999-999999999999"}]'::jsonb,
  '2026-12-29', 'solo', array['${E}','${E2}']::uuid[]);
`));
const runDrill = psql(db, "select id from public.saved_drills where name = 'Run drill';");
const sessionAgain = psql(db, as(M, `select public.saved_drill_session_save(null, 'Speed day', array['${runDrill}']::uuid[]);`)).split('\n').filter(Boolean).pop();
psql(db, as(M, `
insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence)
values ('${M}', 'sessOwn', '${sessionAgain}', 'Speed day',
  '[{"source":"drill_session","sessionId":"${sessionAgain}"}]'::jsonb, '2026-12-29', 'solo');
`));
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'boot1';"), 'trainer');
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'bootOwn';"), 'trainer');
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'sessOwn';"), 'trainer');
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'lift1';"), 'solo');
psql(db, as(M, `update public.program_entries set presence = 'solo' where local_id in ('boot1', 'sessOwn');`));
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'boot1';"), 'trainer');
assert.strictEqual(psql(db, "select presence from public.program_entries where local_id = 'sessOwn';"), 'trainer');
psql(db, as(M, `update public.program_entries set day = '2026-12-30', starts_at = '11:00', ends_at = '12:00' where local_id in ('boot1', 'sessOwn');`));
assert.strictEqual(psql(db, "select day::text from public.program_entries where local_id = 'boot1';"), '2026-12-30');
assert.strictEqual(psql(db, "select day::text from public.program_entries where local_id = 'sessOwn';"), '2026-12-30');
fails(db, as(E, `update public.program_entries set day = '2026-12-30' where owner_id = '${E}' and local_id = 'bootOwn';`), /Only your Master Trainer/);
psql(db, as(E, `update public.program_entries set day = '2026-12-30', starts_at = '08:00', ends_at = '09:00' where owner_id = '${E}' and local_id = 'lift1';`));
assert.strictEqual(psql(db, "select day::text from public.program_entries where local_id = 'lift1';"), '2026-12-30');
psql(db, as(E, `delete from public.program_entries where owner_id = '${E}' and local_id = 'bootOwn';`));
assert.strictEqual(psql(db, "select count(*)::text from public.program_entries where local_id = 'bootOwn';"), '0');
assert.strictEqual(psql(db, "select count(*)::text from public.circuits where id = '99999999-9999-4999-8999-999999999999';"), '1');

const authorBefore = psql(db, "select coalesce(author_id::text, '') from public.program_entries where local_id = 'boot1';");
psql(db, as(E, `select public.circuit_guest_remove('boot1');`));
assert.strictEqual(psql(db, "select count(*)::text from public.circuit_placement_invites where placement_id = 'boot1' and client_id = '" + E + "';"), '0');
assert.strictEqual(psql(db, "select count(*)::text from public.circuit_placement_invites where placement_id = 'boot1' and client_id = '" + E2 + "';"), '1');
assert.strictEqual(psql(db, "select count(*)::text from public.program_entries where local_id = 'boot1';"), '1');
assert.strictEqual(psql(db, "select invitees::text from public.program_entries where local_id = 'boot1';"), '{' + E2 + '}');
assert.strictEqual(psql(db, "select coalesce(author_id::text, '') from public.program_entries where local_id = 'boot1';"), authorBefore);
fails(db, as(E, `select public.circuit_guest_remove('boot1');`), /not found/);
fails(db, as(C, `select public.circuit_guest_remove('boot1');`), /could not be removed/);
fails(db, as(E3, `select public.circuit_guest_remove('boot1');`), /not found/);
psql(db, as(E, `
select set_config('cta.guest_circuit_remove', 'on', true);
update public.program_entries set invitees = array_remove(invitees, '${E2}'::uuid) where local_id = 'boot1';
`));
assert.strictEqual(psql(db, "select count(*)::text from public.circuit_placement_invites where placement_id = 'boot1' and client_id = '" + E2 + "';"), '1');

psql(db, null, path.join(root, 'supabase/migrations/rollback/20261229210000_speed_skills_sessions.sql'));
assert.strictEqual(psql(db, "select count(*)::text from information_schema.tables where table_schema = 'public' and table_name in ('saved_drill_sessions', 'saved_drill_session_drills', 'drill_session_copies');"), '0');
assert.strictEqual(psql(db, "select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'drill_session_copy_visible';"), '0');
assert.strictEqual(psql(db, "select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'circuit_guest_remove';"), '0');
assert.strictEqual(psql(db, "select pg_get_functiondef('public.program_entry_invitees_guard()'::regprocedure) like '%guest_circuit_remove%';"), 'f');

console.log('SPEED SKILLS SESSIONS SQL OK');

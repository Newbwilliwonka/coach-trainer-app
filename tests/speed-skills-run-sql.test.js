// Speed Skills run sessions: tables, RLS, save/merge RPCs, purge, and account cleanup.
// Local Postgres only. Does not touch the live project.
// node tests/speed-skills-run-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261228180000_speed_skills_run_sessions.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');

[
  'create table if not exists public.drill_sessions',
  'create table if not exists public.drill_session_drills',
  'create table if not exists public.drill_session_players',
  'create table if not exists public.drill_session_tries',
  'private.drill_session_is_trainer',
  'private.drill_session_can_read_client',
  'private.is_approved',
  'private.can_build_drills()',
  'A run needs 1 to 20 players.',
  'Tries per player must be 1 to 9.',
  'A run cannot include Self.',
  "interval '48 hours'",
  'drill_merge_manual_player',
  'drill_session_players_drop_empty',
  'purge_expired_drill_manuals',
  'purge-expired-drill-manuals',
  'delete from public.drill_sessions where trainer_id = p_profile',
  'delete from public.drill_session_players where client_id = p_profile',
  'beta_locked = false',
  "snapshot->'segments'"
].forEach(function (bit) {
  assert.ok(sqlText.indexOf(bit) !== -1, bit);
});
assert.ok(sqlText.indexOf('for insert') === -1);
assert.ok(!/create policy[\s\S]{0,80}for update/i.test(sqlText));
assert.ok(!/create policy[\s\S]{0,80}for delete/i.test(sqlText));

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

const db = 'wb_speed_skills_run_test';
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

assert.strictEqual(psql(db, "select relrowsecurity::text from pg_class where relname = 'drill_sessions';"), 'true');
assert.strictEqual(psql(db, "select count(*)::text from pg_policies where tablename = 'drill_sessions' and cmd <> 'SELECT';"), '0');
assert.strictEqual(psql(db, "select count(*)::text from pg_policies where tablename = 'saved_drills' and policyname = 'saved_drills_select';"), '1');

const T = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';
const D = '33333333-3333-4333-8333-333333333333';
const L = '44444444-4444-4444-8444-444444444444';
psql(db, `
insert into auth.users (id, email) values
  ('${T}', 'coach@example.com'),
  ('${C}', 'maya@example.com'),
  ('${D}', 'other@example.com'),
  ('${L}', 'lapsed@example.com');
update public.profiles set membership = 'master_trainer', complimentary = true, display_name = 'Coach' where id = '${T}';
update public.profiles set membership = 'free_client', complimentary = true, display_name = 'Maya Ruiz' where id = '${C}';
update public.profiles set membership = 'free_client', complimentary = true, display_name = 'Other Client' where id = '${D}';
update public.profiles set membership = 'master_trainer', complimentary = false, display_name = 'Lapsed', plan_ended_at = now() - interval '2 days' where id = '${L}';
insert into public.trainer_clients (trainer_id, client_id) values ('${T}', '${C}'), ('${T}', '${D}');
`);

function as(uid, body) {
  return "set role authenticated;\nselect set_config('request.jwt.claim.sub', '" + uid + "', false);\n" + body;
}

const snapshot = {
  cones: [{ n: 1, x: 10, y: 10 }, { n: 2, x: 20, y: 10 }],
  segments: [
    { from: 1, to: 2, distance: 10, distanceUnit: 'yd', angle: 0, side: null, event: 'cut' },
    { from: 2, to: 1, distance: 10, distanceUnit: 'yd', angle: 180, side: null, event: '' }
  ]
};
function runPayload(extra) {
  return Object.assign({
    runId: 'run_ok_1',
    startedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    endedAt: new Date().toISOString(),
    timezone: 'UTC',
    localDate: new Date().toISOString().slice(0, 10),
    drills: [{
      position: 1,
      drillName: 'Shuttle',
      unit: 'yd',
      word: 'lap',
      triesPerPlayer: 3,
      drillSnapshot: snapshot
    }],
    players: [
      { lineOrder: 1, clientId: C, displayName: 'Maya Ruiz' },
      { lineOrder: 2, displayName: 'Walk On' }
    ],
    tries: [{
      drillPosition: 1,
      lineOrder: 1,
      tryNumber: 1,
      totalMs: 9410,
      lapSplitsMs: [4120, 5290],
      eventResults: { 1: 'pass' }
    }]
  }, extra || {});
}

const saved = psql(db, as(T, "select public.drill_save_run($json$" + JSON.stringify(runPayload()) + "$json$::jsonb);"));
assert.ok(/^[0-9a-f-]{36}$/.test(saved.split('\n').pop()), saved);
const again = psql(db, as(T, "select public.drill_save_run($json$" + JSON.stringify(runPayload()) + "$json$::jsonb);"));
assert.strictEqual(again.split('\n').pop(), saved.split('\n').pop());
assert.strictEqual(psql(db, 'select count(*)::text from public.drill_sessions;'), '1');
assert.strictEqual(psql(db, "select status from public.drill_sessions;"), 'completed');
assert.strictEqual(psql(db, "select manual_expires_at is not null from public.drill_session_players where display_name = 'Walk On';"), 't');

fails(db, as(T, "select public.drill_save_run($json$" + JSON.stringify(runPayload({
  runId: 'run_self',
  players: [{ lineOrder: 1, clientId: T, displayName: 'Coach' }]
})) + "$json$::jsonb);"), /Self/);

fails(db, as(T, "select public.drill_save_run($json$" + JSON.stringify(runPayload({
  runId: 'run_email',
  players: [{ lineOrder: 1, displayName: 'kid@example.com' }]
})) + "$json$::jsonb);"), /player name|could not be saved/);

const many = [];
for (let i = 1; i <= 21; i++) many.push({ lineOrder: i, displayName: 'P' + i });
fails(db, as(T, "select public.drill_save_run($json$" + JSON.stringify(runPayload({
  runId: 'run_many',
  players: many
})) + "$json$::jsonb);"), /1 to 20 players/);

fails(db, as(L, "select public.drill_save_run($json$" + JSON.stringify(runPayload({ runId: 'run_lapsed' })) + "$json$::jsonb);"), /Master Trainer|approval|plan/i);

assert.strictEqual(psql(db, as(C, 'select count(*)::text from public.drill_session_tries;')).split('\n').pop(), '1');
assert.strictEqual(psql(db, as(D, 'select count(*)::text from public.drill_sessions;')).split('\n').pop(), '0');
assert.strictEqual(psql(db, as(T, 'select count(*)::text from public.drill_session_players;')).split('\n').pop(), '2');

const walkId = psql(db, "select id from public.drill_session_players where display_name = 'Walk On';");
psql(db, as(T, "select public.drill_merge_manual_player('" + walkId + "', '" + D + "');"));
assert.strictEqual(psql(db, "select client_id is not null and manual_expires_at is null and merged_at is not null from public.drill_session_players where id = '" + walkId + "';"), 't');

psql(db, "delete from public.profiles where id = '" + C + "';");
assert.strictEqual(psql(db, "select count(*)::text from public.drill_session_tries t join public.drill_session_players p on p.id = t.player_id where p.client_id = '" + C + "';"), '0');

psql(db, `
insert into public.drill_session_players (session_id, line_order, display_name, manual_expires_at)
select id, 3, 'Temp Walk', now() - interval '1 hour' from public.drill_sessions limit 1;
`);
psql(db, 'select private.purge_expired_drill_manuals();');
assert.strictEqual(psql(db, "select count(*)::text from public.drill_session_players where display_name = 'Temp Walk';"), '0');

const purgeDef = psql(db, "select pg_get_functiondef('private.purge_ended_account(uuid)'::regprocedure);");
assert.ok(purgeDef.indexOf('beta_locked = false') !== -1);
assert.ok(purgeDef.indexOf('delete from public.drill_sessions where trainer_id = p_profile') !== -1);
assert.ok(purgeDef.indexOf('delete from public.circuit_runs where trainer_id = p_profile') !== -1);

console.log('SPEED SKILLS RUN SQL OK');

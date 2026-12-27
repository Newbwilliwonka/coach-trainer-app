// Speed Skills optional drill-level "word" ('lap' or 'leg') in public.drills_guard().
// Local Postgres only. Does not touch the live project.
// node tests/speed-skills-drill-word-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261227023000_speed_skills_drill_word.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');
assert.ok(sqlText.indexOf("set search_path = ''") !== -1, 'search_path pinned');
assert.ok(sqlText.indexOf('security definer') !== -1, 'security definer');
assert.ok(sqlText.indexOf('Choose a plan to continue.') !== -1, 'preserves Phase 1 error wording');
assert.ok(sqlText.indexOf('Your account is waiting for approval.') === -1, 'no stale approval wording');
assert.ok(sqlText.indexOf("new.data - 'start' - 'word'") !== -1, 'allows optional start and word');
assert.ok(sqlText.indexOf('Choose Lap or Leg.') !== -1, 'validates word');

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else { args.push('-f', '-'); opts.input = sql; }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) { console.error(res.stdout); console.error(res.stderr); process.exit(res.status || 1); }
  return (res.stdout || '').trim();
}

const db = 'wb_speed_skills_drill_word_test';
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

assert.strictEqual(psql(db, "select prosecdef::text from pg_proc where oid = 'public.drills_guard()'::regprocedure;"), 'true');
assert.ok(psql(db, "select array_to_string(proconfig, ',') from pg_proc where oid = 'public.drills_guard()'::regprocedure;").indexOf('search_path=') !== -1);

const M = '00000000-0000-4000-8000-000000000001';
function drill(extra) {
  return JSON.stringify(Object.assign({
    cones: [
      { n: 1, x: 10, y: 10 },
      { n: 2, x: 20, y: 10 }
    ],
    segments: [
      { from: 1, to: 2, distance: 10, distanceUnit: 'yd', angle: 0, side: null, event: '' }
    ]
  }, extra || {}));
}

psql(db, `
insert into auth.users (id, email) values ('${M}', 'master@example.com');
update public.profiles set membership = 'master_trainer', complimentary = true where id = '${M}';
`);

const accepted = [
  ['omitted word', {}],
  ['omitted word with start', { start: 'right' }],
  ["word lap", { word: 'lap' }],
  ["word leg", { word: 'leg' }],
  ["word lap with start", { word: 'lap', start: 'left' }],
  ["word leg with start", { word: 'leg', start: 'right' }]
];
accepted.forEach(function (entry, i) {
  const name = 'Word ok ' + i;
  psql(db, `
set role authenticated;
select set_config('request.jwt.claim.sub', '${M}', false);
insert into public.saved_drills (name, unit, sort_order, data)
values ('${name}', 'imperial', 0, $json$${drill(entry[1])}$json$::jsonb);
`);
  assert.strictEqual(psql(db, "select count(*)::text from public.saved_drills where name = '" + name + "';"), '1', 'accepted ' + entry[0]);
});

function rejects(label, extra, message) {
  psql(db, `
set role authenticated;
select set_config('request.jwt.claim.sub', '${M}', false);
do $$
begin
  insert into public.saved_drills (name, unit, sort_order, data)
  values ('Word bad', 'imperial', 0, $json$${drill(extra)}$json$::jsonb);
  raise exception 'saved invalid drill: ${label}';
exception when others then
  if SQLERRM like '%saved invalid drill%' then raise; end if;
  if SQLERRM not like '%${message}%' then
    raise exception 'unexpected error for ${label}: %', SQLERRM;
  end if;
end $$;
`);
}

[
  ['word rep', { word: 'rep' }],
  ['word null', { word: null }],
  ['word number', { word: 123 }],
  ['word rep with start', { word: 'rep', start: 'left' }]
].forEach(function (entry) { rejects(entry[0], entry[1], 'Choose Lap or Leg.'); });

[
  ['unknown top-level key', { extra: true }],
  ['unknown top-level key with word', { word: 'leg', extra: true }]
].forEach(function (entry) { rejects(entry[0], entry[1], 'That drill could not be saved.'); });

psql('postgres', 'drop database if exists ' + db + ';');
console.log('speed skills drill word sql ok');

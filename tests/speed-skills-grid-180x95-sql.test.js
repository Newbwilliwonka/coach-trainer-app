// Speed Skills 180 x 95 m usable field bounds in public.drills_guard().
// Local Postgres only. Does not touch the live project.
// node tests/speed-skills-grid-180x95-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261226163000_speed_skills_grid_180x95m.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');
assert.ok(sqlText.indexOf("set search_path = ''") !== -1, 'search_path pinned');
assert.ok(sqlText.indexOf('security definer') !== -1, 'security definer');
assert.ok(sqlText.indexOf('Choose a plan to continue.') !== -1, 'preserves Phase 1 error wording');
assert.ok(sqlText.indexOf('Your account is waiting for approval.') === -1, 'no stale approval wording');

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else { args.push('-f', '-'); opts.input = sql; }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) { console.error(res.stdout); console.error(res.stderr); process.exit(res.status || 1); }
  return (res.stdout || '').trim();
}

const db = 'wb_speed_skills_grid_180x95_test';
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
const wide = JSON.stringify({
  cones: [
    { n: 1, x: 1.093613, y: 1.093613 },
    { n: 2, x: 197.944007, y: 104.986877 }
  ],
  segments: [
    { from: 1, to: 2, distance: 180, distanceUnit: 'm', angle: 0, side: null, event: '' }
  ]
});
const outOfBounds = [
  ['x below 1m border', { n: 1, x: 1.09, y: 50 }],
  ['x above 181m', { n: 1, x: 197.95, y: 50 }],
  ['y below 1m border', { n: 1, x: 50, y: 1.09 }],
  ['y above 96m', { n: 1, x: 50, y: 104.99 }]
];

psql(db, `
insert into auth.users (id, email) values ('${M}', 'master@example.com');
update public.profiles set membership = 'master_trainer', complimentary = true where id = '${M}';
set role authenticated;
select set_config('request.jwt.claim.sub', '${M}', false);
insert into public.saved_drills (name, unit, sort_order, data)
values ('Wide 180x95m', 'metric', 0, $json$${wide}$json$::jsonb);
`);

assert.strictEqual(psql(db, "select count(*)::text from public.saved_drills where name = 'Wide 180x95m';"), '1', 'wide 180x95m drill saved');

outOfBounds.forEach(function (entry) {
  const payload = JSON.stringify({ cones: [entry[1]], segments: [] });
  psql(db, `
set role authenticated;
select set_config('request.jwt.claim.sub', '${M}', false);
do $$
begin
  insert into public.saved_drills (name, unit, sort_order, data)
  values ('OOB', 'metric', 0, $json$${payload}$json$::jsonb);
  raise exception 'saved out of bounds: ${entry[0]}';
exception when others then
  if SQLERRM like '%saved out of bounds%' then raise; end if;
  if SQLERRM not like '%Move that cone inside the field.%' then
    raise exception 'unexpected error for ${entry[0]}: %', SQLERRM;
  end if;
end $$;
`);
});

psql('postgres', 'drop database if exists ' + db + ';');
console.log('speed skills grid 180x95 sql ok');

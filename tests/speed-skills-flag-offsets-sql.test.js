// Speed Skills optional startFlag / finishFlag offsets in public.drills_guard().
// Local Postgres only. Does not touch the live project.
// node tests/speed-skills-flag-offsets-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261228033000_speed_skills_flag_offsets.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');
assert.ok(sqlText.indexOf("set search_path = ''") !== -1, 'search_path pinned');
assert.ok(sqlText.indexOf('security definer') !== -1, 'security definer');
assert.ok(sqlText.indexOf('Choose a plan to continue.') !== -1, 'preserves Phase 1 error wording');
assert.ok(sqlText.indexOf("new.data - 'start' - 'word' - 'startFlag' - 'finishFlag'") !== -1, 'allows optional flag offsets');
assert.ok(sqlText.indexOf("array['dx', 'dy']::text[]") !== -1, 'offset object is dx/dy only');
assert.ok(sqlText.indexOf("(fdx * fdx + fdy * fdy) > 4.00001") !== -1, 'radius 2 guard');
assert.ok(sqlText.indexOf('Move that flag closer to its spot.') !== -1);

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else { args.push('-f', '-'); opts.input = sql; }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) { console.error(res.stdout); console.error(res.stderr); process.exit(res.status || 1); }
  return (res.stdout || '').trim();
}

const db = 'wb_speed_skills_flag_offsets_test';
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

function insertNamed(name, data) {
  psql(db, `
set role authenticated;
select set_config('request.jwt.claim.sub', '${M}', false);
insert into public.saved_drills (name, unit, sort_order, data)
values ('${name}', 'imperial', 0, $json$${data}$json$::jsonb);
`);
}

[
  ['omitted offsets', {}],
  ['start only', { startFlag: { dx: 0.5, dy: -0.25 } }],
  ['finish only', { finishFlag: { dx: -1, dy: 1 } }],
  ['both flags', { startFlag: { dx: 2, dy: 0 }, finishFlag: { dx: 0, dy: -2 } }],
  ['six decimals', { startFlag: { dx: 1.234567, dy: -0.000001 } }],
  ['with start and word', { start: 'left', word: 'leg', startFlag: { dx: 0.1, dy: 0.2 } }]
].forEach(function (entry, i) {
  const name = 'Flag ok ' + i;
  insertNamed(name, drill(entry[1]));
  assert.strictEqual(psql(db, "select count(*)::text from public.saved_drills where name = '" + name + "';"), '1', 'accepted ' + entry[0]);
});

function rejects(label, extra, message) {
  psql(db, `
set role authenticated;
select set_config('request.jwt.claim.sub', '${M}', false);
do $$
begin
  insert into public.saved_drills (name, unit, sort_order, data)
  values ('Flag bad', 'imperial', 0, $json$${drill(extra)}$json$::jsonb);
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
  ['null start', { startFlag: null }, 'Move that flag closer to its spot.'],
  ['missing dy', { startFlag: { dx: 0.2 } }, 'Move that flag closer to its spot.'],
  ['extra key', { startFlag: { dx: 0.2, dy: 0.1, dz: 0 } }, 'Move that flag closer to its spot.'],
  ['string dx', { startFlag: { dx: '0.2', dy: 0 } }, 'Move that flag closer to its spot.'],
  ['seven decimals', { startFlag: { dx: 0.1234567, dy: 0 } }, 'Move that flag closer to its spot.'],
  ['radius over 2', { finishFlag: { dx: 1.5, dy: 1.5 } }, 'Move that flag closer to its spot.'],
  ['dx over 2', { startFlag: { dx: 2.1, dy: 0 } }, 'Move that flag closer to its spot.']
].forEach(function (entry) {
  if (!entry[1]) return;
  rejects(entry[0], entry[1], entry[2]);
});

insertNamed('Flag zero', drill({ startFlag: { dx: 0, dy: 0 } }));
assert.strictEqual(psql(db, "select count(*)::text from public.saved_drills where name = 'Flag zero';"), '1', 'zero offset is valid if sent');

psql('postgres', 'drop database if exists ' + db + ';');
console.log('speed skills flag offsets sql ok');

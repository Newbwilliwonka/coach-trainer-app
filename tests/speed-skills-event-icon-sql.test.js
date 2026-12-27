// Speed Skills optional eventIcon / eventSpots in public.drills_guard().
// Local Postgres only. Does not touch the live project.
// node tests/speed-skills-event-icon-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261227140000_speed_skills_event_icon.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');
assert.ok(sqlText.indexOf("set search_path = ''") !== -1, 'search_path pinned');
assert.ok(sqlText.indexOf('security definer') !== -1, 'security definer');
assert.ok(sqlText.indexOf('Choose a plan to continue.') !== -1, 'preserves Phase 1 error wording');
assert.ok(sqlText.indexOf("item - 'move' - 'turn' - 'eventIcon' - 'eventSpots'") !== -1, 'allows optional event icon fields');
assert.ok(sqlText.indexOf("ev_icon !~ '^[a-z][a-z0-9_]{0,31}$'") !== -1, 'validates event icon slug');
assert.ok(sqlText.indexOf('private.drill_num((item->\'eventSpots\')->(j - 1), 0.001, 0.999)') !== -1, 'spots stay inside the lap');
assert.ok(sqlText.indexOf('Too many event spots on one lap.') !== -1);
assert.ok(sqlText.indexOf('Choose an event icon first.') !== -1);

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else { args.push('-f', '-'); opts.input = sql; }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) { console.error(res.stdout); console.error(res.stderr); process.exit(res.status || 1); }
  return (res.stdout || '').trim();
}

const db = 'wb_speed_skills_event_icon_test';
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
function drill(segExtra) {
  const seg = Object.assign({
    from: 1, to: 2, distance: 10, distanceUnit: 'yd', angle: 0, side: null, event: ''
  }, segExtra || {});
  return JSON.stringify({
    cones: [
      { n: 1, x: 10, y: 10 },
      { n: 2, x: 20, y: 10 }
    ],
    segments: [seg]
  });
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

const accepted = [
  ['omitted icon and spots', {}],
  ['icon only', { eventIcon: 'hurdle' }],
  ['icon with spots', { eventIcon: 'hurdle', eventSpots: [0.25, 0.5, 0.75] }],
  ['icon with edge spots', { eventIcon: 'hurdle', eventSpots: [0.001, 0.999] }],
  ['icon with empty spots', { eventIcon: 'hurdle', eventSpots: [] }],
  ['snake slug', { eventIcon: 'high_hurdle' }],
  ['move turn and icon', { move: 'sprint', turn: 'auto', eventIcon: 'hurdle', eventSpots: [0.4] }]
];
accepted.forEach(function (entry, i) {
  const name = 'Event ok ' + i;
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
  values ('Event bad', 'imperial', 0, $json$${drill(extra)}$json$::jsonb);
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
  ['uppercase slug', { eventIcon: 'Hurdle' }, 'Choose a valid event icon.'],
  ['empty slug', { eventIcon: '' }, 'Choose a valid event icon.'],
  ['leading digit', { eventIcon: '1hurdle' }, 'Choose a valid event icon.'],
  ['hyphen slug', { eventIcon: 'high-hurdle' }, 'Choose a valid event icon.'],
  ['too long slug', { eventIcon: 'abcdefghijklmnopqrstuvwxyzabcdefg' }, 'Choose a valid event icon.'],
  ['icon number', { eventIcon: 1 }, 'Choose a valid event icon.'],
  ['icon null', { eventIcon: null }, 'Choose a valid event icon.']
].forEach(function (entry) { rejects(entry[0], entry[1], entry[2]); });

[
  ['spot zero', { eventIcon: 'hurdle', eventSpots: [0] }, 'Move that event inside the lap.'],
  ['spot one', { eventIcon: 'hurdle', eventSpots: [1] }, 'Move that event inside the lap.'],
  ['spot negative', { eventIcon: 'hurdle', eventSpots: [-0.2] }, 'Move that event inside the lap.'],
  ['spot over one', { eventIcon: 'hurdle', eventSpots: [1.2] }, 'Move that event inside the lap.'],
  ['spot string', { eventIcon: 'hurdle', eventSpots: ['0.4'] }, 'Move that event inside the lap.']
].forEach(function (entry) { rejects(entry[0], entry[1], entry[2]); });

rejects('spots without icon', { eventSpots: [0.4] }, 'Choose an event icon first.');
rejects('spots not array', { eventIcon: 'hurdle', eventSpots: 0.4 }, 'That drill could not be saved.');

const tooMany = [];
for (let i = 0; i < 21; i++) tooMany.push(Number((0.1 + i * 0.04).toFixed(3)));
rejects('21 spots', { eventIcon: 'hurdle', eventSpots: tooMany }, 'Too many event spots on one lap.');

const twenty = [];
for (let i = 0; i < 20; i++) twenty.push(Number((0.05 + i * 0.045).toFixed(3)));
insertNamed('Event twenty', drill({ eventIcon: 'hurdle', eventSpots: twenty }));
assert.strictEqual(psql(db, "select count(*)::text from public.saved_drills where name = 'Event twenty';"), '1', '20 spots accepted');

psql('postgres', 'drop database if exists ' + db + ';');
console.log('speed skills event icon sql ok');

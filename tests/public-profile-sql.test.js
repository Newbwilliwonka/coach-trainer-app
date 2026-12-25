// Public profile RPC, hub author ids, and request inbox clientId. Local Postgres only.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261225180000_public_profile.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');
[
  'public.public_profile',
  'security definer',
  "set search_path to ''",
  'private.is_approved',
  'isLinkedClient',
  'p.author_id',
  'r.author_id',
  "'clientId', r.client_id"
].forEach(function (bit) {
  assert.ok(sqlText.indexOf(bit) !== -1, bit);
});
assert.ok(sqlText.indexOf('alter view public.hub_feed owner to postgres') !== -1);

const TRAINER = '11111111-1111-4111-8111-111111111111';
const MASTER = '22222222-2222-4222-8222-222222222222';
const CLIENT = '33333333-3333-4333-8333-333333333333';
const FAN = '44444444-4444-4444-8444-444444444444';
const TEMP = '55555555-5555-4555-8555-555555555555';
const BANNED = '66666666-6666-4666-8666-666666666666';
const WAIT = '77777777-7777-4777-8777-777777777777';
const POST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-d', db];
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
  return res.stdout || '';
}

const files = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .filter(function (name) { return name.endsWith('.sql'); })
  .sort();

psql('postgres', 'drop database if exists wb_public_profile_test;\ncreate database wb_public_profile_test;\n');
psql('wb_public_profile_test', `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;
create publication supabase_realtime;
`);
files.forEach(function (name) {
  psql('wb_public_profile_test', null, path.join(root, 'supabase/migrations', name));
});

psql('wb_public_profile_test', `
insert into auth.users (id, email) values
  ('${TRAINER}', 'coach@example.com'),
  ('${MASTER}', 'master@example.com'),
  ('${CLIENT}', 'ada@example.com'),
  ('${FAN}', 'fan@example.com'),
  ('${TEMP}', 'temp@example.com'),
  ('${BANNED}', 'banned@example.com'),
  ('${WAIT}', 'wait@example.com');
update public.profiles set access_approved = true, complimentary = true, membership = 'trainer', display_name = 'Kim Alvarez',
  bio = 'Coach', city = 'Austin', state = 'Texas', online_only = false, service_type = 'both', listed = true
  where id = '${TRAINER}';
update public.profiles set access_approved = true, complimentary = true, membership = 'master_trainer', display_name = 'Marco Reyes',
  bio = 'Strength coach', city = 'Austin', state = 'TX', online_only = false, service_type = 'in_person',
  listed = true, verified_until = current_date + 10
  where id = '${MASTER}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Sam Patel',
  bio = 'First 10K', online_only = true, city = null, state = null
  where id = '${CLIENT}';
update public.profiles set access_approved = true, complimentary = true, membership = 'enthusiast', display_name = 'Jo Park',
  bio = null, city = 'Dallas', state = 'Texas', online_only = false
  where id = '${FAN}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Temp Client',
  online_only = false, city = 'Houston', state = 'TX'
  where id = '${TEMP}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Banned Person',
  banned_at = now()
  where id = '${BANNED}';
update public.profiles set access_approved = false, membership = 'free_client', display_name = 'Waiting'
  where id = '${WAIT}';
insert into public.trainer_clients (trainer_id, client_id) values ('${TRAINER}', '${CLIENT}');
insert into public.trainer_temp_links (trainer_id, client_id, expires_at)
  values ('${TRAINER}', '${TEMP}', now() + interval '5 days');
insert into public.hub_posts (id, author_id, title, body)
  values ('${POST}', '${MASTER}', 'Welcome', 'Hello hub');
insert into private.trainer_locations (trainer_id, slot, latitude, longitude, city, region, country)
  values ('${MASTER}', 1, 30.27, -97.74, 'Austin', 'TX', 'US');
`);

function asUser(uid, sql) {
  return psql('wb_public_profile_test', "select set_config('request.jwt.claim.sub', '" + uid + "', false);\n" + sql);
}

const selfCard = asUser(MASTER, "select public.public_profile('" + MASTER + "'::uuid);");
assert.ok(selfCard.indexOf('Marco Reyes') !== -1);
assert.ok(selfCard.indexOf('"isLinkedClient": false') !== -1 || selfCard.indexOf('"isLinkedClient":false') !== -1);
assert.ok(selfCard.indexOf('Austin') !== -1);
assert.ok(selfCard.indexOf('@') === -1);
assert.ok(selfCard.indexOf('30.27') === -1);

const onlineCard = asUser(FAN, "select public.public_profile('" + CLIENT + "'::uuid);");
assert.ok(onlineCard.indexOf('"onlineOnly": true') !== -1 || onlineCard.indexOf('"onlineOnly":true') !== -1);
assert.ok(onlineCard.indexOf('Sam Patel') !== -1);

const linked = asUser(TRAINER, "select public.public_profile('" + CLIENT + "'::uuid);");
assert.ok(linked.indexOf('"isLinkedClient": true') !== -1 || linked.indexOf('"isLinkedClient":true') !== -1);

const temp = asUser(TRAINER, "select public.public_profile('" + TEMP + "'::uuid);");
assert.ok(temp.indexOf('"isLinkedClient": false') !== -1 || temp.indexOf('"isLinkedClient":false') !== -1);

const banned = asUser(FAN, "select public.public_profile('" + BANNED + "'::uuid);");
assert.ok(banned.indexOf('Banned Person') === -1);

const feed = asUser(FAN, "select author_id from public.hub_feed where id = '" + POST + "';");
assert.ok(feed.indexOf(MASTER) !== -1);

assert.ok(sqlText.indexOf('if city_val is null and state_val is null then') !== -1);

psql('wb_public_profile_test', "alter table private.trainer_locations drop constraint if exists trainer_locations_region;");
psql('wb_public_profile_test', "update private.trainer_locations set region = '   ' where trainer_id = '" + MASTER + "';");
const paired = asUser(FAN, "select public.public_profile('" + MASTER + "'::uuid);");
assert.ok(paired.indexOf('Austin') !== -1);
assert.ok(paired.indexOf('"state": null') !== -1 || paired.indexOf('"state":null') !== -1);

console.log('PUBLIC PROFILE SQL OK');

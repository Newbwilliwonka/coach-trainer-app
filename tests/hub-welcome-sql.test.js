// Welcome pin, per-user reads, and Hub unread counts. Local Postgres only.
// Does not touch the live project. node tests/hub-welcome-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migName = '20261222140000_hub_welcome_pin.sql';
const migFile = path.join(root, 'supabase/migrations', migName);
const sqlText = fs.readFileSync(migFile, 'utf8');
assert.ok(sqlText.includes('public.hub_post_reads'));
assert.ok(!/email/i.test(sqlText));

const AUTHOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OLD = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FREE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ENTH = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const TRAIN = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const MASTER = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const STRANGER = '99999999-9999-4999-8999-999999999999';
const WELCOME = '010266e3-597b-4eef-b476-d86c3e547e15';
const OTHER = '11111111-1111-4111-8111-111111111111';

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

const migrations = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .filter(function (name) { return name.endsWith('.sql'); })
  .sort();
// Replay the welcome-pin file on the schema it shipped with. Later migrations
// append hub_feed.author_id, so re-applying the older view after those files
// fails with "cannot drop columns from view".
const throughWelcome = migrations.filter(function (name) { return name <= migName; });
const afterWelcome = migrations.filter(function (name) { return name > migName; });

psql('postgres', 'drop database if exists wb_hub_welcome_test;\ncreate database wb_hub_welcome_test;\n');
psql('wb_hub_welcome_test', `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
create publication supabase_realtime;
`);
throughWelcome.forEach(function (name) {
  psql('wb_hub_welcome_test', null, path.join(root, 'supabase/migrations', name));
});
psql('wb_hub_welcome_test', null, migFile);

psql('wb_hub_welcome_test', `
insert into auth.users (id, email) values
  ('${AUTHOR}', 'author@example.com'),
  ('${OLD}', 'old@example.com'),
  ('${FREE}', 'free@example.com'),
  ('${ENTH}', 'enth@example.com'),
  ('${TRAIN}', 'train@example.com'),
  ('${MASTER}', 'master@example.com'),
  ('${STRANGER}', 'stranger@example.com');
update public.profiles set access_approved = true, complimentary = true, membership = 'trainer', display_name = 'Coach Kim',
  created_at = '2026-12-01T00:00:00Z' where id = '${AUTHOR}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Old Client',
  created_at = '2026-12-01T00:00:00Z' where id = '${OLD}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Free New',
  created_at = '2026-12-22T13:00:00Z' where id = '${FREE}';
update public.profiles set access_approved = true, complimentary = true, membership = 'enthusiast', display_name = 'Enth New',
  created_at = '2026-12-22T13:00:00Z' where id = '${ENTH}';
update public.profiles set access_approved = true, complimentary = true, membership = 'trainer', display_name = 'Train New',
  created_at = '2026-12-22T13:00:00Z' where id = '${TRAIN}';
update public.profiles set access_approved = true, complimentary = true, membership = 'master_trainer', display_name = 'Master New',
  created_at = '2026-12-22T13:00:00Z' where id = '${MASTER}';
update public.profiles set access_approved = true, complimentary = true, membership = 'enthusiast', display_name = 'Stranger',
  created_at = '2026-12-22T13:00:00Z' where id = '${STRANGER}';
`);

psql('wb_hub_welcome_test', `
insert into public.hub_posts (id, author_id, title, body, created_at, updated_at, activity_at)
values
  ('${WELCOME}', '${AUTHOR}', 'Welcome', 'Glad you are here.', '2026-12-22T12:34:38.926085+00', '2026-12-22T12:34:38.926085+00', '2026-12-22T12:34:38.926085+00'),
  ('${OTHER}', '${AUTHOR}', 'Later note', 'A normal post.', '2026-12-22T18:00:00Z', '2026-12-22T18:00:00Z', '2026-12-22T18:00:00Z');
`);

psql('wb_hub_welcome_test', null, migFile);

afterWelcome.forEach(function (name) {
  psql('wb_hub_welcome_test', null, path.join(root, 'supabase/migrations', name));
});

psql('wb_hub_welcome_test', `
do $$
declare stamped timestamptz;
begin
  select welcome_pinned_at into stamped from public.hub_posts where id = '${WELCOME}';
  if stamped is null then raise exception 'welcome stamp missing'; end if;
  if stamped <> '2026-12-22T12:34:38.926085+00'::timestamptz then
    raise exception 'welcome stamp %', stamped;
  end if;
  if (select welcome_pinned_at from public.hub_posts where id = '${OTHER}') is not null then
    raise exception 'ordinary post was pinned';
  end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '${AUTHOR}', false);
do $$
declare n int;
begin
  if public.hub_welcome_unread() then raise exception 'author got welcome unread'; end if;
  select (public.nav_badges()->>'hub')::int into n;
  if n <> 0 then raise exception 'author hub %', n; end if;
end $$;

select set_config('request.jwt.claim.sub', '${OLD}', false);
do $$
declare n int;
begin
  if public.hub_welcome_unread() then raise exception 'existing member got welcome unread'; end if;
  select (public.nav_badges()->>'hub')::int into n;
  if n <> 0 then raise exception 'existing hub %', n; end if;
  if exists (select 1 from public.hub_unread_replies() u where u.post_id = '${WELCOME}') then
    raise exception 'existing member saw welcome unread row';
  end if;
end $$;
`);

['FREE', 'ENTH', 'TRAIN', 'MASTER'].forEach(function (key) {
  const id = { FREE: FREE, ENTH: ENTH, TRAIN: TRAIN, MASTER: MASTER }[key];
  psql('wb_hub_welcome_test', `
set role authenticated;
select set_config('request.jwt.claim.sub', '${id}', false);
do $$
declare n int; unread int;
begin
  if not public.hub_welcome_unread() then raise exception '${key} missed welcome unread'; end if;
  select (public.nav_badges()->>'hub')::int into n;
  if n < 1 then raise exception '${key} hub badge %', n; end if;
  select u.unread into unread from public.hub_unread_replies() u where u.post_id = '${WELCOME}';
  if unread <> 1 then raise exception '${key} welcome unread %', unread; end if;
  perform public.nav_mark_seen('hub');
  if not public.hub_welcome_unread() then raise exception '${key} opening hub cleared welcome'; end if;
  select (public.nav_badges()->>'hub')::int into n;
  if n < 1 then raise exception '${key} hub badge cleared by opening hub %', n; end if;
  perform public.mark_hub_post_read('${WELCOME}'::uuid);
  perform public.mark_hub_post_read('${WELCOME}'::uuid);
  if public.hub_welcome_unread() then raise exception '${key} welcome stayed unread'; end if;
  select (public.nav_badges()->>'hub')::int into n;
  if n <> 0 then raise exception '${key} hub after read %', n; end if;
  if exists (select 1 from public.hub_unread_replies() u where u.post_id = '${WELCOME}') then
    raise exception '${key} welcome unread row remained';
  end if;
  if public.nav_badges() - 'messages' - 'hub' - 'tracking' - 'workouts' <> '{}'::jsonb then
    raise exception 'extra badge fields %', public.nav_badges();
  end if;
  if position('@' in public.nav_badges()::text) > 0 then
    raise exception 'badges leaked an email';
  end if;
end $$;
`);
});

psql('wb_hub_welcome_test', `
set role authenticated;
select set_config('request.jwt.claim.sub', '${FREE}', false);
do $$
declare n int;
begin
  select count(*) into n from public.hub_post_reads;
  if n <> 1 then raise exception 'reader saw % read rows', n; end if;
end $$;

select set_config('request.jwt.claim.sub', '${STRANGER}', false);
do $$
declare n int;
begin
  select count(*) into n from public.hub_post_reads;
  if n <> 0 then raise exception 'stranger read another person %', n; end if;
  begin
    insert into public.hub_post_reads (post_id, user_id) values ('${WELCOME}', '${FREE}');
    raise exception 'stranger wrote another person';
  exception when others then
    if sqlerrm not like '%row-level security%' and sqlerrm not like '%violates%' then raise; end if;
  end;
  begin
    update public.hub_post_reads set read_at = now() where user_id = '${FREE}';
    if found then raise exception 'stranger updated another person'; end if;
  exception when others then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
end $$;

reset role;
do $$
begin
  if (select count(*) from public.hub_post_reads where post_id = '${WELCOME}') <> 4 then
    raise exception 'expected four reads';
  end if;
end $$;
`);

console.log('HUB WELCOME SQL OK');

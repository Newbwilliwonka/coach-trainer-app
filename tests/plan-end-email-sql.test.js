// Delete-guard column and functions. Local Postgres only. Does not touch the live project.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const forward = path.join(root, 'supabase/migrations/20261215160000_account_deletion_started.sql');
const rollback = path.join(root, 'supabase/migrations/rollback/20261215160000_account_deletion_started.sql');
const DB = 'wb_plan_end_email_test';
const U = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';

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

psql('postgres', 'drop database if exists ' + DB + ';\ncreate database ' + DB + ';\n');
psql(DB, `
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
`);
migrations.forEach(function (name) {
  psql(DB, null, path.join(root, 'supabase/migrations', name));
});
psql(DB, null, forward);

const out = psql(DB, `
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.jwt.claim.role', '', false);
insert into auth.users (id, email) values
  ('${U}', 'coach@example.com'),
  ('${C}', 'ada@example.com');
update public.profiles set access_approved = true, membership = 'trainer', display_name = 'Coach Kim' where id = '${U}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Ada' where id = '${C}';
insert into public.trainer_clients (trainer_id, client_id) values ('${U}', '${C}');

do $$
declare
  seen timestamptz;
  kept timestamptz;
  grace timestamptz;
  n int;
  def text;
begin
  select deletion_started_at into seen from public.profiles where id = '${U}';
  if seen is not null then raise exception 'a new column was filled on an existing row'; end if;

  if has_column_privilege('authenticated', 'public.profiles', 'deletion_started_at', 'update')
     or has_column_privilege('anon', 'public.profiles', 'deletion_started_at', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'deletion_started_at', 'insert')
     or has_column_privilege('anon', 'public.profiles', 'deletion_started_at', 'insert') then
    raise exception 'a signed-in role can write deletion_started_at';
  end if;
  if has_function_privilege('authenticated', 'public.mark_account_deletion_started(uuid)', 'execute')
     or has_function_privilege('anon', 'public.mark_account_deletion_started(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.rollback_trainer_departure(uuid)', 'execute')
     or has_function_privilege('anon', 'public.rollback_trainer_departure(uuid)', 'execute') then
    raise exception 'a client can run the delete-guard functions';
  end if;
  if not has_function_privilege('service_role', 'public.mark_account_deletion_started(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.rollback_trainer_departure(uuid)', 'execute') then
    raise exception 'service role cannot run the delete-guard functions';
  end if;

  perform set_config('request.jwt.claim.role', 'authenticated', true);
  begin
    perform public.mark_account_deletion_started('${U}');
    raise exception 'authenticated was allowed to mark deletion';
  exception
    when others then
      if sqlerrm = 'authenticated was allowed to mark deletion' then
        raise;
      end if;
  end;
  perform set_config('request.jwt.claim.role', 'anon', true);
  begin
    perform public.rollback_trainer_departure('${U}');
    raise exception 'anon was allowed to roll back a departure';
  exception
    when others then
      if sqlerrm = 'anon was allowed to roll back a departure' then
        raise;
      end if;
  end;
  perform set_config('request.jwt.claim.role', '', true);

  perform public.mark_account_deletion_started('${U}');
  select deletion_started_at into seen from public.profiles where id = '${U}';
  if seen is null then raise exception 'service role did not mark the account'; end if;
  update public.profiles set deletion_started_at = '2020-01-01T00:00:00Z' where id = '${U}';
  perform public.mark_account_deletion_started('${U}');
  select deletion_started_at into kept from public.profiles where id = '${U}';
  if kept <> '2020-01-01T00:00:00Z' then
    raise exception 'a second mark moved the timestamp';
  end if;

  update public.profiles set trainer_left_grace_until = now() + interval '7 days' where id = '${C}';
  perform public.rollback_trainer_departure('${U}');
  select deletion_started_at into seen from public.profiles where id = '${U}';
  select trainer_left_grace_until into grace from public.profiles where id = '${C}';
  if seen is not null then raise exception 'rollback left the deletion marker'; end if;
  if grace is not null then raise exception 'rollback stopped clearing free-client grace'; end if;

  begin
    perform public.mark_account_deletion_started(null);
    raise exception 'a missing account was marked';
  exception
    when others then
      if sqlerrm = 'a missing account was marked' then
        raise;
      end if;
  end;
end
$$;
`);

assert.ok(out.indexOf('ERROR') === -1, out);
psql(DB, null, rollback);
const after = psql(DB, `
do $$
declare
  n int;
  grace timestamptz;
  def text;
begin
  select count(*) into n
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'deletion_started_at';
  if n <> 0 then raise exception 'rollback left deletion_started_at'; end if;
  select count(*) into n from pg_proc where proname = 'mark_account_deletion_started';
  if n <> 0 then raise exception 'rollback left mark_account_deletion_started'; end if;
  select pg_get_functiondef('public.rollback_trainer_departure(uuid)'::regprocedure) into def;
  if position('deletion_started_at' in def) > 0 then
    raise exception 'rollback_trainer_departure still mentions the marker';
  end if;
  if position('trainer_left_grace_until' in def) = 0 then
    raise exception 'rollback_trainer_departure lost the grace clear';
  end if;
  update public.profiles set trainer_left_grace_until = now() + interval '7 days' where id = '${C}';
  perform public.rollback_trainer_departure('${U}');
  select trainer_left_grace_until into grace from public.profiles where id = '${C}';
  if grace is not null then raise exception 'restored rollback did not clear grace'; end if;
end
$$;
`);
assert.ok(after.indexOf('ERROR') === -1, after);

psql(DB, null, forward);
psql(DB, null, forward);
const again = psql(DB, `
do $$
declare
  seen timestamptz;
begin
  perform public.mark_account_deletion_started('${U}');
  select deletion_started_at into seen from public.profiles where id = '${U}';
  if seen is null then raise exception 'the forward file did not apply again'; end if;
  perform public.rollback_trainer_departure('${U}');
  select deletion_started_at into seen from public.profiles where id = '${U}';
  if seen is not null then raise exception 'a second apply left the marker stuck'; end if;
end
$$;
`);
assert.ok(again.indexOf('ERROR') === -1, again);
assert.ok(migrations.indexOf('20261215160000_account_deletion_started.sql') !== -1);
console.log('PLAN END EMAIL SQL OK');

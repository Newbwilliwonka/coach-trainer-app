// Account deletion foreign keys and the Free Client grace window.
// Local Postgres only. Does not touch the live project.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migrationName = '20261201160000_delete_account.sql';
const passwordMigration = '20261220150000_delete_account_password_check.sql';
const DB = 'wb_delete_account_test';
const T = '11111111-1111-4111-8111-111111111111';
const F = '22222222-2222-4222-8222-222222222222';
const E = '33333333-3333-4333-8333-333333333333';
const N = '44444444-4444-4444-8444-444444444444';
const A = '55555555-5555-4555-8555-555555555555';
const COPY_F = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const COPY_E = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const ENTRY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';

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
create table auth.users (id uuid primary key, email text, encrypted_password text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;
`);
migrations.forEach(function (name) {
  psql(DB, null, path.join(root, 'supabase/migrations', name));
});

const out = psql(DB, `
select set_config('request.jwt.claim.sub', '', false);
insert into auth.users (id, email) values
  ('${T}', 'coach@example.com'),
  ('${F}', 'free@example.com'),
  ('${E}', 'fan@example.com'),
  ('${N}', 'next@example.com'),
  ('${A}', 'kinisiathletics@gmail.com');
update public.profiles set access_approved = true, membership = 'trainer', display_name = 'Coach Kim' where id = '${T}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Free Client' where id = '${F}';
update public.profiles set access_approved = true, membership = 'enthusiast', display_name = 'Fan' where id = '${E}';
update public.profiles set access_approved = true, membership = 'trainer', display_name = 'Next Coach' where id = '${N}';
update public.profiles set access_approved = true, membership = 'trainer', display_name = 'Admin' where id = '${A}';

insert into public.trainer_clients (trainer_id, client_id) values
  ('${T}', '${F}'),
  ('${T}', '${E}');
insert into public.workout_copies (id, owner_id, trainer_id, source_workout_id, name, items) values
  ('${COPY_F}', '${F}', '${T}', 'wo_free', 'Trainer day', '[]'),
  ('${COPY_E}', '${E}', '${T}', 'wo_fan', 'Fan day', '[]');
insert into public.program_entries (id, owner_id, author_id, local_id, workout_local_id, workout_name, items, day)
values ('${ENTRY}', '${F}', '${T}', 'day-1', 'wo_free', 'Trainer day', '[]', '2026-12-02');
insert into public.invites (trainer_id, code, expires_at, used_at, used_by)
values ('${N}', 'USEDCODE1', now() + interval '1 day', now(), '${F}');
insert into private.hub_events (user_id, kind) values ('${T}', 'post');

do $$
declare
  n int;
  flag boolean;
  grace timestamptz;
  author uuid;
  used uuid;
  tid uuid;
  mine jsonb;
  result jsonb;
  action text;
begin
  if has_column_privilege('authenticated', 'public.profiles', 'trainer_left_grace_until', 'update') then
    raise exception 'authenticated can write trainer_left_grace_until';
  end if;
  if has_column_privilege('authenticated', 'public.profiles', 'email', 'select') is not true then
    raise exception 'a person lost select on their own email column';
  end if;
  if has_function_privilege('authenticated', 'public.prepare_account_deletion(uuid)', 'execute')
     or has_function_privilege('anon', 'public.prepare_account_deletion(uuid)', 'execute') then
    raise exception 'clients can prepare a deletion';
  end if;
  if not has_function_privilege('service_role', 'public.prepare_account_deletion(uuid)', 'execute') then
    raise exception 'service role cannot prepare a deletion';
  end if;
  if not has_function_privilege('authenticated', 'public.settle_trainer_left_grace()', 'execute') then
    raise exception 'a signed-in person cannot settle their own grace window';
  end if;

  select confdeltype into action
  from pg_constraint
  where conname = 'program_entries_author_id_fkey';
  if action is distinct from 'n' then
    raise exception 'author_id delete action is %', action;
  end if;
  select confdeltype into action from pg_constraint where conname = 'invites_used_by_fkey';
  if action is distinct from 'n' then
    raise exception 'used_by delete action is %', action;
  end if;
  select confdeltype into action from pg_constraint where conname = 'workout_copies_trainer_id_fkey';
  if action is distinct from 'n' then
    raise exception 'trainer_id delete action is %', action;
  end if;

  result := public.prepare_account_deletion('${T}');
  if (result ->> 'free_clients')::int is distinct from 1 then
    raise exception 'grace was not opened for the free client: %', result;
  end if;
  select trainer_left_grace_until into grace from public.profiles where id = '${F}';
  if grace is null or grace < now() + interval '6 days' then
    raise exception 'free client grace was %', grace;
  end if;
  select trainer_left_grace_until into grace from public.profiles where id = '${E}';
  if grace is not null then
    raise exception 'enthusiast was given a free-client grace window';
  end if;
  select count(*) into n from public.workout_copies where id = '${COPY_E}';
  if n <> 0 then raise exception 'enthusiast copy stayed after the trainer prepared to leave'; end if;
  select count(*) into n from public.workout_copies where id = '${COPY_F}';
  if n <> 1 then raise exception 'free client copy was removed during grace'; end if;
  select count(*) into n from private.hub_events where user_id = '${T}';
  if n <> 0 then raise exception 'hub events were kept'; end if;

  -- Ending a live link still hides the copy and leaves the row, the same
  -- as invite_end. This trainer is deleted next, so the row must remain
  -- for the grace window instead of cascading away.
  delete from auth.users where id = '${T}';
  select trainer_id into tid from public.workout_copies where id = '${COPY_F}';
  if tid is not null then raise exception 'deleted trainer id was kept on the copy'; end if;
  select author_id into author from public.program_entries where id = '${ENTRY}';
  if author is not null then raise exception 'calendar author was not cleared'; end if;
  select count(*) into n from public.program_entries where id = '${ENTRY}';
  if n <> 1 then raise exception 'the client calendar row was deleted with the trainer'; end if;

  perform set_config('request.jwt.claim.sub', '${F}', true);
  mine := public.workout_mine();
  if mine::text not like '%Trainer day%' then
    raise exception 'grace copy was hidden: %', mine;
  end if;
  if position('@' in mine::text) > 0 then
    raise exception 'workout_mine exposed an email: %', mine;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- A new trainer clears the banner timestamp and the copy stays.
  insert into public.trainer_clients (trainer_id, client_id) values ('${N}', '${F}');
  select trainer_left_grace_until into grace from public.profiles where id = '${F}';
  if grace is not null then raise exception 'a new trainer left the grace window open'; end if;
  select count(*) into n from public.workout_copies where id = '${COPY_F}';
  if n <> 1 then raise exception 'connecting a new trainer removed the saved copy'; end if;
  delete from public.trainer_clients where client_id = '${F}';

  update public.profiles
    set membership = 'free_client',
        trainer_left_grace_until = now() + interval '7 days'
  where id = '${F}';
  update public.profiles set membership = 'enthusiast' where id = '${F}';
  select trainer_left_grace_until into grace from public.profiles where id = '${F}';
  if grace is not null then raise exception 'a paid plan left the grace window open'; end if;
  select count(*) into n from public.workout_copies where id = '${COPY_F}';
  if n <> 1 then raise exception 'upgrading removed the saved copy'; end if;

  update public.profiles
    set membership = 'free_client',
        trainer_left_grace_until = now() - interval '1 hour'
  where id = '${F}';
  perform set_config('request.jwt.claim.sub', '${F}', true);
  result := public.settle_trainer_left_grace();
  if result ->> 'membership' is distinct from 'none' or (result ->> 'expired')::boolean is not true then
    raise exception 'expired grace did not demote the free client: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  select count(*) into n from public.workout_copies where id = '${COPY_F}';
  if n <> 0 then raise exception 'expired grace kept the deleted trainer copy'; end if;
  select membership into action from public.profiles where id = '${F}';
  if action is distinct from 'none' then raise exception 'membership stayed %', action; end if;

  -- The daily job does the same demotion when the person has not opened the app.
  update public.profiles
    set membership = 'free_client',
        trainer_left_grace_until = now() - interval '1 minute'
  where id = '${E}';
  insert into public.workout_copies (id, owner_id, trainer_id, name, items)
  values ('${COPY_E}', '${E}', null, 'Left behind', '[]');
  perform private.expire_trainer_left_grace();
  select membership, trainer_left_grace_until is null into action, flag
  from public.profiles where id = '${E}';
  if action is distinct from 'none' or flag is not true then
    raise exception 'cron left membership % grace-open %', action, flag;
  end if;
  select count(*) into n from public.workout_copies where id = '${COPY_E}';
  if n <> 0 then raise exception 'cron kept the deleted trainer copy'; end if;

  delete from auth.users where id = '${F}';
  select used_by into used from public.invites where code = 'USEDCODE1';
  if used is not null then raise exception 'used_by blocked deleting the client'; end if;
  select count(*) into n from public.invites where code = 'USEDCODE1';
  if n <> 1 then raise exception 'the invite row was deleted with the client'; end if;

  perform set_config('request.jwt.claim.sub', '${A}', true);
  select public.account_is_admin() into flag;
  if flag is not true then raise exception 'admin was not recognized'; end if;
  perform set_config('request.jwt.claim.sub', '${N}', true);
  select public.account_is_admin() into flag;
  if flag then raise exception 'a trainer was treated as admin'; end if;
end
$$;
`);

assert.ok(out.indexOf('ERROR') === -1, out);
assert.ok(migrations.indexOf(migrationName) !== -1);
assert.ok(migrations.indexOf(passwordMigration) !== -1);

const passwordOut = psql(DB, `
insert into auth.users (id, email, encrypted_password) values
  ('66666666-6666-4666-8666-666666666666', 'pass@example.com', extensions.crypt('correct-horse', extensions.gen_salt('bf'))),
  ('77777777-7777-4777-8777-777777777777', 'empty@example.com', ''),
  ('88888888-8888-4888-8888-888888888888', 'nullhash@example.com', null);

do $$
declare
  ok boolean;
  rls boolean;
begin
  if not has_table_privilege('service_role', 'public.admins', 'select') then
    raise exception 'service role cannot read admins';
  end if;
  if has_table_privilege('anon', 'public.admins', 'select')
     or has_table_privilege('authenticated', 'public.admins', 'select') then
    raise exception 'anon or authenticated can read admins';
  end if;
  select c.relrowsecurity into rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'admins';
  if rls is not true then
    raise exception 'admins row level security is off';
  end if;

  if has_function_privilege('authenticated', 'public.verify_user_password(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.verify_user_password(uuid, text)', 'execute') then
    raise exception 'clients can verify a password';
  end if;
  if not has_function_privilege('service_role', 'public.verify_user_password(uuid, text)', 'execute') then
    raise exception 'service role cannot verify a password';
  end if;

  ok := public.verify_user_password('66666666-6666-4666-8666-666666666666', 'correct-horse');
  if ok is not true then raise exception 'the correct password was rejected'; end if;
  ok := public.verify_user_password('66666666-6666-4666-8666-666666666666', 'wrong-horse');
  if ok is not false then raise exception 'a wrong password was accepted'; end if;
  ok := public.verify_user_password(null, 'correct-horse');
  if ok is not false then raise exception 'a null user was accepted'; end if;
  ok := public.verify_user_password('66666666-6666-4666-8666-666666666666', null);
  if ok is not false then raise exception 'a null password was accepted'; end if;
  ok := public.verify_user_password('66666666-6666-4666-8666-666666666666', '');
  if ok is not false then raise exception 'an empty password was accepted'; end if;
  ok := public.verify_user_password('77777777-7777-4777-8777-777777777777', 'correct-horse');
  if ok is not false then raise exception 'an empty hash was accepted'; end if;
  ok := public.verify_user_password('88888888-8888-4888-8888-888888888888', 'correct-horse');
  if ok is not false then raise exception 'a null hash was accepted'; end if;
  ok := public.verify_user_password('99999999-9999-4999-8999-999999999999', 'correct-horse');
  if ok is not false then raise exception 'a missing user was accepted'; end if;
end
$$;

do $$
begin
  set local role anon;
  begin
    perform public.verify_user_password('66666666-6666-4666-8666-666666666666', 'correct-horse');
    raise exception 'anon verified a password';
  exception
    when insufficient_privilege then null;
  end;
  reset role;

  set local role authenticated;
  begin
    perform public.verify_user_password('66666666-6666-4666-8666-666666666666', 'correct-horse');
    raise exception 'authenticated verified a password';
  exception
    when insufficient_privilege then null;
  end;
  reset role;

  set local role service_role;
  if public.verify_user_password('66666666-6666-4666-8666-666666666666', 'correct-horse') is not true then
    raise exception 'service role could not verify the password';
  end if;
  reset role;
end
$$;
`);

assert.ok(passwordOut.indexOf('ERROR') === -1, passwordOut);
console.log('DELETE ACCOUNT SQL OK');

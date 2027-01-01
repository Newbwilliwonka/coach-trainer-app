// Nightly #28: unused approval and Beta objects are dropped, then restored by rollback.
// Local Postgres only. Does not touch the live project.
// node tests/nightly-28-approval-beta-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const forwardName = '20270101162800_nightly_28_drop_unused_approval_beta.sql';
const forward = fs.readFileSync(path.join(root, 'supabase/migrations', forwardName), 'utf8');
const rollback = fs.readFileSync(path.join(root, 'supabase/migrations/rollback', forwardName), 'utf8');
assert.ok(forward.indexOf('drop function if exists public.access_set(uuid, boolean);') !== -1);
assert.ok(forward.indexOf('drop function if exists public.admin_access_accounts();') !== -1);
assert.ok(forward.indexOf('drop function if exists public.set_approval_removed(boolean);') !== -1);
assert.ok(forward.indexOf('drop function if exists public.approval_removed();') !== -1);
assert.ok(forward.indexOf('drop function if exists private.approval_removed();') !== -1);
assert.ok(forward.indexOf('drop function if exists public.mark_beta_paid(uuid);') !== -1);
assert.ok(forward.indexOf('drop view if exists public.trainer_directory;') !== -1);
assert.ok(forward.indexOf('app_settings') === -1, 'the approval_removed column stays');
assert.ok(rollback.indexOf('CREATE OR REPLACE FUNCTION private.approval_removed()') !== -1);
assert.ok(rollback.indexOf('CREATE OR REPLACE FUNCTION public.mark_beta_paid(p_profile uuid)') !== -1);
assert.ok(rollback.indexOf('create or replace view public.trainer_directory') !== -1);

const USER = '11111111-1111-4111-8111-111111111111';
const DB = 'wb_nightly28_approval_beta_test';

function psql(db, sql, filePath, tuplesOnly) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-d', db];
  if (tuplesOnly) args.push('-At');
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
assert.ok(files.indexOf(forwardName) !== -1);
assert.ok(files[files.length - 1] >= forwardName, 'cleanup migration sorts after earlier files');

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
files.forEach(function (name) {
  psql(DB, null, path.join(root, 'supabase/migrations', name));
});

psql(DB, `
insert into auth.users (id, email) values ('${USER}', 'member@example.com');
update public.profiles
  set membership = 'enthusiast', complimentary = true, display_name = 'Member'
  where id = '${USER}';
`);

function goneSql() {
  return `
do $$
begin
  if to_regprocedure('public.access_set(uuid, boolean)') is not null then
    raise exception 'access_set is still present';
  end if;
  if to_regprocedure('public.admin_access_accounts()') is not null then
    raise exception 'admin_access_accounts is still present';
  end if;
  if to_regprocedure('public.set_approval_removed(boolean)') is not null then
    raise exception 'set_approval_removed is still present';
  end if;
  if to_regprocedure('public.approval_removed()') is not null then
    raise exception 'public.approval_removed is still present';
  end if;
  if to_regprocedure('private.approval_removed()') is not null then
    raise exception 'private.approval_removed is still present';
  end if;
  if to_regprocedure('public.mark_beta_paid(uuid)') is not null then
    raise exception 'mark_beta_paid is still present';
  end if;
  if to_regclass('public.trainer_directory') is not null then
    raise exception 'trainer_directory is still present';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'app_settings' and column_name = 'approval_removed'
  ) then
    raise exception 'app_settings.approval_removed was removed';
  end if;
  if to_regprocedure('public.lock_beta_if_room(uuid)') is null then
    raise exception 'lock_beta_if_room is missing';
  end if;
end $$;
`;
}

function presentSql() {
  return `
do $$
begin
  if to_regprocedure('public.access_set(uuid, boolean)') is null then
    raise exception 'rollback did not restore access_set';
  end if;
  if to_regprocedure('public.admin_access_accounts()') is null then
    raise exception 'rollback did not restore admin_access_accounts';
  end if;
  if to_regprocedure('public.set_approval_removed(boolean)') is null then
    raise exception 'rollback did not restore set_approval_removed';
  end if;
  if to_regprocedure('public.approval_removed()') is null then
    raise exception 'rollback did not restore public.approval_removed';
  end if;
  if to_regprocedure('private.approval_removed()') is null then
    raise exception 'rollback did not restore private.approval_removed';
  end if;
  if to_regprocedure('public.mark_beta_paid(uuid)') is null then
    raise exception 'rollback did not restore mark_beta_paid';
  end if;
  if to_regclass('public.trainer_directory') is null then
    raise exception 'rollback did not restore trainer_directory';
  end if;
  if not has_function_privilege('authenticated', 'public.access_set(uuid, boolean)', 'execute')
     or has_function_privilege('anon', 'public.access_set(uuid, boolean)', 'execute') then
    raise exception 'access_set grants were not restored';
  end if;
  if not has_function_privilege('authenticated', 'public.admin_access_accounts()', 'execute')
     or has_function_privilege('anon', 'public.admin_access_accounts()', 'execute') then
    raise exception 'admin_access_accounts grants were not restored';
  end if;
  if not has_function_privilege('authenticated', 'public.set_approval_removed(boolean)', 'execute')
     or has_function_privilege('anon', 'public.set_approval_removed(boolean)', 'execute') then
    raise exception 'set_approval_removed grants were not restored';
  end if;
  if not has_function_privilege('anon', 'public.approval_removed()', 'execute')
     or not has_function_privilege('authenticated', 'public.approval_removed()', 'execute')
     or not has_function_privilege('service_role', 'public.approval_removed()', 'execute') then
    raise exception 'public.approval_removed grants were not restored';
  end if;
  if not has_function_privilege('authenticated', 'private.approval_removed()', 'execute')
     or has_function_privilege('anon', 'private.approval_removed()', 'execute') then
    raise exception 'private.approval_removed grants were not restored';
  end if;
  if not has_function_privilege('service_role', 'public.mark_beta_paid(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.mark_beta_paid(uuid)', 'execute')
     or has_function_privilege('anon', 'public.mark_beta_paid(uuid)', 'execute') then
    raise exception 'mark_beta_paid grants were not restored';
  end if;
  if has_table_privilege('authenticated', 'public.trainer_directory', 'select')
     or has_table_privilege('anon', 'public.trainer_directory', 'select')
     or has_table_privilege('service_role', 'public.trainer_directory', 'select') then
    raise exception 'trainer_directory select grants were not restored';
  end if;
end $$;
`;
}

function accountAccessSql() {
  return `
begin;
select set_config('request.jwt.claim.sub', '${USER}', true);
set local role authenticated;
select public.account_access() ->> 'approval_removed';
commit;
`;
}

psql(DB, goneSql());
const afterDrop = psql(DB, accountAccessSql(), null, true).trim().split('\n').filter(function (line) {
  return line && line !== 'BEGIN' && line !== 'COMMIT' && line !== 'SET';
});
assert.strictEqual(afterDrop[afterDrop.length - 1], 'true', 'account_access still returns approval_removed after drop: ' + afterDrop.join('|'));

psql(DB, null, path.join(root, 'supabase/migrations/rollback', forwardName));
psql(DB, presentSql());
const afterRollback = psql(DB, accountAccessSql(), null, true).trim().split('\n').filter(function (line) {
  return line && line !== 'BEGIN' && line !== 'COMMIT' && line !== 'SET';
});
assert.strictEqual(afterRollback[afterRollback.length - 1], 'true', 'account_access still returns approval_removed after rollback: ' + afterRollback.join('|'));

psql('postgres', 'drop database if exists ' + DB + ';');
console.log('nightly 28 approval beta sql ok');

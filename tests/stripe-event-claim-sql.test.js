// Stripe event claim, finish, and release. Local Postgres only. Does not touch the live project.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migrationName = '20261229010000_stripe_event_claim.sql';
const migration = path.join(root, 'supabase/migrations', migrationName);
const rollback = path.join(root, 'supabase/migrations/rollback', migrationName);
const sqlText = fs.readFileSync(migration, 'utf8');
const rollbackText = fs.readFileSync(rollback, 'utf8');
const beginSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261125200000_stripe_billing.sql'), 'utf8');

[
  'status text not null default \'done\'',
  'claimed_at timestamptz not null default now()',
  'finished_at timestamptz',
  'stripe_events_status_check',
  'status in (\'processing\', \'done\')',
  'public.stripe_event_claim(p_event_id text, p_event_type text)',
  'returns text',
  'public.stripe_event_finish(p_event_id text)',
  'public.stripe_event_release(p_event_id text)',
  'returns void',
  'security definer',
  "set search_path = ''",
  'private.billing_service_only()',
  'on conflict (id) do nothing',
  'interval \'10 minutes\'',
  'revoke all on function public.stripe_event_claim(text, text) from public, anon, authenticated',
  'revoke all on function public.stripe_event_finish(text) from public, anon, authenticated',
  'revoke all on function public.stripe_event_release(text) from public, anon, authenticated',
  'grant execute on function public.stripe_event_claim(text, text) to service_role',
  'grant execute on function public.stripe_event_finish(text) to service_role',
  'grant execute on function public.stripe_event_release(text) to service_role'
].forEach(function (bit) {
  assert.ok(sqlText.indexOf(bit) !== -1, bit);
});
assert.ok(sqlText.indexOf('create or replace function public.stripe_event_begin') === -1);
assert.ok(sqlText.indexOf('interval \'5 minutes\'') === -1);
assert.ok(rollbackText.indexOf('drop function if exists public.stripe_event_claim(text, text)') !== -1);
assert.ok(rollbackText.indexOf('drop function if exists public.stripe_event_finish(text)') !== -1);
assert.ok(rollbackText.indexOf('drop function if exists public.stripe_event_release(text)') !== -1);
assert.ok(rollbackText.indexOf('drop column if exists status') !== -1);
assert.ok(beginSql.indexOf('create or replace function public.stripe_event_begin(p_event_id text, p_event_type text)') !== -1);
assert.ok(!/\b(sk|rk)_(live|test)_/i.test(sqlText));
assert.ok(!/\bwhsec_/i.test(sqlText));
assert.ok(!/\bbegin\s*;/i.test(sqlText));
assert.ok(!/\bcommit\s*;/i.test(sqlText));

const DB = 'wb_stripe_event_claim_test';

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

function psqlAllowFail(db, sql) {
  const res = spawnSync('sudo', ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-d', db, '-f', '-'], {
    encoding: 'utf8',
    input: sql
  });
  return res;
}

const migrations = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .filter(function (name) { return name.endsWith('.sql') && name < migrationName; })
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

psql(DB, `
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);
select public.stripe_event_begin('evt_existing1', 'invoice.paid');
`);

psql(DB, null, migration);

psql(DB, `
do $$
declare
  st text;
  claimed text;
  n int;
  def text;
  args text;
begin
  select status into st from public.stripe_events where id = 'evt_existing1';
  if st is distinct from 'done' then
    raise exception 'existing row status %', st;
  end if;

  select count(*) into n
  from pg_proc p
  join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public'
    and p.proname in ('stripe_event_claim', 'stripe_event_finish', 'stripe_event_release')
    and (
      has_function_privilege('anon', p.oid, 'execute')
      or has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('public', p.oid, 'execute')
      or not has_function_privilege('service_role', p.oid, 'execute')
    );
  if n <> 0 then raise exception 'a claim function is not service-role only'; end if;

  select pg_get_functiondef('public.stripe_event_claim(text, text)'::regprocedure) into def;
  if position('security definer' in lower(def)) = 0 then
    raise exception 'stripe_event_claim is not security definer';
  end if;
  if position('interval ''10 minutes''' in def) = 0 then
    raise exception 'stripe_event_claim does not use a 10 minute timeout';
  end if;
  select coalesce(array_to_string(p.proconfig, ','), '') into args
  from pg_proc p
  join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname = 'stripe_event_claim';
  if args not like '%search_path=%' then
    raise exception 'stripe_event_claim search_path %', args;
  end if;

  select pg_get_functiondef(p.oid) into def
  from pg_proc p
  join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname = 'stripe_event_begin';
  if position('status' in lower(def)) <> 0 then
    raise exception 'stripe_event_begin was changed';
  end if;
end $$;
`);

psql(DB, `
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);
do $$
declare
  claimed text;
begin
  claimed := public.stripe_event_claim('evt_claim001', 'invoice.paid');
  if claimed is distinct from 'claimed' then
    raise exception 'first claim was %', claimed;
  end if;

  claimed := public.stripe_event_claim('evt_claim001', 'invoice.paid');
  if claimed is distinct from 'busy' then
    raise exception 'fresh processing claim was %', claimed;
  end if;
end $$;
`);

psql(DB, `
do $$
declare st text;
begin
  select status into st from public.stripe_events where id = 'evt_claim001';
  if st is distinct from 'processing' then
    raise exception 'fresh claim status %', st;
  end if;
end $$;
`);

psql(DB, `
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);
do $$
declare
  claimed text;
begin
  perform public.stripe_event_finish('evt_claim001');
  claimed := public.stripe_event_claim('evt_claim001', 'invoice.paid');
  if claimed is distinct from 'done' then
    raise exception 'done claim was %', claimed;
  end if;

  claimed := public.stripe_event_claim('evt_stale001', 'invoice.paid');
  if claimed is distinct from 'claimed' then
    raise exception 'stale setup claim was %', claimed;
  end if;
end $$;
`);

psql(DB, `
do $$
declare st text;
begin
  select status into st from public.stripe_events where id = 'evt_claim001';
  if st is distinct from 'done' then
    raise exception 'finish left status %', st;
  end if;
end $$;
update public.stripe_events
  set claimed_at = now() - interval '11 minutes'
  where id = 'evt_stale001';
`);

psql(DB, `
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);
do $$
declare
  claimed text;
begin
  claimed := public.stripe_event_claim('evt_stale001', 'customer.subscription.updated');
  if claimed is distinct from 'claimed' then
    raise exception 'stale processing claim was %', claimed;
  end if;

  claimed := public.stripe_event_claim('evt_stale001', 'customer.subscription.updated');
  if claimed is distinct from 'busy' then
    raise exception 'taken over claim was immediately %', claimed;
  end if;

  claimed := public.stripe_event_claim('evt_release001', 'invoice.paid');
  if claimed is distinct from 'claimed' then
    raise exception 'release setup claim was %', claimed;
  end if;
  perform public.stripe_event_release('evt_release001');

  claimed := public.stripe_event_claim('evt_keepdone1', 'invoice.paid');
  perform public.stripe_event_finish('evt_keepdone1');
  perform public.stripe_event_release('evt_keepdone1');

  if public.stripe_event_begin('evt_begin001', 'invoice.paid') is not true then
    raise exception 'stripe_event_begin no longer inserts';
  end if;
  claimed := public.stripe_event_claim('evt_begin001', 'invoice.paid');
  if claimed is distinct from 'done' then
    raise exception 'begin row claim was %', claimed;
  end if;
end $$;
`);

psql(DB, `
do $$
declare
  st text;
  n int;
begin
  select status into st from public.stripe_events where id = 'evt_stale001';
  if st is distinct from 'processing' then
    raise exception 'taken over status %', st;
  end if;
  select count(*) into n from public.stripe_events where id = 'evt_release001';
  if n <> 0 then raise exception 'release left a processing row'; end if;
  select count(*) into n from public.stripe_events where id = 'evt_keepdone1' and status = 'done';
  if n <> 1 then raise exception 'release deleted a done row'; end if;
  select status into st from public.stripe_events where id = 'evt_begin001';
  if st is distinct from 'done' then
    raise exception 'stripe_event_begin row status %', st;
  end if;
end $$;
`);

function assertDenied(role, sql, label) {
  const res = psqlAllowFail(DB, 'set role ' + role + ';\n' + sql);
  if (res.status === 0) {
    console.error(label + ' succeeded');
    console.error(res.stdout);
    process.exit(1);
  }
}

assertDenied('anon', "select public.stripe_event_claim('evt_anon0001', 'invoice.paid');", 'anon claim');
assertDenied('anon', "select public.stripe_event_finish('evt_anon0001');", 'anon finish');
assertDenied('anon', "select public.stripe_event_release('evt_anon0001');", 'anon release');
assertDenied('authenticated', "select public.stripe_event_claim('evt_auth0001', 'invoice.paid');", 'authenticated claim');
assertDenied('authenticated', "select public.stripe_event_finish('evt_auth0001');", 'authenticated finish');
assertDenied('authenticated', "select public.stripe_event_release('evt_auth0001');", 'authenticated release');

console.log('stripe event claim sql ok');

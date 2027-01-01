// Stripe billing schema. Local Postgres only. Does not touch the live project.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migrationName = '20261125200000_stripe_billing.sql';
const dropName = '20270101180000_drop_beta_reservations.sql';
const migration = path.join(root, 'supabase/migrations', migrationName);
const dropMigration = path.join(root, 'supabase/migrations', dropName);
const rollbackMigration = path.join(root, 'supabase/migrations/rollback', dropName);
const sqlText = fs.readFileSync(migration, 'utf8');
const dropText = fs.readFileSync(dropMigration, 'utf8');
const rollbackText = fs.readFileSync(rollbackMigration, 'utf8');

[
  'stripe_customer_id',
  'stripe_subscription_id',
  'billing_status',
  'current_period_end',
  'beta_locked',
  'complimentary',
  'public.stripe_events',
  'public.beta_cohort_state',
  'public.beta_reservations',
  'apply_stripe_membership',
  'beta_reservation_hold',
  'beta_reservation_confirm',
  'beta_reservation_release',
  'stripe_event_begin',
  'security definer',
  "set search_path = ''",
  'for update',
  'revoke all on function public.apply_stripe_membership',
  'from public, anon, authenticated',
  'to service_role',
  'using (false)',
  'Billing changes require payment.',
  'Checkout opens after an admin approves the account.',
  'interval \'30 minutes\'',
  'cohort_limit = 100',
  'free_client',
  '$9.99',
  '$19.99',
  '$29.99'
].forEach(function (bit) {
  assert.ok(sqlText.indexOf(bit) !== -1, bit);
});
assert.ok(!/\b(sk|rk)_(live|test)_/i.test(sqlText));
assert.ok(!/\bwhsec_/i.test(sqlText));
assert.ok(!/\bpk_(live|test)_/i.test(sqlText));
assert.ok(!/\bbegin\s*;/i.test(sqlText));
assert.ok(!/\bcommit\s*;/i.test(sqlText));

[
  'p_checkout_session_id text DEFAULT NULL::text',
  'p_trial_ends_at timestamp with time zone DEFAULT NULL::timestamp with time zone',
  'drop function if exists public.beta_reservation_confirm(uuid, text);',
  'drop function if exists public.beta_reservation_hold(uuid, text);',
  'drop function if exists public.beta_reservation_attach(uuid, text);',
  'drop function if exists public.beta_reservation_release(uuid, text, uuid);',
  'drop function if exists public.beta_reservation_release_expired();',
  'drop table if exists public.beta_reservations;',
  'drop table if exists public.beta_cohort_state;'
].forEach(function (bit) {
  assert.ok(dropText.indexOf(bit) !== -1, bit);
});
assert.ok(dropText.indexOf('v_confirm') === -1);
assert.ok(dropText.indexOf('beta_confirm') === -1);
assert.ok(dropText.indexOf('drop function if exists public.mark_beta_paid') === -1);
assert.ok(dropText.indexOf('create or replace function public.billing_write') === -1);
assert.ok(dropText.indexOf('create or replace function public.lock_beta_if_room') === -1);
assert.ok(!/\b(sk|rk)_(live|test)_/i.test(dropText + rollbackText));
assert.ok(rollbackText.indexOf('create table if not exists public.beta_reservations') !== -1);
assert.ok(rollbackText.indexOf('create table if not exists public.beta_cohort_state') !== -1);
assert.ok(rollbackText.indexOf('CREATE OR REPLACE FUNCTION public.beta_reservation_hold') !== -1);
assert.ok(rollbackText.indexOf('v_confirm jsonb;') !== -1);
assert.ok(rollbackText.indexOf('delete from public.beta_reservations where profile_id = p_profile;') !== -1);

const EARLY = '11111111-1111-4111-8111-111111111111';
const FAN = '22222222-2222-4222-8222-222222222222';
const FREE = '33333333-3333-4333-8333-333333333333';
const PAYER = '44444444-4444-4444-8444-444444444444';
const WAIT = '55555555-5555-4555-8555-555555555555';
const LINKED = '66666666-6666-4666-8666-666666666666';
const OTHER = '77777777-7777-4777-8777-777777777777';
const LATE = '88888888-8888-4888-8888-888888888888';
const TRIAL = '99999999-9999-4999-8999-999999999999';
const GRACE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REFUND = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PURGE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DB = 'wb_stripe_billing_test';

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
  .filter(function (name) { return name.endsWith('.sql') && name < migrationName; })
  .sort();
const later = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .filter(function (name) { return name.endsWith('.sql') && name > migrationName; })
  .sort();
assert.ok(later.indexOf(dropName) !== -1, 'drop migration is present');
assert.ok(later[later.length - 1] >= dropName, 'drop migration sorts after earlier files');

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
insert into auth.users (id, email) values
  ('${EARLY}', 'early@example.com'),
  ('${FAN}', 'fan@example.com'),
  ('${FREE}', 'free@example.com'),
  ('${PAYER}', 'payer@example.com'),
  ('${WAIT}', 'wait@example.com'),
  ('${LINKED}', 'linked@example.com'),
  ('${OTHER}', 'other@example.com'),
  ('${TRIAL}', 'trial@example.com'),
  ('${GRACE}', 'grace@example.com'),
  ('${REFUND}', 'refund@example.com'),
  ('${PURGE}', 'purge@example.com');
update public.profiles set access_approved = true, membership = 'trainer', display_name = 'Early Coach' where id = '${EARLY}';
update public.profiles set access_approved = true, membership = 'enthusiast', display_name = 'Early Fan' where id = '${FAN}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Free Client' where id = '${FREE}';
update public.profiles set access_approved = true, membership = 'none', display_name = 'Payer' where id = '${PAYER}';
update public.profiles set access_approved = false, membership = 'none', display_name = 'Waiting' where id = '${WAIT}';
update public.profiles set access_approved = true, membership = 'none', display_name = 'Linked' where id = '${LINKED}';
update public.profiles set access_approved = true, membership = 'none', display_name = 'Other' where id = '${OTHER}';
update public.profiles set access_approved = true, membership = 'none', display_name = 'Trial' where id = '${TRIAL}';
update public.profiles set access_approved = true, membership = 'none', display_name = 'Grace' where id = '${GRACE}';
update public.profiles set access_approved = true, membership = 'none', display_name = 'Refund' where id = '${REFUND}';
update public.profiles set access_approved = true, membership = 'none', display_name = 'Purge' where id = '${PURGE}';
`);
psql(DB, null, migration);

psql(DB, `
do $$
declare
  flag boolean;
begin
  select complimentary into flag from public.profiles where id = '${EARLY}';
  if flag is not true then raise exception 'early trainer was not marked complimentary'; end if;
  select complimentary into flag from public.profiles where id = '${FAN}';
  if flag is not true then raise exception 'early enthusiast was not marked complimentary'; end if;
  select complimentary into flag from public.profiles where id = '${FREE}';
  if flag then raise exception 'free client was marked complimentary'; end if;
  select complimentary into flag from public.profiles where id = '${PAYER}';
  if flag then raise exception 'new account was marked complimentary'; end if;
  select beta_locked into flag from public.profiles where id = '${EARLY}';
  if flag then raise exception 'early tester was counted as Beta'; end if;
end $$;
`);

later.forEach(function (name) {
  psql(DB, null, path.join(root, 'supabase/migrations', name));
});

psql(DB, `
do $$
declare
  n int;
  flag boolean;
  def text;
  args text;
  ident text;
begin
  if to_regclass('public.beta_reservations') is not null then
    raise exception 'beta_reservations is still present';
  end if;
  if to_regclass('public.beta_cohort_state') is not null then
    raise exception 'beta_cohort_state is still present';
  end if;
  if to_regprocedure('public.beta_reservation_hold(uuid, text)') is not null
     or to_regprocedure('public.beta_reservation_attach(uuid, text)') is not null
     or to_regprocedure('public.beta_reservation_confirm(uuid, text)') is not null
     or to_regprocedure('public.beta_reservation_release(uuid, text, uuid)') is not null
     or to_regprocedure('public.beta_reservation_release_expired()') is not null then
    raise exception 'a reservation function is still present';
  end if;
  if to_regprocedure('public.mark_beta_paid(uuid)') is null then
    raise exception 'mark_beta_paid was dropped';
  end if;
  if to_regprocedure('public.billing_write(uuid, text, text, text, text, text, timestamp with time zone, boolean, timestamp with time zone)') is null then
    raise exception 'billing_write is missing';
  end if;
  if to_regprocedure('public.lock_beta_if_room(uuid)') is null then
    raise exception 'lock_beta_if_room is missing';
  end if;

  ident := pg_get_function_identity_arguments('public.apply_stripe_membership(uuid, text, text, text, text, text, timestamp with time zone, text, timestamp with time zone)'::regprocedure);
  if ident is distinct from 'p_profile uuid, p_action text, p_plan text, p_billing_status text, p_customer_id text, p_subscription_id text, p_period_end timestamp with time zone, p_checkout_session_id text, p_trial_ends_at timestamp with time zone' then
    raise exception 'apply_stripe_membership signature changed: %', ident;
  end if;
  select pg_get_functiondef('public.apply_stripe_membership(uuid, text, text, text, text, text, timestamp with time zone, text, timestamp with time zone)'::regprocedure) into def;
  if position('p_checkout_session_id' in def) = 0 then
    raise exception 'apply_stripe_membership lost p_checkout_session_id';
  end if;
  if position('beta_reservation_confirm' in def) <> 0 or position('beta_confirm' in def) <> 0 then
    raise exception 'apply_stripe_membership still confirms a reservation';
  end if;
  select pg_get_functiondef('private.purge_ended_account(uuid)'::regprocedure) into def;
  if position('beta_reservations' in def) <> 0 then
    raise exception 'purge still deletes beta reservations';
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'display_name', 'update') then
    raise exception 'profile save lost display_name';
  end if;
  if not has_column_privilege('authenticated', 'public.profiles', 'intended_plan', 'update') then
    raise exception 'profile save lost intended_plan';
  end if;
  if has_column_privilege('authenticated', 'public.profiles', 'stripe_customer_id', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'stripe_subscription_id', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'billing_status', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'current_period_end', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'beta_locked', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'complimentary', 'update') then
    raise exception 'authenticated can update a billing column';
  end if;
  if has_column_privilege('anon', 'public.profiles', 'stripe_customer_id', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'stripe_customer_id', 'insert') then
    raise exception 'a client can insert a stripe customer id';
  end if;

  if has_table_privilege('anon', 'public.stripe_events', 'select')
     or has_table_privilege('authenticated', 'public.stripe_events', 'select')
     or has_table_privilege('anon', 'public.stripe_events', 'insert')
     or has_table_privilege('authenticated', 'private.billing_grandfather', 'select') then
    raise exception 'a client can read billing tables';
  end if;

  select c.relrowsecurity into flag
  from pg_class c
  join pg_namespace ns on ns.oid = c.relnamespace
  where ns.nspname = 'public' and c.relname = 'stripe_events';
  if flag is not true then raise exception 'stripe_events has no row security'; end if;
  select count(*) into n
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  where c.relname = 'stripe_events'
    and (
      coalesce(pg_get_expr(p.polqual, p.polrelid), '') is distinct from 'false'
      or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') is distinct from 'false'
    );
  if n <> 0 then raise exception 'a billing policy allows a client'; end if;

  select count(*) into n
  from pg_proc p
  join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public'
    and p.proname in (
      'apply_stripe_membership',
      'billing_write',
      'lock_beta_if_room',
      'stripe_event_begin'
    )
    and (
      has_function_privilege('anon', p.oid, 'execute')
      or has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('public', p.oid, 'execute')
      or not has_function_privilege('service_role', p.oid, 'execute')
    );
  if n <> 0 then raise exception 'a billing function is not service-role only'; end if;

  select pg_get_functiondef(p.oid), coalesce(array_to_string(p.proconfig, ','), '')
    into def, args
  from pg_proc p
  join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname = 'apply_stripe_membership';
  if position('security definer' in lower(def)) = 0 then
    raise exception 'apply_stripe_membership is not security definer';
  end if;
  if args not like '%search_path=%' then
    raise exception 'apply_stripe_membership search_path %', args;
  end if;
  select pg_get_functiondef('public.lock_beta_if_room(uuid)'::regprocedure) into def;
  if position('for update' in lower(def)) = 0 then
    raise exception 'lock_beta_if_room does not lock the profile';
  end if;
  select pg_get_functiondef('public.billing_write(uuid, text, text, text, text, text, timestamp with time zone, boolean, timestamp with time zone)'::regprocedure) into def;
  if position('lock_beta_if_room' in def) = 0 then
    raise exception 'billing_write does not claim a lifetime lock';
  end if;
end $$;
`);

psql(DB, `
set role authenticated;
select set_config('request.jwt.claim.sub', '${PAYER}', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
do $$
declare
  name text;
  stamp timestamptz;
  seen timestamptz;
begin
  select updated_at into stamp from public.profiles where id = '${PAYER}';
  update public.profiles
    set display_name = 'Payer Saved', intended_plan = 'enthusiast'
    where id = '${PAYER}';
  select display_name, updated_at into name, seen from public.profiles where id = '${PAYER}';
  if name is distinct from 'Payer Saved' then raise exception 'name was not saved'; end if;
  if seen <= stamp then raise exception 'profile save did not stamp updated_at'; end if;
  begin
    update public.profiles set stripe_customer_id = 'cus_hacked' where id = '${PAYER}';
    raise exception 'payer wrote a stripe customer id';
  exception when insufficient_privilege then
    null;
  end;
  begin
    update public.profiles
      set display_name = 'Still Payer', billing_status = 'active'
      where id = '${PAYER}';
    raise exception 'payer wrote billing status beside a name';
  exception when insufficient_privilege then
    null;
  end;
  select display_name into name from public.profiles where id = '${PAYER}';
  if name is distinct from 'Payer Saved' then raise exception 'failed billing write changed the name to %', name; end if;
  begin
    perform public.billing_write('${PAYER}'::uuid, 'grant', 'enthusiast', null, 'cus_hacked01', 'sub_hacked01', now() + interval '30 days', true);
    raise exception 'signed-in person wrote billing';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.lock_beta_if_room('${PAYER}'::uuid);
    raise exception 'signed-in person claimed a Beta lock';
  exception when insufficient_privilege then
    null;
  end;
end $$;
`);

psql(DB, `
grant update (stripe_customer_id) on public.profiles to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', '${PAYER}', false);
do $$
declare kept text;
begin
  begin
    update public.profiles set stripe_customer_id = 'cus_hacked' where id = '${PAYER}';
    raise exception 'trigger allowed a billing write';
  exception when others then
    if sqlerrm not like '%Billing changes require payment%' then
      raise exception 'billing trigger said %', sqlerrm;
    end if;
  end;
  select stripe_customer_id into kept from public.profiles where id = '${PAYER}';
  if kept is not null then raise exception 'stripe customer id was stored'; end if;
end $$;
`);
psql(DB, `revoke update (stripe_customer_id) on public.profiles from authenticated;`);
psql(DB, `
grant execute on function public.billing_write(uuid, text, text, text, text, text, timestamp with time zone, boolean, timestamp with time zone) to authenticated;
grant execute on function public.lock_beta_if_room(uuid) to authenticated;
set role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claim.sub', '${PAYER}', false);
do $$
begin
  begin
    perform public.billing_write('${PAYER}'::uuid, 'grant', 'trainer', null, 'cus_hacked01', 'sub_hacked01', now() + interval '30 days', true);
    raise exception 'signed-in JWT ran billing_write';
  exception when others then
    if sqlerrm not like '%Billing changes are not available here%' then
      raise exception 'service check said %', sqlerrm;
    end if;
  end;
  begin
    perform public.lock_beta_if_room('${PAYER}'::uuid);
    raise exception 'signed-in JWT claimed a Beta lock';
  exception when others then
    if sqlerrm not like '%Billing changes are not available here%' then
      raise exception 'lock service check said %', sqlerrm;
    end if;
  end;
end $$;
`);
psql(DB, `
revoke execute on function public.billing_write(uuid, text, text, text, text, text, timestamp with time zone, boolean, timestamp with time zone) from authenticated;
revoke execute on function public.lock_beta_if_room(uuid) from authenticated;
`);

psql(DB, `
grant select on public.stripe_events to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', '${PAYER}', false);
do $$
declare n int;
begin
  select count(*) into n from public.stripe_events;
  if n <> 0 then raise exception 'client read stripe events %', n; end if;
end $$;
`);
psql(DB, `revoke select on public.stripe_events from authenticated;`);

psql(DB, `
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);
select public.stripe_event_begin('evt_rolecheck', 'customer.subscription.updated');
`);
psql(DB, `
do $$
declare
  result jsonb;
  n int;
  flag boolean;
  claimed boolean;
begin
  result := public.billing_write(
    '${PAYER}'::uuid,
    'grant',
    'enthusiast',
    null,
    'cus_payer001',
    'sub_payer001',
    timestamptz '2026-12-25 00:00:00+00',
    true
  );
  if result ->> 'membership' is distinct from 'enthusiast'
     or result ->> 'billing_status' is distinct from 'active' then
    raise exception 'paid grant did not apply: %', result;
  end if;
  select beta_locked into flag from public.profiles where id = '${PAYER}';
  if flag is not true then raise exception 'paid grant did not lock Beta'; end if;
  select exists (
    select 1 from private.beta_lock_claims where profile_id = '${PAYER}'
  ) into claimed;
  if claimed is not true then raise exception 'paid grant did not claim a lifetime lock'; end if;
  n := public.beta_paid_count();
  if n < 1 then raise exception 'paid grant counted %', n; end if;

  result := public.billing_write(
    '${PAYER}'::uuid,
    'grant',
    'trainer',
    null,
    'cus_payer001',
    'sub_payer001',
    timestamptz '2026-12-25 00:00:00+00',
    true
  );
  if result ->> 'membership' is distinct from 'trainer' then
    raise exception 'plan switch failed: %', result;
  end if;
  select beta_locked into flag from public.profiles where id = '${PAYER}';
  if flag is not true then raise exception 'plan switch left Beta'; end if;

  result := public.apply_stripe_membership(
    '${PAYER}'::uuid,
    'past_due',
    'enthusiast',
    null,
    null,
    'sub_payer001',
    null,
    'cs_test_payer1'
  );
  if result ->> 'membership' is distinct from 'none'
     or result ->> 'billing_status' is distinct from 'canceled'
     or (result ->> 'beta_locked')::boolean is not true then
    raise exception 'past_due did not end the plan and keep the lock: %', result;
  end if;

  result := public.billing_write(
    '${PAYER}'::uuid,
    'grant',
    'trainer',
    null,
    'cus_payer001',
    'sub_payer002',
    timestamptz '2026-12-25 00:00:00+00',
    true
  );
  if result ->> 'membership' is distinct from 'trainer' then
    raise exception 'rejoin after past_due failed: %', result;
  end if;
  select beta_locked into flag from public.profiles where id = '${PAYER}';
  if flag is not true then raise exception 'rejoin after past_due lost Beta'; end if;

  result := public.apply_stripe_membership(
    '${PAYER}'::uuid,
    'sync',
    null,
    'canceled',
    null,
    'sub_payer002',
    timestamptz '2099-01-01 00:00:00+00',
    null
  );
  if result ->> 'membership' is distinct from 'trainer'
     or result ->> 'billing_status' is distinct from 'canceled' then
    raise exception 'cancel before period end removed access: %', result;
  end if;

  result := public.apply_stripe_membership(
    '${PAYER}'::uuid,
    'end',
    null,
    null,
    null,
    'sub_payer002',
    timestamptz '2020-01-01 00:00:00+00',
    null
  );
  if result ->> 'membership' is distinct from 'none'
     or result ->> 'billing_status' is distinct from 'canceled'
     or (result ->> 'beta_locked')::boolean is not true then
    raise exception 'ended payer should have no plan and keep the lock: %', result;
  end if;

  select beta_locked into flag from public.profiles where id = '${EARLY}';
  if flag then raise exception 'coach was beta locked'; end if;
  result := public.apply_stripe_membership(
    '${EARLY}'::uuid,
    'end',
    null,
    null,
    null,
    null,
    timestamptz '2020-01-01 00:00:00+00',
    null
  );
  if result ->> 'membership' is distinct from 'trainer'
     or (result ->> 'complimentary')::boolean is not true then
    raise exception 'complimentary coach was downgraded: %', result;
  end if;

  insert into public.trainer_clients (trainer_id, client_id)
  values ('${EARLY}', '${LINKED}');
  result := public.billing_write(
    '${LINKED}'::uuid,
    'grant',
    'enthusiast',
    null,
    'cus_linked001',
    'sub_linked001',
    timestamptz '2026-12-01 00:00:00+00',
    false
  );
  if result ->> 'membership' is distinct from 'enthusiast' then
    raise exception 'linked grant failed: %', result;
  end if;
  select beta_locked into flag from public.profiles where id = '${LINKED}';
  if flag then raise exception 'grant without Beta locked the account'; end if;
  result := public.apply_stripe_membership(
    '${LINKED}'::uuid,
    'end',
    null,
    null,
    null,
    'sub_linked001',
    timestamptz '2020-01-01 00:00:00+00',
    null
  );
  if result ->> 'membership' is distinct from 'none' then
    raise exception 'linked cancel should end the paid plan: %', result;
  end if;

  result := public.apply_stripe_membership(
    '${LINKED}'::uuid,
    'end',
    null,
    null,
    null,
    'sub_other',
    timestamptz '2020-01-01 00:00:00+00',
    null
  );
  if (result ->> 'applied')::boolean is not false
     or result ->> 'membership' is distinct from 'none' then
    raise exception 'stale subscription changed the row: %', result;
  end if;

  if public.stripe_event_begin('evt_paid001', 'invoice.paid') is not true then
    raise exception 'first event was not new';
  end if;
  if public.stripe_event_begin('evt_paid001', 'invoice.paid') is not false then
    raise exception 'duplicate event was processed';
  end if;
  select count(*) into n from public.stripe_events where id = 'evt_paid001';
  if n <> 1 then raise exception 'event row count %', n; end if;

  begin
    perform public.apply_stripe_membership(
      '${OTHER}'::uuid,
      'attach',
      null,
      'incomplete',
      'cus_payer001',
      'sub_other001',
      null,
      null
    );
    raise exception 'customer id was reused';
  exception when others then
    if sqlerrm not like '%already linked to another account%' then
      raise exception 'duplicate customer said %', sqlerrm;
    end if;
  end;

  result := public.billing_write(
    '${TRIAL}'::uuid,
    'grant',
    'trainer',
    'trialing',
    'cus_trial0001',
    'sub_trial0001',
    now() + interval '14 days',
    true,
    now() + interval '14 days'
  );
  if result ->> 'membership' is distinct from 'trainer'
     or result ->> 'billing_status' is distinct from 'trialing' then
    raise exception 'trial start failed: %', result;
  end if;
  select beta_locked into flag from public.profiles where id = '${TRIAL}';
  if flag then raise exception 'trial start claimed a lifetime lock'; end if;
  select exists (
    select 1 from private.beta_lock_claims where profile_id = '${TRIAL}'
  ) into claimed;
  if claimed then raise exception 'trial start wrote a lock claim'; end if;

  result := public.billing_write(
    '${GRACE}'::uuid,
    'grant',
    'enthusiast',
    null,
    'cus_grace0001',
    'sub_grace0001',
    now() + interval '30 days',
    true
  );
  select beta_locked into flag from public.profiles where id = '${GRACE}';
  if flag is not true then raise exception 'grace setup did not lock: %', result; end if;
  update public.profiles
    set membership = 'none',
        billing_status = 'canceled',
        plan_ended_at = now() - interval '10 days',
        stripe_subscription_id = null
  where id = '${GRACE}';
  result := public.billing_write(
    '${GRACE}'::uuid,
    'grant',
    'enthusiast',
    null,
    'cus_grace0001',
    'sub_grace0002',
    now() + interval '30 days',
    true
  );
  select beta_locked into flag from public.profiles where id = '${GRACE}';
  if flag is not true then raise exception 'grace rejoin lost the personal lock'; end if;

  result := public.billing_write(
    '${REFUND}'::uuid,
    'grant',
    'trainer',
    null,
    'cus_refund001',
    'sub_refund001',
    now() + interval '30 days',
    true
  );
  select beta_locked into flag from public.profiles where id = '${REFUND}';
  if flag is not true then raise exception 'refund setup did not lock: %', result; end if;
  perform public.apply_stripe_membership(
    '${REFUND}'::uuid, 'end', null, 'canceled',
    'cus_refund001', 'sub_refund001', null, null
  );
  if public.clear_personal_beta_lock('${REFUND}'::uuid) is not true then
    raise exception 'refund did not clear the personal lock';
  end if;
  select beta_locked into flag from public.profiles where id = '${REFUND}';
  if flag then raise exception 'refund left beta_locked on'; end if;
  select exists (
    select 1 from private.beta_lock_claims where profile_id = '${REFUND}'
  ) into claimed;
  if claimed is not true then raise exception 'refund removed the lifetime claim'; end if;

  result := public.billing_write(
    '${PURGE}'::uuid,
    'grant',
    'trainer',
    null,
    'cus_purge0001',
    'sub_purge0001',
    now() + interval '30 days',
    true
  );
  update public.profiles
    set membership = 'none',
        billing_status = 'canceled',
        plan_ended_at = now() - interval '15 days'
  where id = '${PURGE}';
  perform private.purge_ended_account('${PURGE}'::uuid);
  select beta_locked into flag from public.profiles where id = '${PURGE}';
  if flag then raise exception 'purge kept the personal lock'; end if;
  if (select plan_ended_at from public.profiles where id = '${PURGE}') is not null then
    raise exception 'purge kept plan_ended_at';
  end if;
  if private.purge_ended_plan_data() < 0 then
    raise exception 'nightly purge failed after the drop';
  end if;
end $$;
`);

psql(DB, `
reset role;
select set_config('request.jwt.claim.role', '', false);
select set_config('request.jwt.claim.sub', '', false);
`);
psql(DB, `
insert into auth.users (id, email) values ('${LATE}', 'late@example.com');
update public.profiles
  set access_approved = true, membership = 'trainer', display_name = 'Late Coach'
  where id = '${LATE}';
`);
psql(DB, null, dropMigration);
psql(DB, `
do $$
declare n int; flag boolean;
begin
  if to_regclass('public.beta_reservations') is not null
     or to_regclass('public.beta_cohort_state') is not null then
    raise exception 'second drop run restored a reservation table';
  end if;
  select complimentary into flag from public.profiles where id = '${LATE}';
  if flag then raise exception 'later trainer was marked complimentary'; end if;
  select complimentary into flag from public.profiles where id = '${EARLY}';
  if flag is not true then raise exception 'complimentary flag was cleared'; end if;
  select count(*) into n from public.stripe_events where id = 'evt_paid001';
  if n <> 1 then raise exception 'event row was duplicated'; end if;
end $$;
`);

psql(DB, null, rollbackMigration);
psql(DB, `
do $$
declare def text;
begin
  if to_regclass('public.beta_reservations') is null
     or to_regclass('public.beta_cohort_state') is null then
    raise exception 'rollback did not restore reservation tables';
  end if;
  if to_regprocedure('public.beta_reservation_hold(uuid, text)') is null
     or to_regprocedure('public.beta_reservation_confirm(uuid, text)') is null then
    raise exception 'rollback did not restore reservation functions';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.beta_reservations'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.beta_cohort_state'::regclass) then
    raise exception 'rollback lost reservation row security';
  end if;
  if has_table_privilege('authenticated', 'public.beta_reservations', 'select')
     or has_table_privilege('anon', 'public.beta_cohort_state', 'select') then
    raise exception 'rollback let a client read reservation tables';
  end if;
  select pg_get_functiondef('public.apply_stripe_membership(uuid, text, text, text, text, text, timestamp with time zone, text, timestamp with time zone)'::regprocedure) into def;
  if position('beta_reservation_confirm' in def) = 0 then
    raise exception 'rollback did not restore reservation confirm';
  end if;
  select pg_get_functiondef('private.purge_ended_account(uuid)'::regprocedure) into def;
  if position('beta_reservations' in def) = 0 then
    raise exception 'rollback did not restore the reservation purge delete';
  end if;
end $$;
`);
psql(DB, null, dropMigration);
psql(DB, `
do $$
begin
  if to_regclass('public.beta_reservations') is not null
     or to_regprocedure('public.beta_reservation_hold(uuid, text)') is not null then
    raise exception 'drop after rollback left reservation objects';
  end if;
  perform private.purge_ended_plan_data();
end $$;
`);

console.log('stripe billing sql ok');

// Permanent first-100 lifetime lock-in pool. Local Postgres only.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migrationName = '20261220140000_beta_lock_pool_refunds.sql';
const migration = fs.readFileSync(path.join(root, 'supabase/migrations', migrationName), 'utf8');

[
  'private.beta_lock_claims',
  'enable row level security',
  "set search_path = ''",
  'security definer',
  'public.clear_personal_beta_lock',
  'private.refunded_subscriptions',
  'public.record_refunded_subscription',
  'public.subscription_is_refunded',
  'on conflict (profile_id) do nothing',
  'grant execute on function public.clear_personal_beta_lock(uuid) to service_role',
  'grant execute on function public.record_refunded_subscription(uuid, text, boolean, boolean) to service_role',
  'public.subscription_is_duplicate_cleanup',
  'public.subscription_refund_state',
  'duplicate_cleanup boolean not null default false',
  'refund_completed boolean not null default true',
  "notify pgrst, 'reload schema'"
].forEach(function (bit) {
  assert.ok(migration.indexOf(bit) !== -1, bit);
});
assert.ok(migration.indexOf('confirmed_count = confirmed_count -') === -1);
assert.ok(!/\b(sk|rk)_(live|test)_/i.test(migration));

const CLAIM = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11';
const KEEP = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11';
const PURGE = 'cccccccc-cccc-4ccc-8ccc-cccccccccc11';
const GONE = 'dddddddd-dddd-4ddd-8ddd-dddddddddd11';
const REFUND = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee11';
const GRACE = 'ffffffff-ffff-4fff-8fff-ffffffffff11';
const LATE = '11111111-1111-4111-8111-111111111211';
const ZERO = '12121212-1212-4121-8121-121212121311';
const BURST = '13131313-1313-4131-8131-131313131411';
const OFFER = '14141414-1414-4141-8141-141414141511';
const COMP = '15151515-1515-4151-8151-151515151611';
const DB = 'wb_beta_lock_pool_test';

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

psql('postgres', 'drop database if exists ' + DB + ';\ncreate database ' + DB + ';\n');
psql(DB, `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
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
insert into auth.users (id, email) values
  ('${CLAIM}', 'claim@example.com'),
  ('${KEEP}', 'keep@example.com'),
  ('${PURGE}', 'purge@example.com'),
  ('${GONE}', 'gone@example.com'),
  ('${REFUND}', 'refund@example.com'),
  ('${GRACE}', 'grace-pool@example.com'),
  ('${LATE}', 'late-pool@example.com'),
  ('${ZERO}', 'zero@example.com'),
  ('${BURST}', 'burst@example.com'),
  ('${OFFER}', 'offer@example.com'),
  ('${COMP}', 'comp-pool@example.com');
`);

psql(DB, `
do $$
declare
  n integer;
  flag boolean;
  claimed boolean;
begin
  if has_function_privilege('authenticated', 'public.clear_personal_beta_lock(uuid)', 'execute')
     or has_function_privilege('anon', 'public.clear_personal_beta_lock(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.beta_paid_count()', 'execute')
     or has_table_privilege('authenticated', 'private.beta_lock_claims', 'select')
     or has_table_privilege('anon', 'private.beta_lock_claims', 'select') then
    raise exception 'a client role can read or change the lock-in pool';
  end if;
  if not has_function_privilege('service_role', 'public.clear_personal_beta_lock(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.lock_beta_if_room(uuid)', 'execute') then
    raise exception 'service role cannot clear or claim a lock';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'private.beta_lock_claims'::regclass) then
    raise exception 'beta_lock_claims is missing row level security';
  end if;

  n := public.beta_paid_count();
  if n <> 0 then raise exception 'pool started at %', n; end if;

  if public.lock_beta_if_room('${CLAIM}'::uuid) is not true then
    raise exception 'first claim was refused';
  end if;
  n := public.beta_paid_count();
  if n <> 1 then raise exception 'claim counted %', n; end if;
  if public.lock_beta_if_room('${CLAIM}'::uuid) is not true then
    raise exception 'repeat claim dropped the lock';
  end if;
  n := public.beta_paid_count();
  if n <> 1 then raise exception 'repeat claim counted %', n; end if;

  perform public.billing_write(
    '${KEEP}'::uuid, 'grant', 'trainer', null,
    'cus_keeppool01', 'sub_keeppool01',
    now() + interval '30 days', true
  );
  n := public.beta_paid_count();
  if n <> 2 then raise exception 'paid grant counted %', n; end if;
  perform public.apply_stripe_membership(
    '${KEEP}'::uuid, 'end', null, 'canceled',
    'cus_keeppool01', 'sub_keeppool01', null, null
  );
  select beta_locked into flag from public.profiles where id = '${KEEP}';
  if flag is not true then raise exception 'cancel cleared the personal lock'; end if;
  n := public.beta_paid_count();
  if n <> 2 then raise exception 'cancel changed the pool to %', n; end if;

  perform public.billing_write(
    '${GRACE}'::uuid, 'grant', 'enthusiast', null,
    'cus_gracepool1', 'sub_gracepool1',
    now() + interval '30 days', true
  );
  update public.profiles
    set membership = 'none',
        billing_status = 'canceled',
        plan_ended_at = now() - interval '10 days',
        stripe_subscription_id = null
  where id = '${GRACE}';
  perform public.billing_write(
    '${GRACE}'::uuid, 'grant', 'enthusiast', null,
    'cus_gracepool1', 'sub_gracepool2',
    now() + interval '30 days', true
  );
  select beta_locked into flag from public.profiles where id = '${GRACE}';
  if flag is not true then raise exception 'grace rejoin lost the personal lock'; end if;
  n := public.beta_paid_count();
  if n <> 3 then raise exception 'grace rejoin counted a second spot: %', n; end if;

  perform public.billing_write(
    '${PURGE}'::uuid, 'grant', 'trainer', null,
    'cus_purgepool1', 'sub_purgepool1',
    now() + interval '30 days', true
  );
  update public.profiles
    set membership = 'none',
        billing_status = 'canceled',
        plan_ended_at = now() - interval '15 days'
  where id = '${PURGE}';
  perform private.purge_ended_account('${PURGE}'::uuid);
  select beta_locked into flag from public.profiles where id = '${PURGE}';
  if flag then raise exception 'purge kept the personal lock'; end if;
  n := public.beta_paid_count();
  if n <> 4 then raise exception 'purge changed the pool to %', n; end if;
  if public.lock_beta_if_room('${PURGE}'::uuid) is not false then
    raise exception 'a purged claim restored the personal lock';
  end if;
  n := public.beta_paid_count();
  if n <> 4 then raise exception 'purged reclaim changed the pool to %', n; end if;

  perform public.billing_write(
    '${LATE}'::uuid, 'grant', 'trainer', null,
    'cus_latepool01', 'sub_latepool01',
    now() + interval '30 days', true
  );
  update public.profiles
    set membership = 'none',
        billing_status = 'canceled',
        plan_ended_at = now() - interval '15 days',
        stripe_subscription_id = null
  where id = '${LATE}';
  perform public.billing_write(
    '${LATE}'::uuid, 'grant', 'trainer', null,
    'cus_latepool01', 'sub_latepool02',
    now() + interval '30 days', true
  );
  select beta_locked into flag from public.profiles where id = '${LATE}';
  if flag then raise exception 'resubscribe after 14 days restored the lock'; end if;
  n := public.beta_paid_count();
  if n <> 5 then raise exception 'late rejoin counted %', n; end if;

  perform public.billing_write(
    '${REFUND}'::uuid, 'grant', 'trainer', null,
    'cus_refundpool', 'sub_refundpool',
    now() + interval '30 days', true
  );
  perform public.apply_stripe_membership(
    '${REFUND}'::uuid, 'end', null, 'canceled',
    'cus_refundpool', 'sub_refundpool', null, null
  );
  if public.clear_personal_beta_lock('${REFUND}'::uuid) is not true then
    raise exception 'refund did not clear the personal lock';
  end if;
  select beta_locked into flag from public.profiles where id = '${REFUND}';
  if flag then raise exception 'refund left beta_locked on'; end if;
  n := public.beta_paid_count();
  if n <> 6 then raise exception 'refund changed the pool to %', n; end if;
  if public.clear_personal_beta_lock('${REFUND}'::uuid) is not true then
    raise exception 'repeat refund clear failed';
  end if;
  n := public.beta_paid_count();
  if n <> 6 then raise exception 'repeat refund changed the pool to %', n; end if;

  perform public.billing_write(
    '${GONE}'::uuid, 'grant', 'enthusiast', null,
    'cus_gonepool01', 'sub_gonepool01',
    now() + interval '30 days', true
  );
  n := public.beta_paid_count();
  if n <> 7 then raise exception 'delete setup counted %', n; end if;
end $$;
`);

psql(DB, `
delete from public.profiles where id = '${GONE}';
delete from auth.users where id = '${GONE}';
`);

psql(DB, `
do $$
declare
  n integer;
  flag boolean;
begin
  n := public.beta_paid_count();
  if n <> 7 then raise exception 'account delete changed the pool to %', n; end if;
  if not exists (select 1 from private.beta_lock_claims where profile_id = '${GONE}') then
    raise exception 'account delete removed the claimed spot';
  end if;

  perform public.billing_write(
    '${ZERO}'::uuid, 'grant', 'enthusiast', null,
    'cus_zeropool01', 'sub_zeropool01',
    now() + interval '30 days', false
  );
  select beta_locked into flag from public.profiles where id = '${ZERO}';
  if flag then raise exception '$0 checkout locked a seat'; end if;
  n := public.beta_paid_count();
  if n <> 7 then raise exception '$0 checkout counted %', n; end if;

  update public.profiles
    set complimentary = true,
        membership = 'master_trainer',
        beta_locked = false
  where id = '${COMP}';
  if public.clear_personal_beta_lock('${COMP}'::uuid) is not false then
    raise exception 'complimentary clear was applied';
  end if;
  select complimentary into flag from public.profiles where id = '${COMP}';
  if flag is not true then raise exception 'complimentary flag was cleared'; end if;

  if has_function_privilege('authenticated', 'public.record_refunded_subscription(uuid, text, boolean, boolean)', 'execute')
     or has_function_privilege('anon', 'public.subscription_refund_state(text)', 'execute')
     or has_function_privilege('anon', 'public.subscription_is_duplicate_cleanup(text)', 'execute')
     or has_function_privilege('anon', 'public.subscription_is_refunded(text)', 'execute')
     or has_table_privilege('authenticated', 'private.refunded_subscriptions', 'select')
     or has_table_privilege('anon', 'private.refunded_subscriptions', 'select') then
    raise exception 'a client role can read or record a refunded subscription';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'private.refunded_subscriptions'::regclass) then
    raise exception 'refunded_subscriptions is missing row level security';
  end if;

  perform public.record_refunded_subscription('${REFUND}'::uuid, 'sub_refundpool');
  if public.subscription_is_refunded('sub_refundpool') is not true then
    raise exception 'refunded subscription was not recorded';
  end if;
  perform public.record_refunded_subscription('${KEEP}'::uuid, 'sub_dupkeep01', true, false);
  if (public.subscription_refund_state('sub_dupkeep01') ->> 'refund_completed')::boolean then
    raise exception 'unfinished duplicate refund was marked complete';
  end if;
  perform public.record_refunded_subscription('${KEEP}'::uuid, 'sub_dupkeep01', true, true);
  if public.subscription_is_refunded('sub_dupkeep01') is not true
     or public.subscription_is_duplicate_cleanup('sub_dupkeep01') is not true
     or (public.subscription_refund_state('sub_dupkeep01') ->> 'refund_completed')::boolean is not true then
    raise exception 'duplicate cleanup refund was not recorded';
  end if;
  perform public.billing_write(
    '${KEEP}'::uuid, 'end', null, 'canceled',
    'cus_keeppool01', 'sub_keeppool01', null, null
  );
  perform public.billing_write(
    '${KEEP}'::uuid, 'grant', 'trainer', null,
    'cus_keeppool01', 'sub_dupkeep01',
    now() + interval '30 days', false
  );
  if (select membership from public.profiles where id = '${KEEP}') is distinct from 'none' then
    raise exception 'a stale grant restored a refunded duplicate subscription';
  end if;
  perform public.billing_write(
    '${REFUND}'::uuid, 'grant', 'trainer', null,
    'cus_refundpool', 'sub_refundpool',
    now() + interval '30 days', true
  );
  if (select membership from public.profiles where id = '${REFUND}') is distinct from 'none' then
    raise exception 'a stale grant restored a refunded subscription';
  end if;
  select beta_locked into flag from public.profiles where id = '${REFUND}';
  if flag then raise exception 'a stale grant restored the personal lock'; end if;

  perform public.billing_write(
    '${REFUND}'::uuid, 'grant', 'trainer', null,
    'cus_refundpool', 'sub_refundnew1',
    now() + interval '30 days', true
  );
  if (select membership from public.profiles where id = '${REFUND}') is distinct from 'trainer' then
    raise exception 'a new subscription after refund did not restore access';
  end if;
  select beta_locked into flag from public.profiles where id = '${REFUND}';
  if flag then raise exception 'a new subscription restored the cleared personal lock'; end if;
  n := public.beta_paid_count();
  if n <> 7 then raise exception 'a post-refund signup changed the pool to %', n; end if;
end $$;
`);

psql(DB, `
insert into auth.users (id, email)
select (
  substr(md5('pool-lock-' || g::text), 1, 8) || '-' ||
  substr(md5('pool-lock-' || g::text), 9, 4) || '-4' ||
  substr(md5('pool-lock-' || g::text), 13, 3) || '-8' ||
  substr(md5('pool-lock-' || g::text), 16, 3) || '-' ||
  substr(md5('pool-lock-' || g::text), 19, 12)
)::uuid,
'pool' || g || '@example.com'
from generate_series(1, 93) g;
`);

psql(DB, `
do $$
declare
  rec record;
  n integer;
  flag boolean;
begin
  -- 7 claimed spots already exist. 93 more reach the checkout offer line.
  for rec in
    select id from public.profiles where email like 'pool%@example.com' order by email
  loop
    if public.lock_beta_if_room(rec.id) is not true then
      raise exception 'burst fill refused %', rec.id;
    end if;
  end loop;
  n := public.beta_paid_count();
  if n <> 100 then raise exception 'offer line counted %', n; end if;
  if n < 100 then
    raise exception 'checkout would still offer a lock';
  end if;

  -- Burst allowance still locks through 120.
  for rec in
    select (
      substr(md5('pool-burst-' || g::text), 1, 8) || '-' ||
      substr(md5('pool-burst-' || g::text), 9, 4) || '-4' ||
      substr(md5('pool-burst-' || g::text), 13, 3) || '-8' ||
      substr(md5('pool-burst-' || g::text), 16, 3) || '-' ||
      substr(md5('pool-burst-' || g::text), 19, 12)
    )::uuid as id,
    g
    from generate_series(1, 20) g
  loop
    insert into auth.users (id, email) values (rec.id, 'burst' || rec.g || '@example.com');
    if public.lock_beta_if_room(rec.id) is not true then
      raise exception 'burst seat % was refused', rec.g;
    end if;
  end loop;
  n := public.beta_paid_count();
  if n <> 120 then raise exception 'burst cap counted %', n; end if;

  if public.lock_beta_if_room('${BURST}'::uuid) is not false then
    raise exception 'seat 121 was claimed';
  end if;
  select beta_locked into flag from public.profiles where id = '${BURST}';
  if flag then raise exception 'seat 121 was locked'; end if;
  n := public.beta_paid_count();
  if n <> 120 then raise exception 'refused burst changed the pool to %', n; end if;

  -- Checkout offer uses the permanent count, which is already past 100.
  if public.beta_paid_count() < 100 then
    raise exception 'checkout would offer a lock after the pool filled';
  end if;
  perform public.billing_write(
    '${OFFER}'::uuid, 'grant', 'trainer', null,
    'cus_offerpool1', 'sub_offerpool1',
    now() + interval '30 days', false
  );
  select beta_locked into flag from public.profiles where id = '${OFFER}';
  if flag then raise exception 'a post-100 payment without lock_eligible was locked'; end if;
end $$;
`);

psql(DB, `
do $$
begin
  -- Re-running the migration must not reset the ledger.
  null;
end $$;
`);
psql(DB, null, path.join(root, 'supabase/migrations', migrationName));
psql(DB, `
do $$
declare
  n integer;
begin
  n := public.beta_paid_count();
  if n <> 120 then raise exception 'rerunning the migration counted %', n; end if;
end $$;
`);

console.log('beta lock pool sql ok');

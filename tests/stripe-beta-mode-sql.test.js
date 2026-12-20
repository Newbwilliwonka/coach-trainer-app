// Beta on/off, the 120 lock cap, and the 14-day lock grace. Local Postgres only.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const modeSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261202150000_beta_pricing_mode.sql'), 'utf8');
const cronSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261202151000_purge_ended_plan_cron.sql'), 'utf8');

[
  'public.app_settings',
  'beta_enabled boolean not null default true',
  'private.is_admin()',
  'public.lock_beta_if_room',
  'pg_advisory_xact_lock',
  '>= 120',
  'beta_locked = false',
  'v_lock_expired',
  "interval '14 days'",
  'grant select on table public.app_settings to anon, authenticated',
  'grant execute on function public.set_beta_enabled(boolean) to authenticated'
].forEach(function (bit) {
  assert.ok(modeSql.indexOf(bit) !== -1, bit);
});
assert.ok(modeSql.indexOf('expire_trainer_left_grace') === -1);
[
  'create extension if not exists pg_cron',
  'exception when others then',
  'purge-ended-plan-data',
  '15 4 * * *',
  'select private.purge_ended_plan_data()',
  "cron.unschedule('purge-ended-plan-data')"
].forEach(function (bit) {
  assert.ok(cronSql.indexOf(bit) !== -1, bit);
});
assert.ok(!/\b(sk|rk)_(live|test)_/i.test(modeSql + cronSql));

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
const FAN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01';
const EARLY = 'cccccccc-cccc-4ccc-8ccc-cccccccccc01';
const SEAT = 'dddddddd-dddd-4ddd-8ddd-dddddddddd01';
const FULL = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01';
const RECENT = 'ffffffff-ffff-4fff-8fff-ffffffffff01';
const FREE = '11111111-1111-4111-8111-111111111101';
const GRACE = '12121212-1212-4121-8121-121212121212';
const LATE = '13131313-1313-4131-8131-131313131313';
const PAST = '14141414-1414-4141-8141-141414141414';
const DB = 'wb_beta_mode_test';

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
  ('${ADMIN}', 'kinisiathletics@gmail.com'),
  ('${FAN}', 'fan@example.com'),
  ('${EARLY}', 'early@example.com'),
  ('${SEAT}', 'seat@example.com'),
  ('${FULL}', 'full@example.com'),
  ('${RECENT}', 'recent@example.com'),
  ('${FREE}', 'free@example.com'),
  ('${GRACE}', 'grace@example.com'),
  ('${LATE}', 'late-lock@example.com'),
  ('${PAST}', 'past-lock@example.com');
`);

psql(DB, `
do $$
declare
  flag boolean;
  n integer;
  note text;
begin
  if has_function_privilege('anon', 'public.set_beta_enabled(boolean)', 'execute')
     or has_function_privilege('anon', 'public.lock_beta_if_room(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.lock_beta_if_room(uuid)', 'execute') then
    raise exception 'Beta write is callable by the wrong role';
  end if;
  if not has_function_privilege('authenticated', 'public.beta_mode_enabled()', 'execute')
     or not has_function_privilege('anon', 'public.beta_pricing_status()', 'execute')
     or not has_function_privilege('service_role', 'public.lock_beta_if_room(uuid)', 'execute') then
    raise exception 'Beta read or lock grant is missing';
  end if;

  select col_description('public.profiles'::regclass, a.attnum) into note
  from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass
    and a.attname = 'beta_locked'
    and not a.attisdropped;
  if note is null or note not like '%14 days%' then
    raise exception 'beta_locked comment does not mention the 14-day grace: %', note;
  end if;

  if public.beta_mode_enabled() is not true then
    raise exception 'Beta did not start on';
  end if;

  perform set_config('request.jwt.claim.sub', '${FAN}', true);
  begin
    perform public.set_beta_enabled(false);
    raise exception 'a non-admin changed Beta';
  exception when others then
    if sqlerrm not like '%Only the admin%' then
      raise exception 'non-admin said %', sqlerrm;
    end if;
  end;

  perform set_config('request.jwt.claim.sub', '${ADMIN}', true);
  if public.set_beta_enabled(false) is not false then
    raise exception 'admin could not turn Beta off';
  end if;
  if public.beta_mode_enabled() is not false then
    raise exception 'Beta stayed on';
  end if;
  if public.set_beta_enabled(true) is not true then
    raise exception 'admin could not turn Beta on';
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  perform public.billing_write(
    '${EARLY}'::uuid, 'grant', 'enthusiast', null,
    'cus_earlybeta1', 'sub_earlybeta1',
    timestamptz '2026-12-25 00:00:00+00', false
  );
  select beta_locked into flag from public.profiles where id = '${EARLY}';
  if flag then raise exception 'a Beta price without lock_eligible was locked'; end if;

  perform public.billing_write(
    '${EARLY}'::uuid, 'grant', 'enthusiast', null,
    'cus_earlybeta1', 'sub_earlybeta1',
    timestamptz '2026-12-25 00:00:00+00', true
  );
  select beta_locked into flag from public.profiles where id = '${EARLY}';
  if flag is not true then raise exception 'lock_eligible grant did not lock'; end if;
  if public.lock_beta_if_room('${EARLY}'::uuid) is not true then
    raise exception 'an existing lock was dropped';
  end if;
end $$;
`);

psql(DB, `
insert into auth.users (id, email)
select (
  substr(md5('beta-lock-' || g::text), 1, 8) || '-' ||
  substr(md5('beta-lock-' || g::text), 9, 4) || '-4' ||
  substr(md5('beta-lock-' || g::text), 13, 3) || '-8' ||
  substr(md5('beta-lock-' || g::text), 16, 3) || '-' ||
  substr(md5('beta-lock-' || g::text), 19, 12)
)::uuid,
'lock' || g || '@example.com'
from generate_series(1, 118) g;
update public.profiles
  set beta_locked = true
where email like 'lock%@example.com';
insert into private.beta_lock_claims (profile_id)
select id from public.profiles
where email like 'lock%@example.com'
on conflict (profile_id) do nothing;
`);

psql(DB, `
do $$
declare
  n integer;
  flag boolean;
begin
  n := public.beta_paid_count();
  if n <> 119 then raise exception 'setup claimed %', n; end if;

  if public.lock_beta_if_room('${SEAT}'::uuid) is not true then
    raise exception 'seat 120 was refused';
  end if;
  n := public.beta_paid_count();
  if n <> 120 then raise exception 'cap count is %', n; end if;

  if public.lock_beta_if_room('${FULL}'::uuid) is not false then
    raise exception 'seat 121 was locked';
  end if;
  select beta_locked into flag from public.profiles where id = '${FULL}';
  if flag then raise exception 'the 121st profile was marked locked'; end if;
  n := public.beta_paid_count();
  if n <> 120 then raise exception 'refused lock changed the count to %', n; end if;

  perform public.billing_write(
    '${FULL}'::uuid, 'grant', 'trainer', null,
    'cus_fullbeta01', 'sub_fullbeta01',
    timestamptz '2026-12-25 00:00:00+00', true
  );
  select beta_locked into flag from public.profiles where id = '${FULL}';
  if flag then raise exception 'invoice.paid locked past 120'; end if;

  -- Still inside the 14-day grace: resubscribe keeps the for-life lock.
  update public.profiles
    set membership = 'none',
        billing_status = 'canceled',
        plan_ended_at = now() - interval '10 days',
        beta_locked = true,
        stripe_customer_id = null,
        stripe_subscription_id = null
  where id = '${GRACE}';
  perform public.billing_write(
    '${GRACE}'::uuid, 'grant', 'trainer', null,
    'cus_gracebeta1', 'sub_gracebeta1',
    timestamptz '2026-12-25 00:00:00+00', false
  );
  select beta_locked into flag from public.profiles where id = '${GRACE}';
  if flag is not true then raise exception 'a rejoin inside 14 days lost the lock'; end if;
  if (select plan_ended_at from public.profiles where id = '${GRACE}') is not null then
    raise exception 'a rejoin inside 14 days kept plan_ended_at';
  end if;
  perform public.billing_write(
    '${GRACE}'::uuid, 'sync', 'trainer', 'active',
    'cus_gracebeta1', 'sub_gracebeta1',
    timestamptz '2026-12-25 00:00:00+00', false
  );
  select beta_locked into flag from public.profiles where id = '${GRACE}';
  if flag is not true then raise exception 'a later sync dropped a live lock'; end if;

  -- Before the daily purge: an expired lock is cleared and does not come back.
  update public.profiles
    set membership = 'none',
        billing_status = 'canceled',
        plan_ended_at = now() - interval '15 days',
        beta_locked = true,
        stripe_customer_id = null,
        stripe_subscription_id = null
  where id = '${LATE}';
  perform public.billing_write(
    '${LATE}'::uuid, 'grant', 'enthusiast', null,
    'cus_latebeta01', 'sub_latebeta01',
    timestamptz '2026-12-25 00:00:00+00', false
  );
  select beta_locked into flag from public.profiles where id = '${LATE}';
  if flag then raise exception 'resubscribe after 14 days kept the expired lock'; end if;
  if (select plan_ended_at from public.profiles where id = '${LATE}') is not null then
    raise exception 'resubscribe after 14 days kept plan_ended_at';
  end if;
  perform public.billing_write(
    '${LATE}'::uuid, 'sync', 'enthusiast', 'active',
    'cus_latebeta01', 'sub_latebeta01',
    timestamptz '2026-12-25 00:00:00+00', false
  );
  perform public.billing_write(
    '${LATE}'::uuid, 'grant', 'trainer', null,
    'cus_latebeta01', 'sub_latebeta01',
    timestamptz '2026-12-25 00:00:00+00', false
  );
  select beta_locked into flag from public.profiles where id = '${LATE}';
  if flag then raise exception 'a later billing write resurrected the expired lock'; end if;

  -- The cap is full, so an eligible payment still cannot revive an expired lock.
  update public.profiles
    set membership = 'none',
        billing_status = 'canceled',
        plan_ended_at = now() - interval '15 days',
        beta_locked = true,
        stripe_customer_id = null,
        stripe_subscription_id = null
  where id = '${PAST}';
  perform public.billing_write(
    '${PAST}'::uuid, 'grant', 'trainer', null,
    'cus_pastbeta01', 'sub_pastbeta01',
    timestamptz '2026-12-25 00:00:00+00', true
  );
  select beta_locked into flag from public.profiles where id = '${PAST}';
  if flag then raise exception 'an expired lock was revived while the cap was full'; end if;

  update public.profiles
    set membership = 'none',
        billing_status = 'canceled',
        plan_ended_at = now() - interval '15 days',
        beta_locked = true
  where id = '${SEAT}';
  perform private.purge_ended_account('${SEAT}'::uuid);
  select beta_locked into flag from public.profiles where id = '${SEAT}';
  if flag is not false then raise exception '14-day purge kept the lock'; end if;
  if (select plan_ended_at from public.profiles where id = '${SEAT}') is not null then
    raise exception '14-day purge kept plan_ended_at';
  end if;
  perform public.billing_write(
    '${SEAT}'::uuid, 'grant', 'enthusiast', null,
    'cus_seatbeta01', 'sub_seatbeta01',
    timestamptz '2026-12-25 00:00:00+00', false
  );
  select beta_locked into flag from public.profiles where id = '${SEAT}';
  if flag then raise exception 'resubscribe after the purge restored the lock'; end if;
  perform public.billing_write(
    '${SEAT}'::uuid, 'sync', 'enthusiast', 'active',
    'cus_seatbeta01', 'sub_seatbeta01',
    timestamptz '2026-12-25 00:00:00+00', false
  );
  select beta_locked into flag from public.profiles where id = '${SEAT}';
  if flag then raise exception 'a sync after the purge restored the lock'; end if;

  update public.profiles
    set membership = 'none',
        plan_ended_at = now() - interval '10 days',
        beta_locked = true
  where id = '${RECENT}';
  perform private.purge_ended_account('${RECENT}'::uuid);
  select beta_locked into flag from public.profiles where id = '${RECENT}';
  if flag is not true then raise exception 'a 10-day hold cleared the lock'; end if;
  if (select plan_ended_at from public.profiles where id = '${RECENT}') is null then
    raise exception 'a 10-day hold was purged';
  end if;

  update public.profiles
    set membership = 'free_client',
        plan_ended_at = now() - interval '20 days',
        beta_locked = true
  where id = '${FREE}';
  perform private.purge_ended_account('${FREE}'::uuid);
  if (select membership from public.profiles where id = '${FREE}') is distinct from 'free_client' then
    raise exception 'free client was purged';
  end if;
  select beta_locked into flag from public.profiles where id = '${FREE}';
  if flag is not true then raise exception 'free client lock was cleared'; end if;
end $$;
`);

psql(DB, `
set role anon;
select beta_enabled from public.app_settings;
`);
psql(DB, `
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '${FAN}', false);
do $$
begin
  update public.app_settings set beta_enabled = false where id = 1;
  if found then raise exception 'a non-admin update changed Beta'; end if;
end $$;
`);
psql(DB, `
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '${ADMIN}', false);
update public.app_settings set beta_enabled = false where id = 1;
`);
psql(DB, `
reset role;
do $$
begin
  if public.beta_mode_enabled() is not false then
    raise exception 'admin table update did not stick';
  end if;
  perform set_config('request.jwt.claim.sub', '${ADMIN}', true);
  perform public.set_beta_enabled(true);
end $$;
`);

console.log('beta mode sql ok');

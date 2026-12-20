// Plan-end email choice column. Local Postgres only. Does not touch the live project.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const forward = path.join(root, 'supabase/migrations/20261215180000_plan_end_email_kind.sql');
const rollback = path.join(root, 'supabase/migrations/rollback/20261215180000_plan_end_email_kind.sql');
const DB = 'wb_plan_end_email_kind_test';
const U = '11111111-1111-4111-8111-111111111111';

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

const out = psql(DB, `
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.jwt.claim.role', '', false);
insert into auth.users (id, email) values ('${U}', 'ada@example.com');
update public.profiles
  set access_approved = true,
      membership = 'trainer',
      billing_status = 'active',
      complimentary = false,
      stripe_customer_id = 'cus_kind0001',
      stripe_subscription_id = 'sub_kind0001',
      current_period_end = now() + interval '20 days',
      plan_ended_at = null,
      cancel_at = null,
      deletion_started_at = null
  where id = '${U}';

do $$
declare
  result jsonb;
  stamp timestamptz;
  kind text;
  mem text;
  n int;
  claimed jsonb;
begin
  select plan_end_email_kind into kind from public.profiles where id = '${U}';
  if kind is not null then raise exception 'a new column was filled on an existing row'; end if;

  if has_column_privilege('authenticated', 'public.profiles', 'plan_end_email_kind', 'update')
     or has_column_privilege('anon', 'public.profiles', 'plan_end_email_kind', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'plan_end_email_kind', 'insert')
     or has_column_privilege('anon', 'public.profiles', 'plan_end_email_kind', 'insert') then
    raise exception 'a signed-in role can write plan_end_email_kind';
  end if;
  if not has_column_privilege('service_role', 'public.profiles', 'plan_end_email_kind', 'update') then
    raise exception 'service role cannot write plan_end_email_kind';
  end if;
  if has_function_privilege('authenticated', 'public.claim_plan_end_email(uuid, timestamptz, text)', 'execute')
     or has_function_privilege('anon', 'public.claim_plan_end_email(uuid, timestamptz, text)', 'execute')
     or has_function_privilege('authenticated', 'private.sync_plan_end_email_kind()', 'execute')
     or has_function_privilege('anon', 'private.sync_plan_end_email_kind()', 'execute') then
    raise exception 'a client can run the plan-end choice functions';
  end if;
  if not has_function_privilege('service_role', 'public.claim_plan_end_email(uuid, timestamptz, text)', 'execute') then
    raise exception 'service role cannot claim a plan-end choice';
  end if;
  if exists (select 1 from pg_proc where proname = 'remember_plan_end_email') then
    raise exception 'remember_plan_end_email is still present';
  end if;

  perform set_config('request.jwt.claim.role', 'authenticated', true);
  begin
    perform public.claim_plan_end_email('${U}', now(), 'plan_ended');
    raise exception 'authenticated stored a plan end choice';
  exception
    when others then
      if sqlerrm = 'authenticated stored a plan end choice' then
        raise;
      end if;
  end;
  perform set_config('request.jwt.claim.role', '', true);

  update public.profiles
    set cancel_at = now() + interval '7 days'
    where id = '${U}';
  select plan_end_email_kind into kind from public.profiles where id = '${U}';
  if kind is not null then raise exception 'scheduling a cancel stored an email choice'; end if;

  result := public.apply_stripe_membership(
    '${U}'::uuid, 'end', null, 'canceled', 'cus_kind0001', 'sub_kind0001', null, null
  );
  if result ->> 'membership' is distinct from 'none'
     or (result ->> 'newly_ended')::boolean is not true
     or result ->> 'plan_ended_at' is null then
    raise exception 'end did not clear the plan: %', result;
  end if;
  select plan_ended_at, plan_end_email_kind into stamp, kind from public.profiles where id = '${U}';
  if stamp is null then raise exception 'plan_ended_at was not stored'; end if;
  if kind is distinct from 'plan_ended' then
    raise exception 'the membership write did not remember plan_ended: %', kind;
  end if;

  result := public.apply_stripe_membership(
    '${U}'::uuid, 'grant', 'trainer', null, 'cus_kind0001', 'sub_kind0002',
    now() + interval '20 days', null
  );
  select plan_ended_at, plan_end_email_kind into stamp, kind from public.profiles where id = '${U}';
  if stamp is not null or kind is not null then
    raise exception 'a new plan kept the old choice: ended=% kind=%', stamp, kind;
  end if;

  update public.profiles set cancel_at = null where id = '${U}';
  result := public.apply_stripe_membership(
    '${U}'::uuid, 'end', null, 'canceled', 'cus_kind0001', 'sub_kind0002', null, null
  );
  select plan_ended_at, plan_end_email_kind into stamp, kind from public.profiles where id = '${U}';
  if stamp is null or kind is not null then
    raise exception 'a failed renewal without a cancel stored a choice: % / %', stamp, kind;
  end if;

  claimed := public.claim_plan_end_email('${U}', stamp, 'plan_ended');
  if claimed ->> 'kind' is distinct from 'plan_ended'
     or (claimed ->> 'claimed')::boolean is not true then
    raise exception 'claim_plan_end_email did not store the choice: %', claimed;
  end if;
  select plan_end_email_kind into kind from public.profiles where id = '${U}';
  if kind is distinct from 'plan_ended' then
    raise exception 'claim_plan_end_email did not store the choice';
  end if;
  claimed := public.claim_plan_end_email('${U}', stamp, 'payment_failed');
  if claimed ->> 'kind' is distinct from 'plan_ended'
     or (claimed ->> 'claimed')::boolean is not false then
    raise exception 'a later kind replaced plan_ended: %', claimed;
  end if;
  select plan_end_email_kind into kind from public.profiles where id = '${U}';
  if kind is distinct from 'plan_ended' then
    raise exception 'a later kind replaced plan_ended';
  end if;
  begin
    perform public.claim_plan_end_email('${U}', stamp + interval '1 day', 'payment_failed');
    raise exception 'a different plan end claimed the stored choice';
  exception
    when others then
      if sqlerrm = 'a different plan end claimed the stored choice' then
        raise;
      end if;
  end;
  select plan_ended_at, plan_end_email_kind into stamp, kind from public.profiles where id = '${U}';
  if kind is distinct from 'plan_ended' then
    raise exception 'a different plan end changed the stored choice';
  end if;
  begin
    perform public.claim_plan_end_email('00000000-0000-4000-8000-000000000000', stamp, 'payment_failed');
    raise exception 'a missing profile claimed a plan end choice';
  exception
    when others then
      if sqlerrm = 'a missing profile claimed a plan end choice' then
        raise;
      end if;
  end;

  update public.profiles
    set plan_end_email_kind = null
    where id = '${U}';
  claimed := public.claim_plan_end_email('${U}', stamp, 'payment_failed');
  if claimed ->> 'kind' is distinct from 'payment_failed'
     or (claimed ->> 'claimed')::boolean is not true then
    raise exception 'payment_failed was not claimed: %', claimed;
  end if;
  claimed := public.claim_plan_end_email('${U}', stamp, 'payment_failed');
  if claimed ->> 'kind' is distinct from 'payment_failed'
     or (claimed ->> 'claimed')::boolean is not false then
    raise exception 'a second payment_failed claim wrote again: %', claimed;
  end if;
  claimed := public.claim_plan_end_email('${U}', stamp, 'plan_ended');
  if claimed ->> 'kind' is distinct from 'payment_failed'
     or (claimed ->> 'claimed')::boolean is not false then
    raise exception 'plan_ended replaced a payment_failed claim: %', claimed;
  end if;

  update public.profiles set deletion_started_at = now(), plan_end_email_kind = null where id = '${U}';
  update public.profiles
    set membership = 'trainer',
        billing_status = 'active',
        plan_ended_at = null,
        cancel_at = now() + interval '7 days',
        stripe_subscription_id = 'sub_kind0003'
    where id = '${U}';
  perform public.apply_stripe_membership(
    '${U}'::uuid, 'end', null, 'canceled', 'cus_kind0001', 'sub_kind0003', null, null
  );
  select plan_end_email_kind into kind from public.profiles where id = '${U}';
  if kind is not null then
    raise exception 'a deleting account stored a plan-ended choice';
  end if;

  update public.profiles
    set complimentary = true,
        membership = 'trainer',
        billing_status = 'active',
        deletion_started_at = null,
        plan_ended_at = null,
        plan_end_email_kind = null,
        cancel_at = now() + interval '7 days',
        stripe_subscription_id = 'sub_kind0004'
    where id = '${U}';
  result := public.apply_stripe_membership(
    '${U}'::uuid, 'end', null, 'canceled', 'cus_kind0001', 'sub_kind0004', null, null
  );
  if result ->> 'membership' is distinct from 'trainer'
     or result ->> 'plan_ended_at' is not null then
    raise exception 'complimentary end dropped the plan: %', result;
  end if;
  select plan_end_email_kind, membership into kind, mem from public.profiles where id = '${U}';
  if kind is not null or mem is distinct from 'trainer' then
    raise exception 'complimentary end stored a choice: % / %', kind, mem;
  end if;

  update public.profiles
    set complimentary = false,
        membership = 'none',
        plan_ended_at = now(),
        plan_end_email_kind = null,
        cancel_at = null
    where id = '${U}';
  begin
    update public.profiles set plan_end_email_kind = 'other' where id = '${U}';
    raise exception 'a bad kind was stored';
  exception
    when check_violation then
      null;
  end;
  select count(*) into n from pg_trigger where tgname = 'profiles_plan_end_email_kind';
  if n <> 1 then raise exception 'the plan-end choice trigger is missing'; end if;
end
$$;
`);

assert.ok(out.indexOf('ERROR') === -1, out);
psql(DB, null, rollback);
const after = psql(DB, `
do $$
declare
  n int;
begin
  select count(*) into n
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'plan_end_email_kind';
  if n <> 0 then raise exception 'rollback left plan_end_email_kind'; end if;
  select count(*) into n from pg_proc where proname = 'claim_plan_end_email';
  if n <> 0 then raise exception 'rollback left claim_plan_end_email'; end if;
  select count(*) into n from pg_proc where proname = 'remember_plan_end_email';
  if n <> 0 then raise exception 'rollback left remember_plan_end_email'; end if;
  select count(*) into n from pg_proc where proname = 'sync_plan_end_email_kind';
  if n <> 0 then raise exception 'rollback left sync_plan_end_email_kind'; end if;
  select count(*) into n from pg_trigger where tgname = 'profiles_plan_end_email_kind';
  if n <> 0 then raise exception 'rollback left the trigger'; end if;
end
$$;
`);
assert.ok(after.indexOf('ERROR') === -1, after);

psql(DB, null, forward);
psql(DB, null, forward);
const again = psql(DB, `
do $$
declare
  kind text;
begin
  update public.profiles
    set complimentary = false,
        membership = 'trainer',
        billing_status = 'active',
        deletion_started_at = null,
        plan_ended_at = null,
        cancel_at = now() + interval '3 days',
        stripe_customer_id = 'cus_kind0001',
        stripe_subscription_id = 'sub_kind0005'
    where id = '${U}';
  perform public.apply_stripe_membership(
    '${U}'::uuid, 'end', null, 'canceled', 'cus_kind0001', 'sub_kind0005', null, null
  );
  select plan_end_email_kind into kind from public.profiles where id = '${U}';
  if kind is distinct from 'plan_ended' then
    raise exception 'the forward file did not apply again';
  end if;
end
$$;
`);
assert.ok(again.indexOf('ERROR') === -1, again);
assert.ok(migrations.indexOf('20261215180000_plan_end_email_kind.sql') !== -1);
console.log('PLAN END EMAIL KIND SQL OK');

-- Permanent first-100 lifetime Beta lock-in pool, and the personal lock
-- clear used when a full refund or dispute ends a paid plan.
-- Apply once in the Supabase SQL editor AFTER
-- 20261220010000_circuit_guest_view.sql. Do not run this from the app.
-- Do not apply it to the live project until William approves it.
-- Safe to run again. A second run does not reset the claimed-spot ledger
-- and does not unlock anyone.
--
-- What changes
--   The first-100 lifetime lock-in pool never refills. Once a paying
--   member claims a spot, that claim stays even if they later cancel,
--   pass the 14-day grace, are purged, delete their account, or get a
--   full refund or dispute. Personal profiles.beta_locked still lasts
--   through the 14-day grace after plan_ended_at, and is cleared after
--   that grace or immediately on a full refund or dispute.
--   Checkout still offers a lock while fewer than 100 spots are claimed.
--   lock_beta_if_room still grants a new permanent spot while fewer than
--   120 are claimed. A member who already claimed a spot, including one
--   rejoining inside the 14-day grace, does not consume a second spot.
--   A $0 allowlisted test checkout still never claims a spot.
--   Complimentary accounts are unchanged.
--   A refunded or disputed subscription id is recorded so a later
--   invoice.paid or customer.subscription.updated for that same id
--   cannot restore paid access. A later signup with a new subscription
--   id is allowed, and does not restore a personal lock that a refund
--   or dispute already cleared.

create table if not exists private.beta_lock_claims (
  profile_id uuid primary key,
  claimed_at timestamptz not null default now()
);

comment on table private.beta_lock_claims is
  'Permanent first-100 lifetime Beta lock-in ledger. One row per claimed spot. Rows are never deleted when a plan ends, an account is purged or deleted, or a payment is refunded or disputed.';

alter table private.beta_lock_claims enable row level security;

revoke all on table private.beta_lock_claims from public, anon, authenticated;

drop policy if exists beta_lock_claims_no_client on private.beta_lock_claims;
create policy beta_lock_claims_no_client
  on private.beta_lock_claims
  for all
  to anon, authenticated
  using (false)
  with check (false);

-- Live currently has 0 locked profiles. Backfill is still idempotent:
-- an already-claimed profile is not inserted twice.
insert into private.beta_lock_claims (profile_id)
select p.id
from public.profiles p
where p.beta_locked
on conflict (profile_id) do nothing;

comment on column public.profiles.beta_locked is
  'True when this member is locked to the Beta rate for life. The first 100 paid members, or a simultaneous burst up to 120, claim a permanent spot. Cancel does not clear it. The personal lock lasts through the 14 days grace after the plan ends, then is cleared. A full refund or dispute clears it immediately. Clearing the personal lock does not return the claimed spot to the pool.';

create or replace function public.beta_paid_count()
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_count integer;
begin
  perform private.billing_service_only();
  select count(*)::integer into v_count
  from private.beta_lock_claims;
  return coalesce(v_count, 0);
end;
$fn$;

comment on function public.beta_paid_count() is
  'Service role only. How many first-100 lifetime lock-in spots have been claimed. The count never decreases.';

create or replace function public.beta_pricing_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_count integer;
begin
  if private.is_admin() then
    select count(*)::integer into v_count
    from private.beta_lock_claims;
    return jsonb_build_object(
      'beta_enabled', public.beta_mode_enabled(),
      'locked_count', coalesce(v_count, 0),
      'lock_limit', 100
    );
  end if;
  return jsonb_build_object('beta_enabled', public.beta_mode_enabled());
end;
$fn$;

comment on function public.beta_pricing_status() is
  'Beta on/off for everyone. The claimed first-100 count is included only for an admin.';

-- Records a permanent claim and sets the personal lock when fewer than
-- 120 spots are claimed. An existing personal lock is left in place.
-- A profile that already claimed a spot does not consume another one.
-- After a refund, dispute, purge, or expired grace, the personal lock
-- stays off even if that profile already claimed a spot.
create or replace function public.lock_beta_if_room(p_profile uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_count integer;
  v_locked boolean;
  v_claimed boolean;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('beta-lock', 0));

  select p.beta_locked into v_locked
  from public.profiles p
  where p.id = p_profile
  for update;

  if not found then
    raise exception 'That account was not found.';
  end if;

  select exists (
    select 1
    from private.beta_lock_claims c
    where c.profile_id = p_profile
  ) into v_claimed;

  if v_locked is true then
    insert into private.beta_lock_claims (profile_id)
    values (p_profile)
    on conflict (profile_id) do nothing;
    return true;
  end if;

  -- Already claimed, but the personal lock is gone. Do not restore it
  -- and do not take a second spot.
  if v_claimed then
    return false;
  end if;

  select count(*)::integer into v_count
  from private.beta_lock_claims;

  if coalesce(v_count, 0) >= 120 then
    return false;
  end if;

  insert into private.beta_lock_claims (profile_id)
  values (p_profile)
  on conflict (profile_id) do nothing;

  update public.profiles
    set beta_locked = true
  where id = p_profile
    and beta_locked is distinct from true;

  return true;
end;
$fn$;

comment on function public.lock_beta_if_room(uuid) is
  'Service role only. Claims a permanent first-100 spot and sets beta_locked when fewer than 120 spots are claimed. A profile that is already locked stays locked. A profile that already claimed a spot does not consume another one.';

create or replace function public.mark_beta_paid(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile) then
    raise exception 'That account was not found.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('beta-lock', 0));

  insert into private.beta_lock_claims (profile_id)
  values (p_profile)
  on conflict (profile_id) do nothing;

  update public.profiles
    set beta_locked = true
  where id = p_profile
    and beta_locked is distinct from true;
end;
$fn$;

-- Clears the personal lifetime lock after a full refund or dispute.
-- The claimed spot stays in private.beta_lock_claims.
create or replace function public.clear_personal_beta_lock(p_profile uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_comp boolean;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;

  select p.complimentary into v_comp
  from public.profiles p
  where p.id = p_profile
  for update;

  if not found then
    raise exception 'That account was not found.';
  end if;
  if v_comp then
    return false;
  end if;

  update public.profiles
    set beta_locked = false
  where id = p_profile
    and beta_locked is distinct from false;

  return true;
end;
$fn$;

comment on function public.clear_personal_beta_lock(uuid) is
  'Service role only. Clears profiles.beta_locked after a full refund or dispute. Does not delete the permanent claimed spot. Complimentary accounts are left unchanged.';

-- Refunded or disputed subscription ids. A later grant, attach, or sync
-- for one of these ids must not restore paid access.
create table if not exists private.refunded_subscriptions (
  subscription_id text primary key,
  profile_id uuid not null,
  recorded_at timestamptz not null default now(),
  duplicate_cleanup boolean not null default false,
  refund_completed boolean not null default true,
  constraint refunded_subscriptions_id_check check (
    char_length(subscription_id) between 5 and 255
    and subscription_id ~ '^sub_[A-Za-z0-9]+$'
  )
);

alter table private.refunded_subscriptions
  add column if not exists duplicate_cleanup boolean not null default false;

alter table private.refunded_subscriptions
  add column if not exists refund_completed boolean not null default true;

comment on table private.refunded_subscriptions is
  'Stripe subscription ids ended by a full refund, dispute, or duplicate-cleanup refund. Rows stay so a delayed invoice or subscription event cannot restore that subscription. duplicate_cleanup marks a newer duplicate that was canceled while the kept plan stayed in place. refund_completed is false only while that duplicate refund is still unfinished.';

alter table private.refunded_subscriptions enable row level security;

revoke all on table private.refunded_subscriptions from public, anon, authenticated;

drop policy if exists refunded_subscriptions_no_client on private.refunded_subscriptions;
create policy refunded_subscriptions_no_client
  on private.refunded_subscriptions
  for all
  to anon, authenticated
  using (false)
  with check (false);

drop function if exists public.record_refunded_subscription(uuid, text);
drop function if exists public.record_refunded_subscription(uuid, text, boolean);

create or replace function public.record_refunded_subscription(
  p_profile uuid,
  p_subscription_id text,
  p_duplicate_cleanup boolean default false,
  p_refund_completed boolean default true
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_subscription text := nullif(btrim(coalesce(p_subscription_id, '')), '');
  v_duplicate boolean := coalesce(p_duplicate_cleanup, false);
  v_completed boolean := coalesce(p_refund_completed, true);
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;
  if v_subscription is null
     or v_subscription !~ '^sub_[A-Za-z0-9]+$'
     or char_length(v_subscription) > 255 then
    raise exception 'That subscription id is not valid.';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile) then
    raise exception 'That account was not found.';
  end if;

  insert into private.refunded_subscriptions (subscription_id, profile_id, duplicate_cleanup, refund_completed)
  values (v_subscription, p_profile, v_duplicate, v_completed)
  on conflict (subscription_id) do update
    set duplicate_cleanup = private.refunded_subscriptions.duplicate_cleanup or excluded.duplicate_cleanup,
        refund_completed = private.refunded_subscriptions.refund_completed or excluded.refund_completed;

  return true;
end;
$fn$;

comment on function public.record_refunded_subscription(uuid, text, boolean, boolean) is
  'Service role only. Records a subscription ended by a full refund, dispute, or duplicate-cleanup cancel. refund_completed stays false until a duplicate refund finishes.';

create or replace function public.subscription_is_refunded(p_subscription_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_subscription text := nullif(btrim(coalesce(p_subscription_id, '')), '');
begin
  perform private.billing_service_only();
  if v_subscription is null then
    return false;
  end if;
  return exists (
    select 1
    from private.refunded_subscriptions r
    where r.subscription_id = v_subscription
  );
end;
$fn$;

comment on function public.subscription_is_refunded(text) is
  'Service role only. True when this subscription id was ended by a full refund, dispute, or duplicate-cleanup refund.';

create or replace function public.subscription_is_duplicate_cleanup(p_subscription_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_subscription text := nullif(btrim(coalesce(p_subscription_id, '')), '');
begin
  perform private.billing_service_only();
  if v_subscription is null then
    return false;
  end if;
  return exists (
    select 1
    from private.refunded_subscriptions r
    where r.subscription_id = v_subscription
      and r.duplicate_cleanup
  );
end;
$fn$;

comment on function public.subscription_is_duplicate_cleanup(text) is
  'Service role only. True when this subscription id was refunded as a duplicate-cleanup cancel.';

create or replace function public.subscription_refund_state(p_subscription_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_subscription text := nullif(btrim(coalesce(p_subscription_id, '')), '');
  v_row private.refunded_subscriptions;
begin
  perform private.billing_service_only();
  if v_subscription is null then
    return jsonb_build_object(
      'recorded', false,
      'duplicate_cleanup', false,
      'refund_completed', false
    );
  end if;
  select * into v_row
  from private.refunded_subscriptions r
  where r.subscription_id = v_subscription;
  if not found then
    return jsonb_build_object(
      'recorded', false,
      'duplicate_cleanup', false,
      'refund_completed', false
    );
  end if;
  return jsonb_build_object(
    'recorded', true,
    'duplicate_cleanup', v_row.duplicate_cleanup,
    'refund_completed', v_row.refund_completed
  );
end;
$fn$;

comment on function public.subscription_refund_state(text) is
  'Service role only. Whether this subscription is recorded, whether it is a duplicate cleanup, and whether its refund finished.';

-- Same write as before. A refunded or disputed subscription id cannot
-- grant, attach, or sync paid access again.
create or replace function public.billing_write(
  p_profile uuid,
  p_action text,
  p_plan text default null,
  p_billing_status text default null,
  p_customer_id text default null,
  p_subscription_id text default null,
  p_period_end timestamptz default null,
  p_beta boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_subscription text := nullif(btrim(coalesce(p_subscription_id, '')), '');
  v_row public.profiles;
  v_result jsonb;
  v_lock_expired boolean := false;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;

  select * into v_row
  from public.profiles
  where id = p_profile
  for update;

  if not found then
    raise exception 'That account was not found.';
  end if;

  if v_action in ('grant', 'attach', 'sync')
     and v_subscription is not null
     and exists (
       select 1
       from private.refunded_subscriptions r
       where r.subscription_id = v_subscription
     ) then
    return jsonb_build_object(
      'applied', false,
      'duplicate', false,
      'refunded', true,
      'membership', v_row.membership,
      'billing_status', v_row.billing_status,
      'beta_locked', v_row.beta_locked,
      'stripe_subscription_id', v_row.stripe_subscription_id
    );
  end if;

  -- Captured before apply_stripe_membership clears plan_ended_at. A grant
  -- or sync that wipes the timestamp must not turn an expired lock back on.
  v_lock_expired := coalesce(v_row.beta_locked, false)
    and v_row.plan_ended_at is not null
    and v_row.plan_ended_at < now() - interval '14 days';

  if v_action in ('grant', 'attach', 'sync')
     and v_subscription is not null
     and v_row.stripe_subscription_id is not null
     and v_subscription is distinct from v_row.stripe_subscription_id
     and v_row.billing_status in ('active', 'trialing') then
    return jsonb_build_object(
      'applied', false,
      'duplicate', true,
      'kept_subscription_id', v_row.stripe_subscription_id,
      'incoming_subscription_id', v_subscription
    );
  end if;

  v_result := public.apply_stripe_membership(
    p_profile,
    v_action,
    p_plan,
    p_billing_status,
    p_customer_id,
    v_subscription,
    p_period_end,
    null
  );
  if v_lock_expired then
    update public.profiles
      set beta_locked = false
    where id = p_profile
      and beta_locked is distinct from false;
  end if;
  -- p_beta is the Checkout lock_eligible flag, not "this invoice used a Beta price".
  -- An expired lock is already false, so this can set it only when the new
  -- payment is eligible and the locked count is still under 120.
  if v_action = 'grant' and p_beta is true then
    perform public.lock_beta_if_room(p_profile);
  end if;
  return v_result || jsonb_build_object('duplicate', false, 'refunded', false);
end;
$fn$;

revoke all on function public.beta_paid_count() from public, anon, authenticated;
revoke all on function public.beta_pricing_status() from public;
revoke all on function public.lock_beta_if_room(uuid) from public, anon, authenticated;
revoke all on function public.mark_beta_paid(uuid) from public, anon, authenticated;
revoke all on function public.clear_personal_beta_lock(uuid) from public, anon, authenticated;
revoke all on function public.record_refunded_subscription(uuid, text, boolean, boolean) from public, anon, authenticated;
revoke all on function public.subscription_is_refunded(text) from public, anon, authenticated;
revoke all on function public.subscription_is_duplicate_cleanup(text) from public, anon, authenticated;
revoke all on function public.subscription_refund_state(text) from public, anon, authenticated;
revoke all on function public.billing_write(uuid, text, text, text, text, text, timestamp with time zone, boolean) from public, anon, authenticated;

grant execute on function public.beta_pricing_status() to anon, authenticated;

do $service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.beta_paid_count() to service_role;
    grant execute on function public.beta_pricing_status() to service_role;
    grant execute on function public.lock_beta_if_room(uuid) to service_role;
    grant execute on function public.mark_beta_paid(uuid) to service_role;
    grant execute on function public.clear_personal_beta_lock(uuid) to service_role;
    grant execute on function public.record_refunded_subscription(uuid, text, boolean, boolean) to service_role;
    grant execute on function public.subscription_is_refunded(text) to service_role;
    grant execute on function public.subscription_is_duplicate_cleanup(text) to service_role;
    grant execute on function public.subscription_refund_state(text) to service_role;
    grant execute on function public.billing_write(uuid, text, text, text, text, text, timestamp with time zone, boolean) to service_role;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.lock_beta_if_room(uuid) from anon;
    revoke all on function public.mark_beta_paid(uuid) from anon;
    revoke all on function public.clear_personal_beta_lock(uuid) from anon;
    revoke all on function public.record_refunded_subscription(uuid, text, boolean, boolean) from anon;
    revoke all on function public.subscription_is_refunded(text) from anon;
    revoke all on function public.subscription_is_duplicate_cleanup(text) from anon;
    revoke all on function public.subscription_refund_state(text) from anon;
    revoke all on table private.beta_lock_claims from anon;
    revoke all on table private.refunded_subscriptions from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.lock_beta_if_room(uuid) from authenticated;
    revoke all on function public.mark_beta_paid(uuid) from authenticated;
    revoke all on function public.clear_personal_beta_lock(uuid) from authenticated;
    revoke all on function public.record_refunded_subscription(uuid, text, boolean, boolean) from authenticated;
    revoke all on function public.subscription_is_refunded(text) from authenticated;
    revoke all on function public.subscription_is_duplicate_cleanup(text) from authenticated;
    revoke all on function public.subscription_refund_state(text) from authenticated;
    revoke all on table private.beta_lock_claims from authenticated;
    revoke all on table private.refunded_subscriptions from authenticated;
  end if;
end
$service$;

notify pgrst, 'reload schema';

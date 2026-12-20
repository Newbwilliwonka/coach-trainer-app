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

revoke all on function public.beta_paid_count() from public, anon, authenticated;
revoke all on function public.beta_pricing_status() from public;
revoke all on function public.lock_beta_if_room(uuid) from public, anon, authenticated;
revoke all on function public.mark_beta_paid(uuid) from public, anon, authenticated;
revoke all on function public.clear_personal_beta_lock(uuid) from public, anon, authenticated;

grant execute on function public.beta_pricing_status() to anon, authenticated;

do $service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.beta_paid_count() to service_role;
    grant execute on function public.beta_pricing_status() to service_role;
    grant execute on function public.lock_beta_if_room(uuid) to service_role;
    grant execute on function public.mark_beta_paid(uuid) to service_role;
    grant execute on function public.clear_personal_beta_lock(uuid) to service_role;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.lock_beta_if_room(uuid) from anon;
    revoke all on function public.mark_beta_paid(uuid) from anon;
    revoke all on function public.clear_personal_beta_lock(uuid) from anon;
    revoke all on table private.beta_lock_claims from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.lock_beta_if_room(uuid) from authenticated;
    revoke all on function public.mark_beta_paid(uuid) from authenticated;
    revoke all on function public.clear_personal_beta_lock(uuid) from authenticated;
    revoke all on table private.beta_lock_claims from authenticated;
  end if;
end
$service$;

notify pgrst, 'reload schema';

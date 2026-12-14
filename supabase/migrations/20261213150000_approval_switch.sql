-- Approval switch, a private test discount, and the first-100 rule for $0 checkouts.
-- Apply once in the Supabase SQL editor AFTER 20261213120000_fix_invite_norm_whitespace.sql:
--   Dashboard → SQL → New query → paste this file → Run.
-- Safe to run again. Do not apply until William says so.
--
-- The switch: public.app_settings.approval_removed. It starts OFF (false).
-- While it is OFF nothing changes: access_approved still decides access,
-- invites still use public.invite_role, and the admin approval list and
-- access_set work as before.
--
-- Turning it ON (William's okay first):
--   update public.app_settings set approval_removed = true where id = 1;
-- or, signed in as the admin, public.set_approval_removed(true).
-- Turning it OFF again puts the old approval gate straight back.
--
-- With the switch ON:
--   * Nobody's access depends on profiles.access_approved.
--   * Full access (private.is_approved, so every policy and function that
--     already calls it) = the admin, OR complimentary, OR an active paid
--     plan (Enthusiast, Trainer or Master Trainer with billing_status
--     active and a Stripe subscription), OR a Free Client. Free Client can
--     only be set by a valid invite, and with the switch ON only a paying
--     Trainer or Master Trainer, or a complimentary account, can invite.
--   * Anyone else signed in can still read and edit their own profile and
--     check out, so they can pay.
--   * Only a paying Trainer or Master Trainer (active Stripe plan at that
--     tier), or a complimentary account, can create or honor an invite.
--     A plan picked at sign-up (intended_plan) and not paid no longer counts.
--     Caps (Trainer 15, Master Trainer 30) and 24-hour codes are unchanged.
--   * admin_access_accounts and access_set refuse calls. The column and the
--     functions stay so the switch can go back OFF. Deleting them is a later
--     cleanup, after the switch has been ON safely.
--
-- A person who picked Enthusiast and has not paid gets no access. If they
-- are linked to a trainer who can invite, public.join_as_free_client() turns
-- them into a Free Client in one tap (switch ON only). Anyone picking Trainer
-- or Master Trainer must pay.
--
-- Test discount: private.billing_test_discounts holds the one allowlisted
-- test account and the Stripe coupon id it may use. It starts empty, so no
-- one gets a discount. Only the checkout function (service role) reads it
-- through public.billing_test_coupon. There is no public promo-code box.
--
-- First-100 lock: a checkout with the test discount is never lock eligible,
-- and the webhook skips lock_beta_if_room when the paid invoice total is 0.
-- Those two changes are in the Edge Function code, not in this file.
--
-- This file does not call Stripe and does not charge anyone.

alter table public.app_settings
  add column if not exists approval_removed boolean not null default false;

comment on column public.app_settings.approval_removed is
  'False (default): admin approval (profiles.access_approved) decides access. True: approval is removed. Access comes from an active paid plan, complimentary, or Free Client by a valid invite.';

-- Signed-in people and visitors read the switch through public.approval_removed().
-- Only beta_enabled has column grants for the API roles. Keep it that way.
revoke update (approval_removed) on table public.app_settings from public, anon, authenticated;

create or replace function private.approval_removed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(
    (select s.approval_removed from public.app_settings s where s.id = 1),
    false
  );
$fn$;

revoke all on function private.approval_removed() from public, anon;
grant execute on function private.approval_removed() to authenticated;

create or replace function public.approval_removed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select private.approval_removed();
$fn$;

comment on function public.approval_removed() is
  'True once admin approval is removed. Readable by anyone. Starts false.';

revoke all on function public.approval_removed() from public;
grant execute on function public.approval_removed() to anon, authenticated, service_role;

create or replace function public.set_approval_removed(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Only the admin can change approval.';
  end if;
  if p_on is null then
    raise exception 'Choose on or off.';
  end if;
  insert into public.app_settings (id, approval_removed)
  values (1, p_on)
  on conflict (id) do update
    set approval_removed = excluded.approval_removed;
  return p_on;
end;
$fn$;

comment on function public.set_approval_removed(boolean) is
  'Admin-only write of app_settings.approval_removed. Calls private.is_admin().';

revoke all on function public.set_approval_removed(boolean) from public, anon;
grant execute on function public.set_approval_removed(boolean) to authenticated;

-- A plan that is paid right now: a paid tier, billing active, and a Stripe
-- subscription on the profile. Complimentary is checked separately.
create or replace function private.paid_plan_active(p public.profiles)
returns boolean
language sql
stable
set search_path = ''
as $fn$
  select coalesce(
    p.membership in ('enthusiast', 'trainer', 'master_trainer')
    and p.billing_status = 'active'
    and p.stripe_subscription_id is not null,
    false
  );
$fn$;

revoke all on function private.paid_plan_active(public.profiles) from public, anon;
grant execute on function private.paid_plan_active(public.profiles) to authenticated;

-- The invite role that counts right now. Switch OFF: public.invite_role,
-- unchanged. Switch ON: a complimentary account keeps today's role, and
-- anyone else needs an active paid Trainer or Master Trainer plan.
create or replace function private.invite_role_now(p public.profiles)
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  select case
    when not private.approval_removed() then public.invite_role(p)
    -- A complimentary account can invite whoever it wants. With no Trainer or
    -- Master Trainer tier to take a cap from, it gets the Master Trainer cap (30).
    when coalesce(p.complimentary, false) then coalesce(public.invite_role(p), 'master_trainer')
    when p.membership in ('trainer', 'master_trainer')
         and private.paid_plan_active(p) then p.membership
    else null
  end;
$fn$;

revoke all on function private.invite_role_now(public.profiles) from public, anon;
grant execute on function private.invite_role_now(public.profiles) to authenticated;

-- Full access once approval is removed.
create or replace function private.has_full_access(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(
    uid is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = uid
        and (
          coalesce(p.complimentary, false)
          or private.paid_plan_active(p)
          or p.membership = 'free_client'
        )
    ),
    false
  );
$fn$;

revoke all on function private.has_full_access(uuid) from public, anon;
grant execute on function private.has_full_access(uuid) to authenticated;

-- Same helper every policy and function already calls. Switch OFF: the
-- original rule. Switch ON: access_approved is not read.
create or replace function private.is_approved(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(
    uid is not null
    and (
      exists (
        select 1
        from auth.users u
        join public.admins a on a.email = lower(u.email)
        where u.id = uid
      )
      or case
        when private.approval_removed() then private.has_full_access(uid)
        else exists (
          select 1
          from public.profiles p
          where p.id = uid
            and p.access_approved
        )
      end
    ),
    false
  );
$fn$;

-- True when this person picked Enthusiast (or nothing), has not paid, and is
-- linked to a trainer who can invite right now. Only then may they join as a
-- Free Client with one tap. A picked Trainer or Master Trainer never can.
create or replace function private.can_join_free_client(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(
    private.approval_removed()
    and exists (
      select 1
      from public.profiles me
      where me.id = uid
        and me.membership = 'none'
        and public.invite_role(me) is null
    )
    and exists (
      select 1
      from public.trainer_clients c
      join public.profiles t on t.id = c.trainer_id
      where c.client_id = uid
        and c.ended_at is null
        and private.invite_role_now(t) is not null
    ),
    false
  );
$fn$;

revoke all on function private.can_join_free_client(uuid) from public, anon;
grant execute on function private.can_join_free_client(uuid) to authenticated;

-- The signed-in person's own access, for the app's gate.
create or replace function public.account_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select jsonb_build_object(
    'approval_removed', private.approval_removed(),
    'full_access', private.is_approved((select auth.uid())),
    'can_join_free_client', private.can_join_free_client((select auth.uid()))
  );
$fn$;

revoke all on function public.account_access() from public, anon;
grant execute on function public.account_access() to authenticated;

-- The same answer for an Edge Function that acts for one person.
create or replace function public.access_allowed(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  perform private.billing_service_only();
  return jsonb_build_object(
    'approval_removed', private.approval_removed(),
    'allowed', private.is_approved(p_user)
  );
end;
$fn$;

revoke all on function public.access_allowed(uuid) from public, anon, authenticated;
do $grant$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.access_allowed(uuid) to service_role;
    grant execute on function public.approval_removed() to service_role;
  end if;
end
$grant$;

-- The admin approval list and approve/unapprove refuse calls once approval
-- is removed. Both still work while the switch is OFF.
create or replace function public.access_set(p_user uuid, p_approved boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can change access.';
  end if;
  if private.approval_removed() then
    raise exception 'Approval was removed. Accounts no longer need approval.';
  end if;
  if p_user is null or p_approved is null then
    raise exception 'Choose an account.';
  end if;
  update public.profiles
    set access_approved = p_approved
    where id = p_user;
  if not found then
    raise exception 'That account was not found.';
  end if;
end;
$fn$;

create or replace function public.admin_access_accounts()
returns table(id uuid, display_name text, email text, approved boolean, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_column
begin
  if not private.is_admin() then
    raise exception 'not authorized';
  end if;
  if private.approval_removed() then
    raise exception 'Approval was removed. Accounts no longer need approval.';
  end if;
  return query
  select
    p.id,
    nullif(pg_catalog.btrim(p.display_name), ''),
    u.email::text,
    private.is_approved(p.id),
    p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id;
end;
$fn$;

revoke all on function public.admin_access_accounts() from public, anon;
grant execute on function public.admin_access_accounts() to authenticated;

-- Invite creation. Same checks, caps and 24-hour code as before. The role
-- now comes from private.invite_role_now, which is public.invite_role while
-- the switch is OFF.
create or replace function public.invite_create()
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  me public.profiles;
  role text;
  cap int;
  used int;
  fresh text;
  guard int := 0;
  created public.invites;
begin
  -- With approval removed, the role check below is the whole rule.
  if not private.approval_removed() and not private.is_approved((select auth.uid())) then
    raise exception 'Your account is waiting for approval.';
  end if;
  if uid is null then raise exception 'Sign in first.'; end if;
  select * into me from public.profiles where id = uid;
  if not found then raise exception 'Sign in first.'; end if;
  role := private.invite_role_now(me);
  cap := public.invite_cap(role);
  if cap = 0 then raise exception 'Only a Trainer or Master Trainer can create invites.'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select
    (select count(*) from public.trainer_clients where trainer_id = uid and ended_at is null) +
    (select count(*) from public.invites where trainer_id = uid and used_at is null and canceled_at is null and expires_at > now())
    into used;
  if used >= cap then raise exception 'No invite slots left.'; end if;
  loop
    fresh := public.invite_make_code();
    exit when not exists (select 1 from public.invites where code = fresh);
    guard := guard + 1;
    if guard > 20 then raise exception 'Could not create an invite code.'; end if;
  end loop;
  insert into public.invites (trainer_id, code, expires_at)
  values (uid, fresh, now() + interval '24 hours')
  returning * into created;
  return jsonb_build_object('code', created.code, 'expires_at', created.expires_at);
end;
$fn$;

-- Checkout hold: with approval removed, anyone signed in can check out.
CREATE OR REPLACE FUNCTION public.beta_reservation_hold(p_profile uuid, p_plan text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan text := lower(btrim(coalesce(p_plan, '')));
  v_locked boolean;
  v_count integer;
  v_limit integer;
  v_holds integer;
  v_id uuid;
  v_expires timestamptz;
  v_existing_plan text;
begin
  perform private.billing_service_only();
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;
  if v_plan not in ('enthusiast', 'trainer', 'master_trainer') then
    raise exception 'Choose Enthusiast, Trainer, or Master Trainer.';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile) then
    raise exception 'That account was not found.';
  end if;
  -- With approval removed, anyone signed in can check out and pay.
  if not private.approval_removed() and not private.is_approved(p_profile) then
    raise exception 'Checkout opens after an admin approves the account.';
  end if;

  -- One lock for the whole counter. Hold, confirm, and release take this
  -- row first so two checkouts cannot both pass the "under 100" check.
  select s.confirmed_count, s.cohort_limit
    into v_count, v_limit
  from public.beta_cohort_state s
  where s.id
  for update;

  update public.beta_reservations
    set status = 'released',
        released_at = now()
    where status = 'held'
      and expires_at <= now();

  select p.beta_locked into v_locked
  from public.profiles p
  where p.id = p_profile;

  if v_locked then
    return jsonb_build_object(
      'cohort', 'beta',
      'reservation_id', null,
      'beta_locked', true
    );
  end if;

  select r.id, r.expires_at, r.plan
    into v_id, v_expires, v_existing_plan
  from public.beta_reservations r
  where r.profile_id = p_profile
    and r.status = 'held'
    and r.expires_at > now()
  for update;

  if v_id is not null then
    if v_existing_plan is distinct from v_plan then
      update public.beta_reservations
        set plan = v_plan
        where id = v_id;
    end if;
    return jsonb_build_object(
      'cohort', 'beta',
      'reservation_id', v_id,
      'beta_locked', false,
      'expires_at', v_expires
    );
  end if;

  select count(*) into v_holds
  from public.beta_reservations r
  where r.status = 'held'
    and r.expires_at > now();

  if v_count + v_holds >= v_limit then
    return jsonb_build_object(
      'cohort', 'standard',
      'reservation_id', null,
      'beta_locked', false
    );
  end if;

  insert into public.beta_reservations (profile_id, plan, status, expires_at)
  values (p_profile, v_plan, 'held', now() + interval '30 minutes')
  returning id, expires_at into v_id, v_expires;

  return jsonb_build_object(
    'cohort', 'beta',
    'reservation_id', v_id,
    'beta_locked', false,
    'expires_at', v_expires
  );
end;
$function$;

-- Invite attach: the inviter must be able to invite right now.
CREATE OR REPLACE FUNCTION public.invite_attach(p_user uuid, p_code text, p_share boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me public.profiles;
  inv public.invites;
  trainer public.profiles;
  norm text;
  existing uuid;
  active_clients int;
  cap int;
  enthusiast boolean;
  invite_found boolean := false;
  generic text := 'That invite could not be used.';
begin
  if p_user is null then raise exception 'Sign in first.' using hint = 'invite_sign_in'; end if;
  select * into me from public.profiles where id = p_user;
  if not found then raise exception 'Sign in first.' using hint = 'invite_sign_in'; end if;
  norm := public.invite_norm(p_code);
  if norm !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$' then
    raise exception '%', generic using hint = 'invite_invalid';
  end if;
  select * into inv from public.invites where code = norm for update;
  invite_found := found;
  if invite_found and inv.used_by = p_user and exists (
    select 1 from public.trainer_clients c
    where c.client_id = p_user
      and c.trainer_id = inv.trainer_id
      and c.ended_at is null
  ) then
    enthusiast := coalesce(me.membership, '') = 'enthusiast'
      or coalesce(me.intended_plan, '') = 'enthusiast';
    if enthusiast then
      return jsonb_build_object(
        'message', 'You are connected. Your Enthusiast plan is unchanged.',
        'trainer_id', inv.trainer_id,
        'membership', me.membership
      );
    end if;
    return jsonb_build_object(
      'message', 'You are connected as a Free Client.',
      'trainer_id', inv.trainer_id,
      'membership', me.membership
    );
  end if;
  if public.invite_role(me) is not null then
    raise exception 'A Trainer or Master Trainer cannot join as a client.' using hint = 'invite_trainer';
  end if;
  select id into existing from public.trainer_clients
    where client_id = p_user and ended_at is null limit 1;
  if existing is not null then
    raise exception 'You are already connected to a trainer. End that connection before using a new invite.' using hint = 'invite_connected';
  end if;
  if not invite_found then
    raise exception '%', generic using hint = 'invite_invalid';
  end if;
  if inv.canceled_at is not null then

    raise exception '%', generic using hint = 'invite_canceled';
  end if;
  if inv.used_at is not null then
    raise exception '%', generic using hint = 'invite_used';
  end if;
  if inv.expires_at <= now() then
    raise exception '%', generic using hint = 'invite_expired';
  end if;
  perform pg_advisory_xact_lock(hashtext(inv.trainer_id::text));
  select * into trainer from public.profiles where id = inv.trainer_id;
  -- private.invite_role_now is today's invite_role while the approval switch
  -- is off. With it on, only a paying Trainer or Master Trainer, or a
  -- complimentary account, has a role here. Anyone else gets cap 0, which
  -- is the same invite_full answer an inviter with no role gets today.
  cap := public.invite_cap(private.invite_role_now(trainer));
  select count(*) into active_clients from public.trainer_clients
    where trainer_id = inv.trainer_id and ended_at is null;
  if active_clients >= cap then
    raise exception '%', generic using hint = 'invite_full';
  end if;
  enthusiast := coalesce(me.membership, '') = 'enthusiast'
    or coalesce(me.intended_plan, '') = 'enthusiast';
  if not enthusiast and me.membership is distinct from 'free_client' then
    perform set_config('app.invite_redeem', 'on', true);
    update public.profiles set membership = 'free_client' where id = p_user;
    me.membership := 'free_client';
  end if;
  if enthusiast then
    update public.profiles
      set share_with_trainer = case when p_share is null then true else p_share end
      where id = p_user;
  end if;
  update public.invites set used_at = now(), used_by = p_user where id = inv.id;
  insert into public.trainer_clients (trainer_id, client_id) values (inv.trainer_id, p_user);
  perform set_config('app.temp_convert', 'on', true);
  update public.trainer_temp_links
    set converted_at = now()
    where trainer_id = inv.trainer_id
      and client_id = p_user
      and ended_at is null
      and converted_at is null;
  perform set_config('app.temp_convert', 'off', true);
  perform set_config('app.request_close', 'on', true);
  update public.trainer_requests
    set status = 'closed'
    where trainer_id = inv.trainer_id
      and client_id = p_user
      and status = 'open';
  perform set_config('app.request_close', 'off', true);
  if enthusiast then
    return jsonb_build_object(
      'message', 'You are connected. Your Enthusiast plan is unchanged.',
      'trainer_id', inv.trainer_id,
      'membership', me.membership
    );
  end if;
  return jsonb_build_object(
    'message', 'You are connected as a Free Client.',
    'trainer_id', inv.trainer_id,
    'membership', me.membership
  );
end;
$function$;

-- The invite roster (what the Account page shows a person who can invite)
-- follows the same role rule as invite_create. Switch OFF: unchanged.
CREATE OR REPLACE FUNCTION public.invite_roster()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid uuid := auth.uid();
  me public.profiles;
  role text;
  cap int;
  client_count int;
  open_count int;
begin
  if not private.is_approved((select auth.uid())) then
    raise exception 'Your account is waiting for approval.';
  end if;

  if uid is null then raise exception 'Sign in first.'; end if;
  select * into me from public.profiles where id = uid;
  if not found then raise exception 'Sign in first.'; end if;
  role := private.invite_role_now(me);
  if role is null then return jsonb_build_object('role', null); end if;
  cap := public.invite_cap(role);
  select count(*) into client_count from public.trainer_clients where trainer_id = uid and ended_at is null;
  select count(*) into open_count from public.invites
    where trainer_id = uid and used_at is null and canceled_at is null and expires_at > now();
  return jsonb_build_object(
    'role', role,
    'cap', cap,
    'clientCount', client_count,
    'canCreate', (client_count + open_count) < cap,
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.client_id,
        'name', private.shown_name(
          p.display_name,
          case
            when p.membership = 'enthusiast' or p.intended_plan = 'enthusiast' then 'Enthusiast'
            else 'Client'
          end
        ),
        'avatarPath', p.avatar_path,
        'membership', p.membership,
        'plan', case when p.membership = 'enthusiast' or p.intended_plan = 'enthusiast' then 'Enthusiast' else 'Free Client' end
      ) order by private.shown_name(
        p.display_name,
        case
          when p.membership = 'enthusiast' or p.intended_plan = 'enthusiast' then 'Enthusiast'
          else 'Client'
        end
      ))
      from public.trainer_clients c
      join public.profiles p on p.id = c.client_id
      where c.trainer_id = uid and c.ended_at is null
    ), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('code', i.code, 'expiresAt', i.expires_at) order by i.expires_at)
      from public.invites i
      where i.trainer_id = uid and i.used_at is null and i.canceled_at is null and i.expires_at > now()
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.invite_roster() from public, anon;
grant execute on function public.invite_roster() to authenticated;

-- One tap from "picked Enthusiast, not paid, linked to a trainer" to Free
-- Client. Only with the switch ON. The person must be signed in, have no
-- plan, not have picked Trainer or Master Trainer, and be linked to a trainer
-- who can invite right now. It changes nothing else.
create or replace function public.join_as_free_client()
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  uid uuid := auth.uid();
  me public.profiles;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not private.approval_removed() then
    raise exception 'That is not available yet.';
  end if;
  select * into me from public.profiles where id = uid for update;
  if not found then raise exception 'Sign in first.'; end if;
  if me.membership = 'free_client' then
    return jsonb_build_object('membership', 'free_client', 'message', 'You are a Free Client.');
  end if;
  if me.membership is distinct from 'none' then
    raise exception 'That is not available for your plan.';
  end if;
  if public.invite_role(me) is not null then
    raise exception 'A Trainer or Master Trainer cannot join as a client.';
  end if;
  if not private.can_join_free_client(uid) then
    raise exception 'A Free Client needs an invite from their trainer.';
  end if;
  perform set_config('app.invite_redeem', 'on', true);
  update public.profiles
    set membership = 'free_client',
        intended_plan = null
    where id = uid;
  perform set_config('app.invite_redeem', 'off', true);
  return jsonb_build_object('membership', 'free_client', 'message', 'You are connected as a Free Client.');
end;
$fn$;

revoke all on function public.join_as_free_client() from public, anon;
grant execute on function public.join_as_free_client() to authenticated;

-- Private test discount allowlist. Starts empty. One row per test account.
-- coupon_id is a Stripe coupon id in the same mode (test or live) as the key.
create table if not exists private.billing_test_discounts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  coupon_id text not null,
  note text,
  created_at timestamptz not null default now(),
  constraint billing_test_discounts_coupon_ok
    check (coupon_id ~ '^[A-Za-z0-9_-]{1,200}$')
);

comment on table private.billing_test_discounts is
  'Allowlisted test accounts and the Stripe coupon each one may use at checkout. Empty by default. Not readable by the API roles.';

revoke all on table private.billing_test_discounts from public, anon, authenticated;

create or replace function public.billing_test_coupon(p_profile uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_coupon text;
begin
  perform private.billing_service_only();
  if p_profile is null then
    return null;
  end if;
  select d.coupon_id into v_coupon
  from private.billing_test_discounts d
  where d.user_id = p_profile;
  return v_coupon;
end;
$fn$;

comment on function public.billing_test_coupon(uuid) is
  'Service role only. The Stripe coupon id for an allowlisted test account, or null.';

revoke all on function public.billing_test_coupon(uuid) from public, anon, authenticated;
do $grant$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.billing_test_coupon(uuid) to service_role;
  end if;
end
$grant$;

-- Create account checks the invite code before any account exists (R327).
-- Callable signed out. It returns only a short word, never any trainer or invite details.
-- Words: ok, notFound, used, canceled, expired, cap. It changes nothing.
create or replace function public.invite_check(p_code text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_norm text;
  v_inv public.invites;
  v_trainer public.profiles;
  v_active int;
begin
  v_norm := public.invite_norm(p_code);
  if v_norm is null or v_norm !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$' then
    return 'notFound';
  end if;
  select * into v_inv from public.invites where code = v_norm;
  if not found then return 'notFound'; end if;
  if v_inv.canceled_at is not null then return 'canceled'; end if;
  if v_inv.used_at is not null then return 'used'; end if;
  if v_inv.expires_at <= now() then return 'expired'; end if;
  select * into v_trainer from public.profiles where id = v_inv.trainer_id;
  select count(*) into v_active from public.trainer_clients
    where trainer_id = v_inv.trainer_id and ended_at is null;
  if v_active >= public.invite_cap(private.invite_role_now(v_trainer)) then return 'cap'; end if;
  return 'ok';
end;
$fn$;

comment on function public.invite_check(text) is
  'Read-only check used by Create account. Returns ok, notFound, used, canceled, expired, or cap.';

revoke all on function public.invite_check(text) from public;
grant execute on function public.invite_check(text) to anon, authenticated;

notify pgrst, 'reload schema';

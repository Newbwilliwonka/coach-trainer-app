-- Phase 1 (Core): remove approval_removed / access_approved switch from core gating functions
-- Keeps exact function signatures & return shapes for zero-downtime transition before Phase 2.

CREATE OR REPLACE FUNCTION private.is_approved(uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    uid is not null
    and (
      exists (
        select 1
        from auth.users u
        join public.admins a on a.email = lower(u.email)
        where u.id = uid
      )
      or (
        not private.is_banned(uid)
        and private.has_full_access(uid)
      )
    ),
    false
  );
$function$;

CREATE OR REPLACE FUNCTION private.invite_role_now(p public.profiles)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    -- A complimentary account can invite whoever it wants. With no Trainer or
    -- Master Trainer tier to take a cap from, it gets the Master Trainer cap (30).
    when coalesce(p.complimentary, false) then coalesce(public.invite_role(p), 'master_trainer')
    when p.membership in ('trainer', 'master_trainer')
         and private.paid_plan_active(p) then p.membership
    else null
  end;
$function$;

CREATE OR REPLACE FUNCTION private.can_join_free_client(uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    exists (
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
$function$;

CREATE OR REPLACE FUNCTION public.join_as_free_client()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid uuid := auth.uid();
  me public.profiles;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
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
$function$;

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

CREATE OR REPLACE FUNCTION public.invite_create()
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
  used int;
  fresh text;
  guard int := 0;
  created public.invites;
begin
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
$function$;

CREATE OR REPLACE FUNCTION public.account_access()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'approval_removed', true,
    'full_access', private.is_approved((select auth.uid())),
    'can_join_free_client', private.can_join_free_client((select auth.uid()))
  );
$function$;

CREATE OR REPLACE FUNCTION public.access_allowed(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.billing_service_only();
  return jsonb_build_object(
    'approval_removed', true,
    'allowed', private.is_approved(p_user)
  );
end;
$function$;

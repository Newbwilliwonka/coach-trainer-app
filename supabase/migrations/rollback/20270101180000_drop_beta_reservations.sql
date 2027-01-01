-- Rollback for Nightly #10: restore the Beta reservation tables and functions.
-- Recreates both tables with indexes, RLS, deny policies, and grants from
-- 20261125200000_stripe_billing.sql, the five reservation functions from their
-- latest live definitions, and the live apply_stripe_membership and
-- purge_ended_account bodies. Apply only with William's okay.

create table if not exists public.beta_cohort_state (
  id boolean primary key default true,
  confirmed_count integer not null default 0,
  cohort_limit integer not null default 100,
  constraint beta_cohort_state_one check (id),
  constraint beta_cohort_state_limit check (cohort_limit = 100),
  constraint beta_cohort_state_count check (
    confirmed_count >= 0 and confirmed_count <= cohort_limit
  )
);

comment on table public.beta_cohort_state is
  'Single row. How many of the first 100 Beta memberships are confirmed. Clients cannot read or write it.';

insert into public.beta_cohort_state (id, confirmed_count, cohort_limit)
values (true, 0, 100)
on conflict (id) do nothing;

create table if not exists public.beta_reservations (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  checkout_session_id text,
  plan text not null,
  status text not null default 'held',
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  released_at timestamptz,
  constraint beta_reservations_status_check check (status in ('held', 'confirmed', 'released')),
  constraint beta_reservations_plan_check check (plan in ('enthusiast', 'trainer', 'master_trainer')),
  constraint beta_reservations_session_check check (
    checkout_session_id is null
    or (
      char_length(checkout_session_id) between 5 and 255
      and checkout_session_id ~ '^cs_[A-Za-z0-9_]+$'
    )
  )
);

comment on table public.beta_reservations is
  'Beta checkout holds. held, confirmed, or released. Clients cannot read or write it.';

create index if not exists beta_reservations_profile_idx
  on public.beta_reservations (profile_id);

create unique index if not exists beta_reservations_one_hold
  on public.beta_reservations (profile_id)
  where status = 'held';

create unique index if not exists beta_reservations_session_uidx
  on public.beta_reservations (checkout_session_id)
  where checkout_session_id is not null;

create index if not exists beta_reservations_held_expires_idx
  on public.beta_reservations (expires_at)
  where status = 'held';

alter table public.beta_cohort_state enable row level security;
alter table public.beta_reservations enable row level security;

revoke all on table public.beta_cohort_state from public, anon, authenticated;
revoke all on table public.beta_reservations from public, anon, authenticated;

drop policy if exists beta_cohort_state_no_client on public.beta_cohort_state;
create policy beta_cohort_state_no_client
  on public.beta_cohort_state
  for all
  to anon, authenticated
  using (false)
  with check (false);

drop policy if exists beta_reservations_no_client on public.beta_reservations;
create policy beta_reservations_no_client
  on public.beta_reservations
  for all
  to anon, authenticated
  using (false)
  with check (false);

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

CREATE OR REPLACE FUNCTION public.beta_reservation_attach(p_reservation uuid, p_checkout_session_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session text := nullif(btrim(coalesce(p_checkout_session_id, '')), '');
  v_current text;
  v_status text;
begin
  perform private.billing_service_only();
  if p_reservation is null then
    raise exception 'That Beta reservation was not found.';
  end if;
  if v_session is null
     or v_session !~ '^cs_[A-Za-z0-9_]+$'
     or char_length(v_session) > 255 then
    raise exception 'That checkout session id is not valid.';
  end if;

  perform 1
  from public.beta_cohort_state s
  where s.id
  for update;

  select r.status, r.checkout_session_id
    into v_status, v_current
  from public.beta_reservations r
  where r.id = p_reservation
  for update;

  if not found or v_status is distinct from 'held' then
    raise exception 'That Beta reservation is not open.';
  end if;
  if v_current is not null and v_current is distinct from v_session then
    raise exception 'That Beta reservation already has a checkout.';
  end if;

  update public.beta_reservations
    set checkout_session_id = v_session
    where id = p_reservation;
end;
$function$;

CREATE OR REPLACE FUNCTION public.beta_reservation_confirm(p_profile uuid, p_checkout_session_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session text := nullif(btrim(coalesce(p_checkout_session_id, '')), '');
  v_locked boolean;
  v_id uuid;
  v_status text;
  v_count integer;
begin
  perform private.billing_service_only();
  -- The membership trigger allows a billing write when no one is signed in
  -- on this statement. The caller check above already ran.
  perform set_config('request.jwt.claim.sub', '', true);
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;
  if v_session is not null
     and (v_session !~ '^cs_[A-Za-z0-9_]+$' or char_length(v_session) > 255) then
    raise exception 'That checkout session id is not valid.';
  end if;

  select p.beta_locked into v_locked
  from public.profiles p
  where p.id = p_profile
  for update;

  if not found then
    raise exception 'That account was not found.';
  end if;

  perform 1
  from public.beta_cohort_state s
  where s.id
  for update;

  -- A session id wins when it is already stored. A hold that does not
  -- have a session yet still belongs to this profile. A held row that
  -- already points at a different checkout is left alone.
  select r.id, r.status
    into v_id, v_status
  from public.beta_reservations r
  where r.profile_id = p_profile
    and (
      (
        v_session is not null
        and r.checkout_session_id = v_session
        and r.status in ('held', 'confirmed')
      )
      or (
        r.status = 'held'
        and (
          v_session is null
          or r.checkout_session_id is null
        )
      )
    )
  order by
    case
      when v_session is not null and r.checkout_session_id = v_session then 0
      else 1
    end,
    r.created_at desc
  limit 1
  for update;

  if v_id is not null and v_status = 'confirmed' then
    if not v_locked then
      update public.profiles
        set beta_locked = true
        where id = p_profile;
      v_locked := true;
    end if;
    return jsonb_build_object(
      'beta_locked', v_locked,
      'counted', false,
      'reservation_status', 'confirmed'
    );
  end if;

  if v_locked and v_id is null then
    return jsonb_build_object(
      'beta_locked', true,
      'counted', false,
      'reservation_status', 'already_locked'
    );
  end if;

  if v_id is null then
    return jsonb_build_object(
      'beta_locked', false,
      'counted', false,
      'reservation_status', 'none'
    );
  end if;

  if v_locked then
    update public.beta_reservations
      set status = 'confirmed',
          confirmed_at = now()
      where id = v_id
        and status = 'held';
    return jsonb_build_object(
      'beta_locked', true,
      'counted', false,
      'reservation_status', 'confirmed'
    );
  end if;

  update public.beta_cohort_state
    set confirmed_count = confirmed_count + 1
    where id
      and confirmed_count < cohort_limit
    returning confirmed_count into v_count;

  if not found then
    update public.beta_reservations
      set status = 'released',
          released_at = now()
      where id = v_id
        and status = 'held';
    return jsonb_build_object(
      'beta_locked', false,
      'counted', false,
      'reservation_status', 'released'
    );
  end if;

  update public.beta_reservations
    set status = 'confirmed',
        confirmed_at = now()
    where id = v_id;

  update public.profiles
    set beta_locked = true
    where id = p_profile;

  return jsonb_build_object(
    'beta_locked', true,
    'counted', true,
    'reservation_status', 'confirmed',
    'confirmed_count', v_count
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.beta_reservation_release(p_profile uuid DEFAULT NULL::uuid, p_checkout_session_id text DEFAULT NULL::text, p_reservation uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session text := nullif(btrim(coalesce(p_checkout_session_id, '')), '');
  v_n integer;
begin
  perform private.billing_service_only();
  if p_profile is null and v_session is null and p_reservation is null then
    raise exception 'Say which reservation to release.';
  end if;
  if v_session is not null
     and (v_session !~ '^cs_[A-Za-z0-9_]+$' or char_length(v_session) > 255) then
    raise exception 'That checkout session id is not valid.';
  end if;

  perform 1
  from public.beta_cohort_state s
  where s.id
  for update;

  update public.beta_reservations
    set status = 'released',
        released_at = now()
    where status = 'held'
      and (
        (p_reservation is not null and id = p_reservation)
        or (v_session is not null and checkout_session_id = v_session)
        or (
          p_profile is not null
          and profile_id = p_profile
          and p_reservation is null
          and v_session is null
        )
      );

  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.beta_reservation_release_expired()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_n integer;
begin
  perform private.billing_service_only();
  perform 1
  from public.beta_cohort_state s
  where s.id
  for update;

  update public.beta_reservations
    set status = 'released',
        released_at = now()
    where status = 'held'
      and expires_at <= now();

  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

revoke all on function public.beta_reservation_hold(uuid, text) from public, anon, authenticated;
revoke all on function public.beta_reservation_attach(uuid, text) from public, anon, authenticated;
revoke all on function public.beta_reservation_confirm(uuid, text) from public, anon, authenticated;
revoke all on function public.beta_reservation_release(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.beta_reservation_release_expired() from public, anon, authenticated;

do $service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.beta_reservation_hold(uuid, text) to service_role;
    grant execute on function public.beta_reservation_attach(uuid, text) to service_role;
    grant execute on function public.beta_reservation_confirm(uuid, text) to service_role;
    grant execute on function public.beta_reservation_release(uuid, text, uuid) to service_role;
    grant execute on function public.beta_reservation_release_expired() to service_role;
  end if;
end
$service$;

CREATE OR REPLACE FUNCTION public.apply_stripe_membership(p_profile uuid, p_action text, p_plan text DEFAULT NULL::text, p_billing_status text DEFAULT NULL::text, p_customer_id text DEFAULT NULL::text, p_subscription_id text DEFAULT NULL::text, p_period_end timestamp with time zone DEFAULT NULL::timestamp with time zone, p_checkout_session_id text DEFAULT NULL::text, p_trial_ends_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_plan text := nullif(lower(btrim(coalesce(p_plan, ''))), '');
  v_status text := nullif(lower(btrim(coalesce(p_billing_status, ''))), '');
  v_customer text := nullif(btrim(coalesce(p_customer_id, '')), '');
  v_subscription text := nullif(btrim(coalesce(p_subscription_id, '')), '');
  v_row public.profiles;
  v_membership text;
  v_period timestamptz;
  v_plan_ended timestamptz;
  v_trial_ends timestamptz;
  v_had_trainer boolean;
  v_downgrade boolean := false;
  v_keep_comp boolean := false;
  v_clear_hold boolean := false;
  v_clear_intended boolean := false;
  v_clear_rejected boolean := false;
  v_newly boolean := false;
  v_confirm jsonb;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);

  if p_profile is null then
    raise exception 'That account was not found.';
  end if;
  if v_action not in ('attach', 'grant', 'past_due', 'sync', 'end') then
    raise exception 'That billing action is not valid.';
  end if;
  if v_plan is not null and v_plan not in ('enthusiast', 'trainer', 'master_trainer') then
    raise exception 'Choose Enthusiast, Trainer, or Master Trainer.';
  end if;
  if v_status is not null
     and v_status not in ('incomplete', 'trialing', 'active', 'past_due', 'unpaid', 'canceled') then
    raise exception 'That billing status is not valid.';
  end if;
  if v_customer is not null
     and (v_customer !~ '^cus_[A-Za-z0-9]+$' or char_length(v_customer) > 255) then
    raise exception 'That customer id is not valid.';
  end if;
  if v_subscription is not null
     and (v_subscription !~ '^sub_[A-Za-z0-9]+$' or char_length(v_subscription) > 255) then
    raise exception 'That subscription id is not valid.';
  end if;

  if v_action = 'grant' then
    if v_plan is null then
      raise exception 'Choose Enthusiast, Trainer, or Master Trainer.';
    end if;
    if v_status is distinct from 'trialing' then
      v_status := 'active';
    end if;
  elsif v_action = 'past_due' then
    v_plan := null;
  end if;

  select * into v_row
  from public.profiles
  where id = p_profile
  for update;

  if not found then
    raise exception 'That account was not found.';
  end if;

  if v_action in ('past_due', 'sync', 'end')
     and v_subscription is not null
     and v_row.stripe_subscription_id is not null
     and v_subscription is distinct from v_row.stripe_subscription_id then
    return jsonb_build_object(
      'applied', false,
      'newly_ended', false,
      'membership', v_row.membership,
      'billing_status', v_row.billing_status,
      'beta_locked', v_row.beta_locked,
      'complimentary', v_row.complimentary,
      'current_period_end', v_row.current_period_end,
      'plan_ended_at', v_row.plan_ended_at,
      'trial_ends_at', v_row.trial_ends_at,
      'trial_rejected_at', v_row.trial_rejected_at,
      'had_trainer_tier', v_row.had_trainer_tier,
      'stripe_customer_id', v_row.stripe_customer_id,
      'stripe_subscription_id', v_row.stripe_subscription_id
    );
  end if;

  v_membership := v_row.membership;
  v_period := coalesce(p_period_end, v_row.current_period_end);
  v_plan_ended := v_row.plan_ended_at;
  v_trial_ends := v_row.trial_ends_at;
  v_had_trainer := coalesce(v_row.had_trainer_tier, false);
  if v_status is null then
    v_status := v_row.billing_status;
  end if;

  -- A caller that still sends past_due ends the plan. There is no past-due access.
  if v_action = 'past_due' then
    v_action := 'end';
    v_status := 'canceled';
    v_period := now();
  end if;

  if v_action = 'grant' then
    v_membership := v_plan;
    v_clear_hold := true;
    v_clear_rejected := true;
    if v_status = 'trialing' then
      v_trial_ends := coalesce(p_trial_ends_at, p_period_end, v_row.trial_ends_at);
    else
      v_status := 'active';
      v_trial_ends := null;
      if v_membership in ('trainer', 'master_trainer') then
        v_had_trainer := true;
      end if;
    end if;
  elsif v_action = 'sync' then
    if v_status in ('past_due', 'unpaid') then
      v_status := 'canceled';
      v_trial_ends := null;
      if v_row.complimentary then
        v_keep_comp := true;
      else
        v_downgrade := true;
      end if;
    elsif v_status = 'trialing' then
      if v_plan is not null then
        v_membership := v_plan;
      end if;
      v_trial_ends := coalesce(p_trial_ends_at, p_period_end, v_row.trial_ends_at);
      v_clear_hold := true;
      v_clear_rejected := true;
    elsif v_status = 'active' then
      if v_plan is not null then
        v_membership := v_plan;
      end if;
      v_trial_ends := null;
      v_clear_hold := true;
      v_clear_rejected := true;
      if v_membership in ('trainer', 'master_trainer') then
        v_had_trainer := true;
      end if;
    end if;
    if v_status = 'canceled' and (v_period is null or v_period <= now()) then
      v_trial_ends := null;
      if v_row.complimentary then
        v_keep_comp := true;
      else
        v_downgrade := true;
      end if;
    end if;
  elsif v_action = 'end' then
    v_trial_ends := null;
    if v_status is null or v_status not in ('canceled', 'unpaid') then
      v_status := 'canceled';
    end if;
    if v_status = 'unpaid' then
      v_status := 'canceled';
    end if;
    if p_period_end is null or p_period_end > now() then
      v_period := now();
    end if;
    if v_row.complimentary then
      v_keep_comp := true;
      if v_row.stripe_subscription_id is null and v_subscription is null then
        v_status := v_row.billing_status;
      end if;
    else
      v_downgrade := true;
    end if;
  end if;

  if v_downgrade and v_membership in ('enthusiast', 'trainer', 'master_trainer') then
    v_membership := 'none';
    v_clear_intended := true;
    v_trial_ends := null;
    if v_row.plan_ended_at is null then
      v_plan_ended := now();
      v_newly := true;
    else
      v_plan_ended := v_row.plan_ended_at;
    end if;
  elsif v_clear_hold and v_membership in ('enthusiast', 'trainer', 'master_trainer') then
    v_plan_ended := null;
  elsif v_keep_comp then
    v_plan_ended := null;
  end if;

  if v_customer is not null and exists (
    select 1 from public.profiles p
    where p.stripe_customer_id = v_customer
      and p.id <> p_profile
  ) then
    raise exception 'That Stripe customer is already linked to another account.';
  end if;
  if v_subscription is not null and exists (
    select 1 from public.profiles p
    where p.stripe_subscription_id = v_subscription
      and p.id <> p_profile
  ) then
    raise exception 'That Stripe subscription is already linked to another account.';
  end if;

  update public.profiles
    set membership = v_membership,
        intended_plan = case when v_clear_intended then null else intended_plan end,
        stripe_customer_id = coalesce(v_customer, stripe_customer_id),
        stripe_subscription_id = coalesce(v_subscription, stripe_subscription_id),
        billing_status = v_status,
        current_period_end = v_period,
        plan_ended_at = v_plan_ended,
        trial_ends_at = v_trial_ends,
        trial_rejected_at = case when v_clear_rejected then null else trial_rejected_at end,
        had_trainer_tier = v_had_trainer
    where id = p_profile;

  -- Never confirm a Beta reservation on a $0 trial start.
  if (v_action = 'grant' and v_status = 'active')
     or (v_action = 'sync' and v_status = 'active' and not v_downgrade) then
    v_confirm := public.beta_reservation_confirm(p_profile, p_checkout_session_id);
  end if;

  select * into v_row from public.profiles where id = p_profile;
  return jsonb_build_object(
    'applied', true,
    'newly_ended', v_newly,
    'membership', v_row.membership,
    'billing_status', v_row.billing_status,
    'beta_locked', v_row.beta_locked,
    'complimentary', v_row.complimentary,
    'current_period_end', v_row.current_period_end,
    'plan_ended_at', v_row.plan_ended_at,
    'trial_ends_at', v_row.trial_ends_at,
    'trial_rejected_at', v_row.trial_rejected_at,
    'had_trainer_tier', v_row.had_trainer_tier,
    'stripe_customer_id', v_row.stripe_customer_id,
    'stripe_subscription_id', v_row.stripe_subscription_id,
    'beta_confirm', v_confirm
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.purge_ended_account(p_profile uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.profiles;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  if auth.uid() is not null then
    raise exception 'This cleanup does not run for a signed-in session.';
  end if;
  if p_profile is null then
    return;
  end if;

  select * into v_row
  from public.profiles
  where id = p_profile
  for update;

  if not found then
    return;
  end if;
  if v_row.membership is distinct from 'none' then
    return;
  end if;
  if v_row.membership = 'free_client' then
    return;
  end if;
  if v_row.plan_ended_at is null or v_row.plan_ended_at >= now() - interval '14 days' then
    return;
  end if;

  update public.trainer_clients
    set ended_at = now()
  where ended_at is null
    and (trainer_id = p_profile or client_id = p_profile);

  delete from public.workout_sessions where client_id = p_profile;
  delete from public.workout_sets where client_id = p_profile;
  delete from public.personal_exercises where user_id = p_profile;
  delete from public.shared_dashboards
    where client_id = p_profile or trainer_id = p_profile;

  delete from public.circuit_placement_invites
    where trainer_id = p_profile or client_id = p_profile;
  delete from public.program_entries where owner_id = p_profile;
  delete from public.messages
    where trainer_id = p_profile or client_id = p_profile or sender_id = p_profile;
  delete from public.workout_copies
    where owner_id = p_profile or trainer_id = p_profile;
  delete from public.saved_drill_sessions where owner_id = p_profile;
  delete from public.drill_session_copies
    where owner_id = p_profile or trainer_id = p_profile;
  delete from public.own_sessions where owner_id = p_profile;
  delete from public.own_workouts where owner_id = p_profile;
  delete from public.account_workout_imports where owner_id = p_profile;
  delete from public.account_workouts where owner_id = p_profile;
  delete from public.calendar_feeds where user_id = p_profile;
  delete from public.dashboard_layouts where user_id = p_profile;
  delete from public.client_info where user_id = p_profile;
  delete from public.nav_seen where user_id = p_profile;
  delete from public.feedback where user_id = p_profile;
  delete from public.verification_requests where user_id = p_profile;
  delete from public.hub_posts where author_id = p_profile;
  delete from public.hub_replies where author_id = p_profile;
  delete from public.hub_reports where reporter_id = p_profile;
  delete from private.hub_events where user_id = p_profile;
  delete from public.circuits where owner_id = p_profile;
  delete from public.circuit_runs where trainer_id = p_profile;
  delete from public.drill_sessions where trainer_id = p_profile;
  delete from public.drill_session_players where client_id = p_profile;
  delete from public.trainer_requests
    where trainer_id = p_profile or client_id = p_profile;
  delete from public.trainer_temp_links
    where trainer_id = p_profile or client_id = p_profile;
  delete from public.invites where trainer_id = p_profile;
  delete from public.beta_reservations where profile_id = p_profile;
  delete from private.trainer_locations where trainer_id = p_profile;
  delete from private.client_locations where client_id = p_profile;

  update public.profiles
    set plan_ended_at = null,
        beta_locked = false,
        listed = false,
        checkout_claim_until = null,
        checkout_claim_plan = null,
        checkout_claim_token = null
  where id = p_profile
    and membership = 'none';
end;
$function$;

revoke all on function public.apply_stripe_membership(uuid, text, text, text, text, text, timestamp with time zone, text, timestamp with time zone) from public, anon, authenticated;

do $apply_grant$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.apply_stripe_membership(uuid, text, text, text, text, text, timestamp with time zone, text, timestamp with time zone) to service_role;
  end if;
end
$apply_grant$;

notify pgrst, 'reload schema';

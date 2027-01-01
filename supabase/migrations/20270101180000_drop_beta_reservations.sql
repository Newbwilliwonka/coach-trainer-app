-- Nightly #10 cleanup. Drop the unused Beta reservation system.
-- Apply live only at merge, with William's okay.
-- Does not drop mark_beta_paid, billing_write, lock_beta_if_room,
-- beta_lock_claims, beta_paid_count, clear_personal_beta_lock,
-- beta_pricing_status, or beta_mode_enabled.
-- apply_stripe_membership keeps the same signature, including p_checkout_session_id.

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
    'stripe_subscription_id', v_row.stripe_subscription_id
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

do $service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.apply_stripe_membership(uuid, text, text, text, text, text, timestamp with time zone, text, timestamp with time zone) to service_role;
  end if;
end
$service$;

drop function if exists public.beta_reservation_confirm(uuid, text);
drop function if exists public.beta_reservation_hold(uuid, text);
drop function if exists public.beta_reservation_attach(uuid, text);
drop function if exists public.beta_reservation_release(uuid, text, uuid);
drop function if exists public.beta_reservation_release_expired();

drop table if exists public.beta_reservations;
drop table if exists public.beta_cohort_state;

notify pgrst, 'reload schema';

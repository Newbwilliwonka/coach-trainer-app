-- Complimentary accounts keep their plan when a subscription ends.
-- Apply once in the Supabase SQL editor AFTER
-- 20261213150000_approval_switch.sql. The webhook already calls this
-- function, so no Edge Function deploy is required. Do not run this from
-- the app. This file was not applied to the live database when it was added.
-- Safe to run again. It does not update existing rows.
--
-- What changes
--   apply_stripe_membership no longer drops a complimentary profile on
--   end, past_due, or a sync that would end a paid plan (canceled with
--   the period already over, past_due, or unpaid). Membership stays.
--   plan_ended_at is cleared, so the 14-day purge does not queue the
--   account. A complimentary profile with no stored subscription still
--   keeps its previous billing status. A stored subscription may be
--   marked canceled; that does not remove access.
--   A paid account still ends immediately. past_due and unpaid are still
--   stored as canceled, plan_ended_at is still set once, and the 14-day
--   keep-then-delete job is unchanged.
--
-- The signature, security definer, and search_path are unchanged. Grants
-- stay service_role only.

create or replace function public.apply_stripe_membership(
  p_profile uuid,
  p_action text,
  p_plan text default null,
  p_billing_status text default null,
  p_customer_id text default null,
  p_subscription_id text default null,
  p_period_end timestamptz default null,
  p_checkout_session_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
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
  v_downgrade boolean := false;
  v_keep_comp boolean := false;
  v_clear_hold boolean := false;
  v_clear_intended boolean := false;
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
     and v_status not in ('incomplete', 'active', 'past_due', 'unpaid', 'canceled') then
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
    v_status := 'active';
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
      'stripe_customer_id', v_row.stripe_customer_id,
      'stripe_subscription_id', v_row.stripe_subscription_id
    );
  end if;

  v_membership := v_row.membership;
  v_period := coalesce(p_period_end, v_row.current_period_end);
  v_plan_ended := v_row.plan_ended_at;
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
    v_status := 'active';
    v_clear_hold := true;
  elsif v_action = 'sync' then
    if v_status in ('past_due', 'unpaid') then
      v_status := 'canceled';
      if v_row.complimentary then
        v_keep_comp := true;
      else
        v_downgrade := true;
      end if;
    elsif v_plan is not null and v_status = 'active' then
      v_membership := v_plan;
      v_clear_hold := true;
    end if;
    if v_status = 'canceled' and (v_period is null or v_period <= now()) then
      if v_row.complimentary then
        v_keep_comp := true;
      else
        v_downgrade := true;
      end if;
    end if;
  elsif v_action = 'end' then
    if v_status is null or v_status not in ('canceled', 'unpaid') then
      v_status := 'canceled';
    end if;
    if v_status = 'unpaid' then
      v_status := 'canceled';
    end if;
    -- Immediate end passes a null period. The database clock decides, so a
    -- caller timestamp that is ahead of Postgres still clears the plan.
    if p_period_end is null or p_period_end > now() then
      v_period := now();
    end if;
    -- Complimentary access is not a Stripe subscription. End must not drop
    -- the plan or start the 14-day purge. A profile with no stored
    -- subscription still keeps its previous billing status. A stored
    -- subscription can be marked canceled. Paid accounts still downgrade.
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
        plan_ended_at = v_plan_ended
    where id = p_profile;

  if v_action = 'grant'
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
    'stripe_customer_id', v_row.stripe_customer_id,
    'stripe_subscription_id', v_row.stripe_subscription_id,
    'beta_confirm', v_confirm
  );
end;
$fn$;

-- A different active or trialing subscription is left in place. past_due is
-- not a live plan, so a new subscription can replace it.

revoke all on function public.apply_stripe_membership(uuid, text, text, text, text, text, timestamp with time zone, text) from public, anon, authenticated;

do $service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.apply_stripe_membership(uuid, text, text, text, text, text, timestamp with time zone, text) to service_role;
  end if;
end
$service$;

notify pgrst, 'reload schema';

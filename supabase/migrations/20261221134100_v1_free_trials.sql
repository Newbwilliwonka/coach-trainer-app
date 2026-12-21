-- Free 2-week (14-day) Trainer and Master Trainer trials.
-- Safe to run more than once (idempotent). Does not change any existing member's
-- access or billing status. Service-role only for all trial claim & billing RPCs.

-- 1. Allow 'trialing' on public.profiles.billing_status
alter table public.profiles
  drop constraint if exists profiles_billing_status_check;

alter table public.profiles
  add constraint profiles_billing_status_check
  check (
    billing_status is null
    or billing_status in ('incomplete', 'trialing', 'active', 'past_due', 'unpaid', 'canceled')
  );

-- 2. Add trial tracking columns on public.profiles
alter table public.profiles
  add column if not exists trial_ends_at timestamptz,
  add column if not exists trial_rejected_at timestamptz,
  add column if not exists had_trainer_tier boolean not null default false;

comment on column public.profiles.trial_ends_at is
  'When the current 14-day free trial ends (UTC). Cleared when trial converts to active or ends.';
comment on column public.profiles.trial_rejected_at is
  'Set when a repeat-card trial was immediately canceled by the webhook so the UI can show the repeat-trial notice.';
comment on column public.profiles.had_trainer_tier is
  'True once this account has ever held a Trainer or Master Trainer plan; blocks future free trials.';

-- 3. Backfill had_trainer_tier for existing Trainer / Master Trainer profiles
--    without changing any existing member's access or billing status.
update public.profiles
  set had_trainer_tier = true
where membership in ('trainer', 'master_trainer')
  and had_trainer_tier is distinct from true;

-- 4. Lock new trial columns in private.lock_billing_columns()
create or replace function private.lock_billing_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if new.membership in ('enthusiast', 'trainer', 'master_trainer') then
    new.trainer_left_grace_until := null;
  end if;

  if tg_op = 'INSERT' then
    if auth.uid() is not null
       and (
         new.stripe_customer_id is not null
         or new.stripe_subscription_id is not null
         or new.billing_status is not null
         or new.current_period_end is not null
         or new.plan_ended_at is not null
         or new.cancel_at is not null
         or new.trainer_left_grace_until is not null
         or new.trial_ends_at is not null
         or new.trial_rejected_at is not null
         or coalesce(new.had_trainer_tier, false)
         or coalesce(new.beta_locked, false)
         or coalesce(new.complimentary, false)
       ) then
      raise exception 'Billing changes require payment.';
    end if;
    return new;
  end if;

  if auth.uid() is not null
     and (
       new.stripe_customer_id is distinct from old.stripe_customer_id
       or new.stripe_subscription_id is distinct from old.stripe_subscription_id
       or new.billing_status is distinct from old.billing_status
       or new.current_period_end is distinct from old.current_period_end
       or new.plan_ended_at is distinct from old.plan_ended_at
       or new.cancel_at is distinct from old.cancel_at
       or new.trial_ends_at is distinct from old.trial_ends_at
       or new.trial_rejected_at is distinct from old.trial_rejected_at
       or new.had_trainer_tier is distinct from old.had_trainer_tier
       or new.beta_locked is distinct from old.beta_locked
       or new.complimentary is distinct from old.complimentary
       or (
         new.trainer_left_grace_until is distinct from old.trainer_left_grace_until
         and new.trainer_left_grace_until is not null
       )
     ) then
    raise exception 'Billing changes require payment.';
  end if;
  return new;
end;
$fn$;

revoke all on function private.lock_billing_columns() from public, anon, authenticated;
grant execute on function private.lock_billing_columns() to authenticated;

-- 5. Private trial_claims ledger (survives account deletion: NO FK to auth.users or public.profiles)
create table if not exists private.trial_claims (
  id uuid primary key default gen_random_uuid(),
  email_normalized text not null,
  card_fingerprint text,
  profile_id uuid,
  stripe_customer_id text,
  stripe_subscription_id text,
  plan text not null check (plan in ('trainer', 'master_trainer')),
  claimed_at timestamptz not null default now()
);

create unique index if not exists trial_claims_email_normalized_uidx
  on private.trial_claims (email_normalized);

create unique index if not exists trial_claims_card_fingerprint_uidx
  on private.trial_claims (card_fingerprint)
  where card_fingerprint is not null;

create index if not exists trial_claims_subscription_id_idx
  on private.trial_claims (stripe_subscription_id)
  where stripe_subscription_id is not null;

alter table private.trial_claims enable row level security;
revoke all on table private.trial_claims from public, anon, authenticated;

-- 6. Service-role RPC: check if an email or card fingerprint has already claimed a trial
create or replace function public.trial_claim_check(
  p_email_normalized text,
  p_card_fingerprint text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email_normalized, ''))), '');
  v_card text := nullif(btrim(coalesce(p_card_fingerprint, '')), '');
begin
  perform private.billing_service_only();

  if v_email is not null and exists (
    select 1 from private.trial_claims c
    where c.email_normalized = v_email
  ) then
    return jsonb_build_object('used', true, 'reason', 'email');
  end if;

  if v_card is not null and exists (
    select 1 from private.trial_claims c
    where c.card_fingerprint = v_card
  ) then
    return jsonb_build_object('used', true, 'reason', 'card');
  end if;

  return jsonb_build_object('used', false, 'reason', null);
end;
$fn$;

-- 7. Service-role RPC: atomically record a trial claim (idempotent for same subscription + profile)
create or replace function public.trial_claim_record(
  p_profile uuid,
  p_email_normalized text,
  p_card_fingerprint text,
  p_customer_id text,
  p_subscription_id text,
  p_plan text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email_normalized, ''))), '');
  v_card text := nullif(btrim(coalesce(p_card_fingerprint, '')), '');
  v_customer text := nullif(btrim(coalesce(p_customer_id, '')), '');
  v_subscription text := nullif(btrim(coalesce(p_subscription_id, '')), '');
  v_plan text := nullif(lower(btrim(coalesce(p_plan, ''))), '');
  v_existing private.trial_claims;
begin
  perform private.billing_service_only();

  if p_profile is null then
    raise exception 'That account was not found.';
  end if;
  if v_email is null then
    raise exception 'Email is required for a trial claim.';
  end if;
  if v_plan is null or v_plan not in ('trainer', 'master_trainer') then
    raise exception 'Free trials are available for Trainer and Master Trainer plans.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('trial-claim', 0));

  -- Idempotent re-delivery for the same subscription and profile
  if v_subscription is not null then
    select * into v_existing
    from private.trial_claims c
    where c.stripe_subscription_id = v_subscription
      and c.profile_id = p_profile
    limit 1;

    if found then
      if v_existing.card_fingerprint is null and v_card is not null then
        if exists (
          select 1 from private.trial_claims c
          where c.card_fingerprint = v_card
            and c.id <> v_existing.id
        ) then
          return jsonb_build_object('claimed', false, 'reason', 'card');
        end if;
        update private.trial_claims
          set card_fingerprint = v_card
        where id = v_existing.id;
      end if;
      return jsonb_build_object('claimed', true, 'idempotent', true);
    end if;
  end if;

  if exists (
    select 1 from private.trial_claims c
    where c.email_normalized = v_email
  ) then
    return jsonb_build_object('claimed', false, 'reason', 'email');
  end if;

  if v_card is not null and exists (
    select 1 from private.trial_claims c
    where c.card_fingerprint = v_card
  ) then
    return jsonb_build_object('claimed', false, 'reason', 'card');
  end if;

  insert into private.trial_claims (
    email_normalized,
    card_fingerprint,
    profile_id,
    stripe_customer_id,
    stripe_subscription_id,
    plan
  ) values (
    v_email,
    v_card,
    p_profile,
    v_customer,
    v_subscription,
    v_plan
  );

  return jsonb_build_object('claimed', true);
end;
$fn$;

-- 8. Service-role RPC: mark repeat-card trial rejection without touching membership or plan_ended_at
create or replace function public.trial_mark_rejected(
  p_profile uuid
)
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

  update public.profiles
    set trial_rejected_at = now()
  where id = p_profile;
end;
$fn$;

-- 9. Update apply_stripe_membership to support 'trialing', trial_ends_at, trial_rejected_at, had_trainer_tier.
--    Drop the 8-arg overload first so 8-arg and 9-arg callers unambiguously resolve to the single function.
drop function if exists public.apply_stripe_membership(uuid, text, text, text, text, text, timestamptz, text);

create or replace function public.apply_stripe_membership(
  p_profile uuid,
  p_action text,
  p_plan text default null,
  p_billing_status text default null,
  p_customer_id text default null,
  p_subscription_id text default null,
  p_period_end timestamptz default null,
  p_checkout_session_id text default null,
  p_trial_ends_at timestamptz default null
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
$fn$;

-- 10. Update billing_write to pass p_trial_ends_at and never lock Beta on a trialing grant.
drop function if exists public.billing_write(uuid, text, text, text, text, text, timestamptz, boolean);

create or replace function public.billing_write(
  p_profile uuid,
  p_action text,
  p_plan text default null,
  p_billing_status text default null,
  p_customer_id text default null,
  p_subscription_id text default null,
  p_period_end timestamptz default null,
  p_beta boolean default false,
  p_trial_ends_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_status text := nullif(lower(btrim(coalesce(p_billing_status, ''))), '');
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
    v_status,
    p_customer_id,
    v_subscription,
    p_period_end,
    null,
    p_trial_ends_at
  );
  if v_lock_expired then
    update public.profiles
      set beta_locked = false
    where id = p_profile
      and beta_locked is distinct from false;
  end if;
  -- Never claim a first-100 Beta spot on a $0 trial start.
  if v_action = 'grant' and p_beta is true and coalesce(v_status, 'active') <> 'trialing' then
    perform public.lock_beta_if_room(p_profile);
  end if;
  return v_result || jsonb_build_object('duplicate', false, 'refunded', false);
end;
$fn$;

-- 11. Grants (service_role only)
revoke all on function public.trial_claim_check(text, text) from public, anon, authenticated;
revoke all on function public.trial_claim_record(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.trial_mark_rejected(uuid) from public, anon, authenticated;
revoke all on function public.apply_stripe_membership(uuid, text, text, text, text, text, timestamptz, text, timestamptz) from public, anon, authenticated;
revoke all on function public.billing_write(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz) from public, anon, authenticated;

do $service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.trial_claim_check(text, text) to service_role;
    grant execute on function public.trial_claim_record(uuid, text, text, text, text, text) to service_role;
    grant execute on function public.trial_mark_rejected(uuid) to service_role;
    grant execute on function public.apply_stripe_membership(uuid, text, text, text, text, text, timestamptz, text, timestamptz) to service_role;
    grant execute on function public.billing_write(uuid, text, text, text, text, text, timestamptz, boolean, timestamptz) to service_role;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table private.trial_claims from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table private.trial_claims from authenticated;
  end if;
end
$service$;

notify pgrst, 'reload schema';

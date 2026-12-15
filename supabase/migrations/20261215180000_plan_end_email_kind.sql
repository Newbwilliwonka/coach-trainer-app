-- Remember which plan-end email was chosen, on the profile row.
-- Apply once in the Supabase SQL editor AFTER
-- 20261215160000_account_deletion_started.sql.
-- Do not run this from the app. Do not apply it to the live project until William approves it.
-- Safe to run again. It does not change existing rows.
--
-- Why: the plan-ended choice used to live in one webhook worker's memory.
-- A later invoice.payment_failed on another worker sees cancel_at already
-- cleared and would send the payment-failed email after the plan-ended email.
-- The choice belongs to the plan end already stored on profiles
-- (plan_ended_at), so it is a column on that row rather than a second table.
--
-- The column is written in the same membership update when that update still
-- sees cancel_at. remember_plan_end_email covers a schedule that exists only
-- on the Stripe event. A later event for the same plan_ended_at reads the
-- column and sends nothing else. A new plan end clears the column, because
-- plan_ended_at changes in that update.
--
-- Signed-in members cannot write the new column. Their update grant is a
-- listed set of profile columns, and this column is not in that list.
--
-- Rollback (only after stripe-webhook is back to the version from before
-- this column, so nothing reads it):
-- supabase/migrations/rollback/20261215180000_plan_end_email_kind.sql

alter table public.profiles
  add column if not exists plan_end_email_kind text;

comment on column public.profiles.plan_end_email_kind is
  'Which plan-end email was chosen for the current plan_ended_at. plan_ended or payment_failed. Empty when this plan end has no choice yet. Cleared when plan_ended_at changes.';

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_plan_end_email_kind_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_plan_end_email_kind_check
      check (
        plan_end_email_kind is null
        or plan_end_email_kind in ('plan_ended', 'payment_failed')
      );
  end if;
end
$constraint$;

-- Keeps the column tied to the current plan end, and records a scheduled
-- cancel in the same update that ends the plan.
create or replace function private.sync_plan_end_email_kind()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if tg_op <> 'UPDATE' then
    return new;
  end if;

  if new.plan_ended_at is distinct from old.plan_ended_at
     and new.plan_end_email_kind is not distinct from old.plan_end_email_kind then
    new.plan_end_email_kind := null;
  end if;

  -- deletion_started_at is optional here. Its own rollback drops the column,
  -- and this trigger must still run after that.
  if old.plan_ended_at is null
     and new.plan_ended_at is not null
     and old.cancel_at is not null
     and new.membership = 'none'
     and new.plan_end_email_kind is null
     and not (
       to_jsonb(new) ? 'deletion_started_at'
       and (to_jsonb(new) ->> 'deletion_started_at') is not null
     ) then
    new.plan_end_email_kind := 'plan_ended';
  end if;

  return new;
end;
$fn$;

revoke all on function private.sync_plan_end_email_kind() from public, anon, authenticated;

drop trigger if exists profiles_plan_end_email_kind on public.profiles;
create trigger profiles_plan_end_email_kind
  before update on public.profiles
  for each row execute function private.sync_plan_end_email_kind();

-- Service role only. Sets the choice for the plan end that is already stored.
-- A different plan_ended_at does not match. A choice already stored is kept.
create or replace function public.remember_plan_end_email(
  p_profile uuid,
  p_plan_ended_at timestamptz,
  p_kind text
)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_kind text := nullif(lower(btrim(coalesce(p_kind, ''))), '');
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);

  if p_profile is null or p_plan_ended_at is null then
    return;
  end if;
  if v_kind is null or v_kind not in ('plan_ended', 'payment_failed') then
    raise exception 'That plan end email is not valid.';
  end if;

  update public.profiles
    set plan_end_email_kind = v_kind
    where id = p_profile
      and plan_ended_at = p_plan_ended_at
      and (plan_end_email_kind is null or plan_end_email_kind = v_kind);
end;
$fn$;

revoke all on function public.remember_plan_end_email(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.remember_plan_end_email(uuid, timestamptz, text) to service_role;

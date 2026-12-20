-- Delete guard for the "your plan ended" email.
-- Apply once in the Supabase SQL editor AFTER
-- 20261214121600_complimentary_plan_survives_subscription_end.sql.
-- Do not run this from the app. Do not apply it to the live project until William approves it.
-- Safe to run again. It does not change existing rows.
--
-- Why: deleting an account cancels its Stripe subscription first, and the
-- profile row stays until the very end of the delete. If the member had
-- scheduled a cancel, the webhook could see the profile still there with
-- cancel_at set, and send "your plan ended" to an account being deleted.
-- This adds a marker that delete-account sets BEFORE it cancels in Stripe.
--
-- Signed-in members cannot write the new column. Their update grant is a
-- listed set of profile columns, and this column is not in that list.
--
-- Rollback (only after delete-account and stripe-webhook are back to the
-- versions from before this guard, so nothing calls the dropped function):
-- supabase/migrations/rollback/20261215160000_account_deletion_started.sql

alter table public.profiles
  add column if not exists deletion_started_at timestamptz;

comment on column public.profiles.deletion_started_at is
  'When this account started deleting itself. Set by mark_account_deletion_started before the Stripe subscription is canceled. Cleared if the delete fails. The plan-ended email is not sent while it is set.';

-- Service role only. Marks the start of a self-service delete.
create or replace function public.mark_account_deletion_started(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);

  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'That account was not found.';
  end if;

  update public.profiles
    set deletion_started_at = coalesce(deletion_started_at, now())
    where id = p_user;

  return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.mark_account_deletion_started(uuid) from public, anon, authenticated;
grant execute on function public.mark_account_deletion_started(uuid) to service_role;

-- If the delete fails, the account stays, so clear the marker.
-- Same body as 20261201160000_delete_account.sql, plus the one new line.
create or replace function public.rollback_trainer_departure(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  if p_user is null then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    return;
  end if;
  update public.profiles
    set deletion_started_at = null
    where id = p_user
      and deletion_started_at is not null;
  update public.profiles p
    set trainer_left_grace_until = null
  where p.trainer_left_grace_until is not null
    and exists (
      select 1
      from public.trainer_clients c
      where c.trainer_id = p_user
        and c.client_id = p.id
        and c.ended_at is null
    );
end;
$fn$;

revoke all on function public.rollback_trainer_departure(uuid) from public, anon, authenticated;
grant execute on function public.rollback_trainer_departure(uuid) to service_role;

notify pgrst, 'reload schema';

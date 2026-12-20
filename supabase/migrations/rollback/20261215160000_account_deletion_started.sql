-- Rollback for the delete guard.
-- Apply only after William's explicit okay, and only AFTER delete-account
-- and stripe-webhook are back to the versions from before the guard, so
-- nothing calls the dropped function.
--
-- Restores rollback_trainer_departure exactly as in
-- 20261201160000_delete_account.sql.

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

drop function if exists public.mark_account_deletion_started(uuid);

alter table public.profiles
  drop column if exists deletion_started_at;

notify pgrst, 'reload schema';

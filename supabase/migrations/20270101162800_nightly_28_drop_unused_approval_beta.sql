-- Nightly #28 cleanup. New migration; do not edit old migration files.
-- Apply live only at merge, with William's okay.
begin;

drop function if exists public.access_set(uuid, boolean);
drop function if exists public.admin_access_accounts();
drop function if exists public.set_approval_removed(boolean);
drop function if exists public.approval_removed();
drop function if exists private.approval_removed();
drop function if exists public.mark_beta_paid(uuid);
drop view if exists public.trainer_directory;

notify pgrst, 'reload schema';
commit;

-- Repo copy of a change already applied to the live database as
-- drop_admin_email_views (version 20261208230321). The app now reads the
-- admin lists through public.admin_verification_queue() and
-- public.admin_access_accounts(), so the two views that joined auth.users to
-- show emails are removed. Safe to run again: it only acts on views that exist.
do $$
begin
  if to_regclass('public.verification_queue') is not null then
    revoke select on public.verification_queue from anon, authenticated;
  end if;
  if to_regclass('public.access_accounts') is not null then
    revoke select on public.access_accounts from anon, authenticated;
  end if;
end $$;

drop view if exists public.verification_queue;
drop view if exists public.access_accounts;

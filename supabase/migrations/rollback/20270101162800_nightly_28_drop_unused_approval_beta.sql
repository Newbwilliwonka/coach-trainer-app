-- Rollback for the Nightly #28 cleanup. Recreates the dropped functions and view
-- from the live definitions read on Jan 1, 2027. Apply only with William's okay.
begin;

CREATE OR REPLACE FUNCTION private.approval_removed()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    (select s.approval_removed from public.app_settings s where s.id = 1),
    false
  );
$function$
;
revoke all on function private.approval_removed() from public, anon;
grant execute on function private.approval_removed() to authenticated;

CREATE OR REPLACE FUNCTION public.approval_removed()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.approval_removed();
$function$
;
comment on function public.approval_removed() is
  'True once admin approval is removed. Readable by anyone. Starts false.';
revoke all on function public.approval_removed() from public;
grant execute on function public.approval_removed() to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_approval_removed(p_on boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Only the admin can change approval.';
  end if;
  if p_on is null then
    raise exception 'Choose on or off.';
  end if;
  insert into public.app_settings (id, approval_removed)
  values (1, p_on)
  on conflict (id) do update
    set approval_removed = excluded.approval_removed;
  return p_on;
end;
$function$
;
comment on function public.set_approval_removed(boolean) is
  'Admin-only write of app_settings.approval_removed. Calls private.is_admin().';
revoke all on function public.set_approval_removed(boolean) from public, anon;
grant execute on function public.set_approval_removed(boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.access_set(p_user uuid, p_approved boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_admin() then
    raise exception 'Only the admin can change access.';
  end if;
  if private.approval_removed() then
    raise exception 'Approval was removed. Accounts no longer need approval.';
  end if;
  if p_user is null or p_approved is null then
    raise exception 'Choose an account.';
  end if;
  update public.profiles
    set access_approved = p_approved
    where id = p_user;
  if not found then
    raise exception 'That account was not found.';
  end if;
end;
$function$
;
revoke all on function public.access_set(uuid, boolean) from public, anon;
grant execute on function public.access_set(uuid, boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.admin_access_accounts()
 RETURNS TABLE(id uuid, display_name text, email text, approved boolean, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if not private.is_admin() then
    raise exception 'not authorized';
  end if;
  if private.approval_removed() then
    raise exception 'Approval was removed. Accounts no longer need approval.';
  end if;
  return query
  select
    p.id,
    nullif(pg_catalog.btrim(p.display_name), ''),
    u.email::text,
    private.is_approved(p.id),
    p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id;
end;
$function$
;
revoke all on function public.admin_access_accounts() from public, anon;
grant execute on function public.admin_access_accounts() to authenticated;

CREATE OR REPLACE FUNCTION public.mark_beta_paid(p_profile uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile) then
    raise exception 'That account was not found.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('beta-lock', 0));

  insert into private.beta_lock_claims (profile_id)
  values (p_profile)
  on conflict (profile_id) do nothing;

  update public.profiles
    set beta_locked = true
  where id = p_profile
    and beta_locked is distinct from true;
end;
$function$
;
revoke all on function public.mark_beta_paid(uuid) from public, anon, authenticated;
grant execute on function public.mark_beta_paid(uuid) to service_role;

create or replace view public.trainer_directory
with (security_barrier = true, security_invoker = false) as
 SELECT id,
    NULLIF(btrim(display_name), ''::text) AS display_name,
    NULLIF(btrim(city), ''::text) AS city,
    NULLIF(btrim(state), ''::text) AS state,
    online_only,
    NULLIF(btrim(bio), ''::text) AS bio,
    verified_until IS NOT NULL AND verified_until >= CURRENT_DATE AS verified
   FROM profiles p
  WHERE (membership = ANY (ARRAY['trainer'::text, 'master_trainer'::text])) AND NULLIF(btrim(display_name), ''::text) IS NOT NULL AND private.is_approved(( SELECT auth.uid() AS uid));;
revoke all on table public.trainer_directory from public, anon, authenticated, service_role;
grant truncate, references, trigger on table public.trainer_directory to service_role;
do $$ begin if current_setting('server_version_num')::int >= 170000 then execute 'grant maintain on table public.trainer_directory to service_role'; end if; end $$;

notify pgrst, 'reload schema';
commit;

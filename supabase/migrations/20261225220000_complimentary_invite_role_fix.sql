create or replace function private.invite_role_now(p public.profiles)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p.membership in ('trainer', 'master_trainer')
         and (coalesce(p.complimentary, false) or private.paid_plan_active(p))
      then p.membership
    else null
  end;
$$;
revoke all on function private.invite_role_now(public.profiles) from public, anon;
grant execute on function private.invite_role_now(public.profiles) to authenticated;

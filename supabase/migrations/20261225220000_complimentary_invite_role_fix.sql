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

-- A leftover intended_plan only counts while the account has not chosen a plan yet.
-- Complimentary Free Clients and Enthusiasts with a stale intended_plan can still join as clients.
create or replace function public.invite_role(p public.profiles)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p.membership in ('trainer', 'master_trainer') then p.membership
    when p.membership = 'none' and p.intended_plan in ('trainer', 'master_trainer') then p.intended_plan
    else null
  end;
$$;

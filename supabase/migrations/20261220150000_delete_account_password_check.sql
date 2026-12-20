-- Password check for self-service account deletion.
-- Apply once in the Supabase SQL editor AFTER
-- 20261220010000_circuit_guest_view.sql.
-- Do not run this from the app. Do not apply it to the live project until William approves it.
-- Safe to run again.
--
-- Why: delete-account confirmed the password with
-- POST /auth/v1/token?grant_type=password. Turnstile CAPTCHA protection on
-- Auth rejects that call without a captcha_token, so a correct password
-- came back as 401. This function checks auth.users.encrypted_password
-- with pgcrypto instead. Public login and signup keep Turnstile.
--
-- public.admins stays blocked for anon and authenticated, with RLS on.
-- service_role can SELECT it so delete-account can see the admin flag.

create schema if not exists extensions;

-- Live Supabase already has pgcrypto in schema extensions. Local CI
-- Postgres often installs it in public from an earlier migration. Keep
-- that install, and make extensions.crypt available either way.
do $pgcrypto$
declare
  v_nsp text;
begin
  select n.nspname
    into v_nsp
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pgcrypto';

  if v_nsp is null then
    create extension pgcrypto with schema extensions;
  elsif v_nsp is distinct from 'extensions' then
    execute format(
      $f$
      create or replace function extensions.crypt(p_password text, p_salt text)
      returns text
      language sql
      immutable
      strict
      set search_path = ''
      as $c$ select %I.crypt($1, $2) $c$
      $f$,
      v_nsp
    );
    execute format(
      $f$
      create or replace function extensions.gen_salt(p_type text)
      returns text
      language sql
      volatile
      strict
      set search_path = ''
      as $c$ select %I.gen_salt($1) $c$
      $f$,
      v_nsp
    );
  end if;
end
$pgcrypto$;

alter table public.admins enable row level security;
revoke all on table public.admins from public, anon, authenticated;
do $admins$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on table public.admins to service_role;
  end if;
end
$admins$;

-- Service role only. Looks up the bcrypt hash by user id, never by email.
create or replace function public.verify_user_password(p_user uuid, p_password text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_hash text;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);

  if p_user is null or p_password is null or char_length(p_password) = 0 then
    return false;
  end if;

  select u.encrypted_password
    into v_hash
  from auth.users u
  where u.id = p_user;

  if not found or v_hash is null or v_hash = '' then
    return false;
  end if;

  return extensions.crypt(p_password, v_hash) = v_hash;
end;
$fn$;

revoke all on function public.verify_user_password(uuid, text) from public, anon, authenticated;

do $grant$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.verify_user_password(uuid, text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.verify_user_password(uuid, text) from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.verify_user_password(uuid, text) to service_role;
  end if;
end
$grant$;

notify pgrst, 'reload schema';

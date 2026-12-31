-- Google Calendar 15-minute retry: Vault secret, pg_net posts, and a
-- service-role check for the job header. Apply AFTER 20261201193000_gcal_sync.sql.
-- Do not run this from the app. Do not apply it to the live project until
-- William approves it. Safe to run twice.
--
-- Local Postgres tests have neither pg_net nor Vault. Those setup steps
-- run only when the catalog lists them. A real setup failure stops this
-- file. The secret is created inside the database and is never selected
-- into a notice, a return value, or this file.
--
-- Rollback (restores the previous notify and kick bodies, drops the RPC,
-- leaves Vault and pg_net):
-- supabase/migrations/rollback/20261229030000_gcal_sync_retry_vault.sql

create schema if not exists extensions;

do $ext$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end
$ext$;

do $vault$
begin
  if to_regclass('vault.secrets') is null then
    return;
  end if;
  if to_regprocedure('vault.create_secret(text,text,text,uuid)') is null then
    return;
  end if;
  if exists (select 1 from vault.secrets where name = 'gcal_sync_secret') then
    return;
  end if;
  perform vault.create_secret(
    encode(extensions.gen_random_bytes(32), 'hex'),
    'gcal_sync_secret',
    'Google Calendar retry job'
  );
end
$vault$;

insert into private.gcal_sync_config (id, sync_url, sync_secret)
values (
  true,
  'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-sync',
  null
)
on conflict (id) do update
  set sync_url = excluded.sync_url,
      sync_secret = null;

create or replace function private.gcal_notify_sync(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  url text;
  secret text;
  net_ready boolean := false;
  sent_name text;
begin
  if p_user is null then
    return;
  end if;
  sent_name := 'gcal.sent_' || pg_catalog.replace(p_user::text, '-', '');
  if pg_catalog.current_setting(sent_name, true) = '1' then
    return;
  end if;
  select cfg.sync_url
    into url
  from private.gcal_sync_config cfg
  where cfg.id is true;
  if coalesce(pg_catalog.btrim(url), '') = '' then
    return;
  end if;
  begin
    execute 'select ds.decrypted_secret from vault.decrypted_secrets ds where ds.name = $1'
      into secret
      using 'gcal_sync_secret';
  exception when others then
    return;
  end;
  if coalesce(pg_catalog.btrim(secret), '') = '' then
    return;
  end if;
  begin
    execute $q$
      select exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net')
          or pg_catalog.to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null
    $q$ into net_ready;
  exception when others then
    return;
  end;
  if not coalesce(net_ready, false) then
    return;
  end if;
  execute 'select net.http_post(url := $1, headers := $2::jsonb, body := $3::jsonb, timeout_milliseconds := $4)'
    using url,
          pg_catalog.jsonb_build_object(
            'Content-Type', 'application/json',
            'x-gcal-sync-secret', secret
          ),
          pg_catalog.jsonb_build_object('user_id', p_user, 'source', 'trigger'),
          60000;
  perform pg_catalog.set_config(sent_name, '1', true);
exception when others then
  return;
end;
$fn$;

create or replace function private.gcal_kick_due()
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  due uuid;
begin
  delete from public.gcal_oauth_states
  where expires_at < pg_catalog.now() - interval '1 day';

  delete from public.gcal_sync_queue q
  where not exists (
    select 1
    from public.gcal_connections c
    where c.user_id = q.user_id
      and c.status = 'connected'
  );

  for due in
    select q.user_id
    from public.gcal_sync_queue q
    join public.gcal_connections c on c.user_id = q.user_id
    where q.next_retry_at <= pg_catalog.now()
      and c.status = 'connected'
    order by q.next_retry_at
    limit 10
  loop
    perform private.gcal_notify_sync(due);
  end loop;
exception when others then
  return;
end;
$fn$;

revoke all on function private.gcal_notify_sync(uuid) from public, anon, authenticated;
revoke all on function private.gcal_kick_due() from public, anon, authenticated;

create or replace function public.gcal_sync_secret_ok(p_secret text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  stored text;
  left_hash bytea;
  right_hash bytea;
begin
  if p_secret is null or p_secret !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  begin
    execute 'select ds.decrypted_secret from vault.decrypted_secrets ds where ds.name = $1'
      into stored
      using 'gcal_sync_secret';
  exception when others then
    return false;
  end;
  if stored is null or stored = '' then
    return false;
  end if;
  begin
    execute 'select extensions.digest($1, $2), extensions.digest($3, $2)'
      into left_hash, right_hash
      using p_secret, 'sha256', stored;
  exception when others then
    return false;
  end;
  return left_hash is not null and left_hash = right_hash;
exception when others then
  return false;
end;
$fn$;

revoke all on function public.gcal_sync_secret_ok(text) from public, anon, authenticated;
grant execute on function public.gcal_sync_secret_ok(text) to service_role;

do $lock$
begin
  if not exists (select 1 from pg_catalog.pg_namespace where nspname = 'net') then
    return;
  end if;
  begin
    execute 'revoke usage on schema net from anon, authenticated';
  exception when others then
    null;
  end;
  begin
    execute 'revoke all on schema net from anon, authenticated';
  exception when others then
    null;
  end;
  begin
    execute 'revoke all on all tables in schema net from anon, authenticated';
  exception when others then
    null;
  end;
  begin
    execute 'revoke all on all sequences in schema net from anon, authenticated';
  exception when others then
    null;
  end;
  begin
    execute 'revoke all on all functions in schema net from anon, authenticated';
  exception when others then
    null;
  end;
exception when others then
  null;
end
$lock$;

notify pgrst, 'reload schema';

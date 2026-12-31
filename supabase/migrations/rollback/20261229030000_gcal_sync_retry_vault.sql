-- Rollback for the Google Calendar Vault retry.
-- Apply only after William's explicit okay, and only AFTER gcal-sync is back
-- to the version that does not call gcal_sync_secret_ok.
--
-- Restores private.gcal_notify_sync and private.gcal_kick_due exactly as in
-- 20261201193000_gcal_sync.sql. Drops public.gcal_sync_secret_ok.
-- Leaves Vault, the gcal_sync_secret Vault row, pg_net, and
-- private.gcal_sync_config in place.

create or replace function private.gcal_notify_sync(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  url text;
  secret text;
begin
  if p_user is null then
    return;
  end if;
  select cfg.sync_url, cfg.sync_secret
    into url, secret
  from private.gcal_sync_config cfg
  where cfg.id is true;
  if coalesce(btrim(url), '') = '' or coalesce(btrim(secret), '') = '' then
    return;
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  execute 'select net.http_post(url := $1, headers := $2::jsonb, body := $3::jsonb)'
    using url,
          jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || secret
          ),
          jsonb_build_object('user_id', p_user, 'source', 'trigger');
exception when others then
  return;
end;
$fn$;

create or replace function private.gcal_kick_due()
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  delete from public.gcal_oauth_states
  where expires_at < now() - interval '1 day';

  perform private.gcal_notify_sync(q.user_id)
  from public.gcal_sync_queue q
  join public.gcal_connections c on c.user_id = q.user_id
  where q.next_retry_at <= now()
    and c.status = 'connected'
  limit 50;
exception when others then
  return;
end;
$fn$;

revoke all on function private.gcal_notify_sync(uuid) from public, anon, authenticated;
revoke all on function private.gcal_kick_due() from public, anon, authenticated;

drop function if exists public.gcal_sync_secret_ok(text);

notify pgrst, 'reload schema';

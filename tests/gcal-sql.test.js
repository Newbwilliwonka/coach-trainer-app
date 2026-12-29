// Google Calendar rows, event lists, and the ICS guest-circuit fallback.
// Local Postgres only. Does not touch the live project.
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const T = '11111111-1111-4111-8111-111111111111';
const M = '88888888-8888-4888-8888-888888888888';
const C = '22222222-2222-4222-8222-222222222222';
const E = '33333333-3333-4333-8333-333333333333';
const F = '55555555-5555-4555-8555-555555555555';
const X = '66666666-6666-4666-8666-666666666666';
const CIRCUIT = '99999999-9999-4999-8999-999999999999';
const TT = 'a'.repeat(64);
const CT = 'b'.repeat(64);
const ET = 'c'.repeat(64);
const MT = 'd'.repeat(64);

function psql(db, sql, file) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-d', db];
  const opts = { encoding: 'utf8' };
  if (file) args.push('-f', file);
  else {
    args.push('-f', '-');
    opts.input = sql;
  }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }
  return res.stdout || '';
}

psql('postgres', 'drop database if exists wb_gcal_test;\ncreate database wb_gcal_test;\n');
psql('wb_gcal_test', `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;
`);
[
  'supabase/migrations/20261106150000_profiles.sql',
  'supabase/migrations/20261107160000_invites.sql',
  'supabase/migrations/20261109195000_exercises.sql',
  'supabase/migrations/20261110220000_exercise_search_description.sql',
  'supabase/migrations/20261111120000_messages.sql',
  'supabase/migrations/20261111140000_workout_copies.sql',
  'supabase/migrations/20261111160000_share_own.sql',
  'supabase/migrations/20261111180000_programs.sql',
  'supabase/migrations/20261111223000_program_times.sql',
  'supabase/migrations/20261112120000_trainer_own_program.sql',
  'supabase/migrations/20261112150000_calendar_feeds.sql',
  'supabase/migrations/20261112200000_account_workouts.sql',
  'supabase/migrations/20261115002700_profile_details.sql',
  'supabase/migrations/20261115140000_master_trainer_verification.sql',
  'supabase/migrations/20261115180000_workout_tracking.sql',
  'supabase/migrations/20261116150000_shared_dashboards.sql',
  'supabase/migrations/20261116180000_share_inbox_any_client.sql',
  'supabase/migrations/20261116210000_hide_other_emails.sql',
  'supabase/migrations/20261117010000_trainer_dashboard_layout.sql',
  'supabase/migrations/20261117120000_dashboard_holds_stopwatch.sql',
  'supabase/migrations/20261117180000_invite_only_access.sql',
  'supabase/migrations/20261123200000_circuits.sql',
  'supabase/migrations/20261124220000_circuit_without_saved_clients.sql',
  'supabase/migrations/20261124200000_circuit_guest_calendar.sql',
  'supabase/migrations/20261124233000_placement_invitees.sql',
  'supabase/migrations/20261201193000_gcal_sync.sql',
  'supabase/migrations/20261229030000_gcal_sync_retry_vault.sql'
].forEach(function (file) { psql('wb_gcal_test', null, path.join(root, file)); });

const good = JSON.stringify({
  stations: [
    { id: 'st_squat01', col: 0, row: 0, exercise: { source: 'manual', name: 'Squat', libraryId: null } }
  ],
  order: ['st_squat01'],
  clients: [{ source: 'linked', id: C, name: 'Jane' }],
  clock: { workSec: 45, moveSec: 15, rounds: 2 }
});

psql('wb_gcal_test', `
insert into auth.users (id, email) values
  ('${T}', 'coach@example.com'),
  ('${M}', 'master@example.com'),
  ('${C}', 'ada@example.com'),
  ('${E}', 'fan@example.com'),
  ('${F}', 'free2@example.com'),
  ('${X}', 'ended@example.com');
update public.profiles set membership = 'trainer', access_approved = true, email = 'coach@example.com', display_name = 'Coach' where id = '${T}';
update public.profiles set membership = 'master_trainer', access_approved = true, display_name = 'Master' where id = '${M}';
update public.profiles set membership = 'free_client', access_approved = true, display_name = 'Jane' where id = '${C}';
update public.profiles set membership = 'enthusiast', intended_plan = 'enthusiast', access_approved = true, share_with_trainer = false, display_name = 'Pat Lee' where id = '${E}';
update public.profiles set membership = 'free_client', access_approved = true, display_name = 'free2@example.com' where id = '${F}';
update public.profiles set membership = 'free_client', access_approved = true, display_name = 'Ended' where id = '${X}';
insert into public.trainer_clients (trainer_id, client_id) values
  ('${T}', '${C}'),
  ('${T}', '${E}'),
  ('${M}', '${F}');
insert into public.trainer_clients (trainer_id, client_id, ended_at) values
  ('${T}', '${X}', now());

insert into public.program_entries (owner_id, local_id, workout_local_id, workout_name, items, day, presence, starts_at, ends_at) values
  ('${T}', 'own1', 'wo-own', 'Coach day', '[]'::jsonb, '2026-11-12', 'solo', '07:00', '08:00'),
  ('${T}', 'class1', '${CIRCUIT}', 'Saturday circuit', jsonb_build_array(jsonb_build_object('source', 'circuit', 'circuitId', '${CIRCUIT}')), '2026-11-14', 'trainer', '08:00', '09:00'),
  ('${C}', 'jane-with', 'wo-j', 'Morning lift', '[]'::jsonb, '2026-11-12', 'trainer', '09:00', '10:30'),
  ('${C}', 'jane-solo', 'wo-s', 'Easy day', '[]'::jsonb, '2026-11-12', 'solo', '15:00', '16:00'),
  ('${E}', 'fan-with', 'wo-f', 'Fan lift', '[]'::jsonb, '2026-11-13', 'trainer', '06:00', '07:00'),
  ('${F}', 'free-with', 'wo-fr', 'Free lift', '[]'::jsonb, '2026-11-14', 'trainer', '11:00', '12:00'),
  ('${X}', 'ended-with', 'wo-x', 'Ended lift', '[]'::jsonb, '2026-11-12', 'trainer', '12:00', '13:00');

insert into public.circuits (id, owner_id, name, data) values
  ('${CIRCUIT}', '${T}', 'Saturday circuit', '${good}'::jsonb);
insert into public.circuit_placement_invites (trainer_id, placement_id, client_id) values
  ('${T}', 'class1', '${C}'),
  ('${T}', 'class1', '${E}'),
  ('${T}', 'class1', '${X}');

insert into public.calendar_feeds (user_id, token, time_zone) values
  ('${T}', '${TT}', 'America/Guayaquil'),
  ('${C}', '${CT}', 'America/Guayaquil'),
  ('${E}', '${ET}', 'America/New_York'),
  ('${M}', '${MT}', 'America/Guayaquil');

insert into public.gcal_connections (user_id, refresh_token, calendar_id, calendar_summary, status) values
  ('${T}', 'enc-trainer', 'cal-t', 'Coach Trainer', 'connected'),
  ('${C}', 'enc-client', 'cal-c', 'Coach Trainer', 'connected'),
  ('${E}', 'enc-fan', 'cal-e', 'Coach Trainer', 'needs_reconnect'),
  ('${M}', 'enc-master', 'cal-m', 'Coach Trainer', 'connected');
`);

psql('wb_gcal_test', `
do $$
declare
  feed jsonb;
  dash text := ' ' || chr(8211) || ' ';
  n int;
begin
  feed := public.gcal_events_for_user('${C}');
  select count(*) into n from jsonb_array_elements(feed->'events');
  if n <> 3 then raise exception 'free client events %', feed; end if;
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Morning lift')) then
    raise exception 'free client own workout missing %', feed;
  end if;
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Easy day')) then
    raise exception 'free client solo missing %', feed;
  end if;
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Saturday circuit', 'id', (select 'guest-' || id::text from public.program_entries where local_id = 'class1'))) then
    raise exception 'free client guest circuit missing %', feed;
  end if;
  if feed::text like '%Coach day%' or feed::text like '%@%' then raise exception 'free client leaked %', feed; end if;

  feed := public.calendar_feed_for_token('${CT}');
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Saturday circuit')) then
    raise exception 'ics feed missed the guest circuit %', feed;
  end if;

  feed := public.gcal_events_for_user('${E}');
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Fan lift')) then
    raise exception 'enthusiast own missing %', feed;
  end if;
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Saturday circuit')) then
    raise exception 'enthusiast guest circuit missing %', feed;
  end if;
  if feed::text like '%Morning lift%' or feed::text like '%Coach day%' then
    raise exception 'enthusiast saw someone else %', feed;
  end if;

  feed := public.gcal_events_for_user('${T}');
  select count(*) into n from jsonb_array_elements(feed->'events');
  if n <> 3 then raise exception 'trainer count before share %', feed; end if;
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Coach day')) then
    raise exception 'trainer own missing %', feed;
  end if;
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Saturday circuit')) then
    raise exception 'trainer placed circuit missing %', feed;
  end if;
  if feed::text like '%guest-%' then raise exception 'trainer was given a guest copy %', feed; end if;
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Morning lift' || dash || 'Jane')) then
    raise exception 'trainer-present client missing %', feed;
  end if;
  if feed::text like '%Easy day%' then raise exception 'solo client leaked to trainer'; end if;
  if feed::text like '%Fan lift%' then raise exception 'enthusiast shared while off'; end if;
  if feed::text like '%Ended lift%' or feed::text like '%@%' then raise exception 'bad trainer event %', feed; end if;

  update public.profiles set share_with_trainer = true where id = '${E}';
  feed := public.gcal_events_for_user('${T}');
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Fan lift' || dash || 'Pat Lee')) then
    raise exception 'shared enthusiast missing %', feed;
  end if;

  feed := public.gcal_events_for_user('${M}');
  if not feed->'events' @> jsonb_build_array(jsonb_build_object('title', 'Free lift' || dash || 'Client')) then
    raise exception 'email handle used as a name %', feed;
  end if;
  if feed::text like '%free2%' then raise exception 'email handle leaked %', feed; end if;

  if (select count(*) from public.gcal_sync_queue where user_id = '${T}') < 1 then
    raise exception 'trainer was not marked dirty';
  end if;

  update public.program_entries set workout_name = 'Morning lift 2' where local_id = 'jane-with';
  if (select count(*) from public.gcal_sync_queue where user_id = '${C}') <> 1 then
    raise exception 'client save did not queue a sync';
  end if;

  delete from public.circuit_placement_invites where client_id = '${E}';
  if (select attempts from public.gcal_sync_queue where user_id = '${E}') is not null
     and (select status from public.gcal_connections where user_id = '${E}') = 'needs_reconnect'
     and (select count(*) from public.gcal_sync_queue where user_id = '${E}') <> 0 then
    raise exception 'reconnect user was queued';
  end if;

  update public.profiles set display_name = 'Janet' where id = '${C}';
  if (select dirty_at from public.gcal_sync_queue where user_id = '${T}') is null then
    raise exception 'display name did not dirty the trainer';
  end if;

  delete from public.gcal_sync_queue;
  update public.circuits set name = 'Sunday circuit' where id = '${CIRCUIT}';
  if (select count(*) from public.gcal_sync_queue where user_id in ('${T}', '${C}')) <> 2 then
    raise exception 'circuit rename did not queue the owner and the guest';
  end if;
  if (select count(*) from public.gcal_sync_queue where user_id = '${E}') <> 0 then
    raise exception 'a reconnecting guest was queued';
  end if;

  delete from public.gcal_sync_queue;
  delete from public.circuits where id = '${CIRCUIT}';
  if (select count(*) from public.gcal_sync_queue where user_id in ('${T}', '${C}')) <> 2 then
    raise exception 'circuit delete did not queue the owner and the guest';
  end if;

  delete from public.gcal_sync_queue where user_id = '${C}';
  insert into public.gcal_sync_queue (user_id, dirty_at, attempts, next_retry_at)
  values ('${C}', '2026-12-01 12:00:00+00', 0, '2026-12-01 12:00:00+00');
  if (public.gcal_claim_sync('${C}')->>'claimed') is distinct from 'true' then
    raise exception 'first claim failed';
  end if;
  if (public.gcal_claim_sync('${C}')->>'claimed') is distinct from 'false' then
    raise exception 'overlapping claim was allowed';
  end if;
  update public.gcal_sync_queue set dirty_at = '2026-12-01 12:05:00+00' where user_id = '${C}';
  if (public.gcal_finish_sync('${C}', '2026-12-01 12:00:00+00', true)->>'kept') is distinct from 'true' then
    raise exception 'newer dirty mark was cleared';
  end if;
  if (select count(*) from public.gcal_sync_queue where user_id = '${C}') <> 1 then
    raise exception 'queue row disappeared after a mid-sync edit';
  end if;
  if (select sync_locked_until from public.gcal_connections where user_id = '${C}') is null then
    raise exception 'finish cleared the lock; release owns that';
  end if;
end $$;

do $$
declare
  status jsonb;
begin
  perform set_config('request.jwt.claim.sub', '${C}', true);
  execute 'set local role authenticated';
  status := public.gcal_connection_status();
  if status->>'connected' is distinct from 'true' then raise exception 'client status %', status; end if;
  if status->>'calendar_summary' is distinct from 'Coach Trainer' then raise exception 'summary %', status; end if;
  if status->>'needs_reconnect' is distinct from 'false' then raise exception 'reconnect flag %', status; end if;
  if status::text ilike '%refresh%' or status::text ilike '%enc-%' or status::text ilike '%access_token%' then
    raise exception 'status leaked a token %', status;
  end if;
  begin
    perform count(*) from public.gcal_connections;
    raise exception 'authenticated read the token table';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.gcal_events_for_user('${T}');
    raise exception 'authenticated listed another calendar';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.gcal_claim_sync('${C}');
    raise exception 'authenticated claimed a sync lock';
  exception when insufficient_privilege then
    null;
  end;
end $$;
`);

psql('wb_gcal_test', null, path.join(root, 'supabase/migrations/20261229030000_gcal_sync_retry_vault.sql'));
psql('wb_gcal_test', null, path.join(root, 'supabase/migrations/20261229030000_gcal_sync_retry_vault.sql'));

const dummy = 'ab'.repeat(32);
const wrong = 'cd'.repeat(32);
psql('wb_gcal_test', `
create schema if not exists extensions;
create extension if not exists pgcrypto;
do $$
begin
  if to_regprocedure('extensions.digest(text,text)') is null then
    execute $f$
      create function extensions.digest(data text, kind text)
      returns bytea
      language sql
      immutable
      as $body$ select public.digest(data, kind) $body$;
    $f$;
  end if;
end $$;
grant usage on schema extensions to service_role, authenticated, anon;

do $$
begin
  if public.gcal_sync_secret_ok('${dummy}') is distinct from false then
    raise exception 'rpc matched with no vault secret';
  end if;
  if public.gcal_sync_secret_ok('not-hex') is distinct from false then
    raise exception 'rpc accepted malformed input';
  end if;
  if public.gcal_sync_secret_ok(null) is distinct from false then
    raise exception 'rpc accepted null';
  end if;
end $$;

create schema vault;
create table vault.secrets (name text primary key, decrypted_secret text);
create view vault.decrypted_secrets as
  select name, decrypted_secret from vault.secrets;

create schema net;
create table net.http_calls (
  id bigserial primary key,
  url text,
  headers jsonb,
  body jsonb,
  timeout_milliseconds integer
);
create function net.http_post(
  url text,
  body jsonb default '{}'::jsonb,
  params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
  timeout_milliseconds integer default 5000
) returns bigint
language plpgsql
as $fn$
declare
  nid bigint;
begin
  insert into net.http_calls (url, headers, body, timeout_milliseconds)
  values (url, headers, body, timeout_milliseconds)
  returning id into nid;
  return nid;
end;
$fn$;

grant usage on schema vault to service_role;
grant usage on schema net to service_role;
grant select on vault.decrypted_secrets to service_role;
`);

psql('wb_gcal_test', `
do $$
begin
  perform private.gcal_notify_sync('${C}');
  if (select count(*) from net.http_calls) <> 0 then
    raise exception 'posted with no vault secret';
  end if;
end $$;

insert into vault.secrets (name, decrypted_secret) values ('gcal_sync_secret', '${dummy}');

do $$
begin
  if public.gcal_sync_secret_ok('${dummy}') is distinct from true then
    raise exception 'rpc missed a matching dummy secret';
  end if;
  if public.gcal_sync_secret_ok('${wrong}') is distinct from false then
    raise exception 'rpc accepted a wrong secret';
  end if;
  if public.gcal_sync_secret_ok('zz') is distinct from false then
    raise exception 'rpc accepted malformed input with vault present';
  end if;
  if public.gcal_sync_secret_ok('${dummy.toUpperCase()}') is distinct from false then
    raise exception 'rpc accepted uppercase hex';
  end if;

  delete from net.http_calls;
  perform private.gcal_notify_sync('${C}');
  if (select count(*) from net.http_calls) <> 1 then
    raise exception 'notify did not post';
  end if;
  if (select headers->>'x-gcal-sync-secret' from net.http_calls order by id desc limit 1) is distinct from '${dummy}' then
    raise exception 'notify missed the vault header';
  end if;
  if (select headers->>'Content-Type' from net.http_calls order by id desc limit 1) is distinct from 'application/json' then
    raise exception 'notify missed content type';
  end if;
  if (select timeout_milliseconds from net.http_calls order by id desc limit 1) is distinct from 60000 then
    raise exception 'notify missed the timeout';
  end if;
  if (select body->>'user_id' from net.http_calls order by id desc limit 1) is distinct from '${C}' then
    raise exception 'notify body lost the user';
  end if;
  if (select headers ? 'Authorization' from net.http_calls order by id desc limit 1) then
    raise exception 'notify still sent a bearer secret';
  end if;
end $$;

do $$
begin
  delete from net.http_calls;
  perform private.gcal_notify_sync('${C}');
  perform private.gcal_notify_sync('${C}');
  if (select count(*) from net.http_calls) <> 1 then
    raise exception 'two notifies in one transaction posted %', (select count(*) from net.http_calls);
  end if;
end $$;

do $$
begin
  perform private.gcal_notify_sync('${C}');
  if (select count(*) from net.http_calls) <> 2 then
    raise exception 'later transaction did not post again';
  end if;
end $$;

do $$
declare
  claimed jsonb;
  dirty timestamptz;
begin
  update public.gcal_connections
    set sync_locked_until = null, sync_lock_token = null
    where user_id = '${C}';
  delete from public.gcal_sync_queue where user_id = '${C}';
  insert into public.gcal_sync_queue (user_id, dirty_at, attempts, next_retry_at)
  values ('${C}', '2026-12-29 03:00:00+00', 0, '2026-12-29 03:05:00+00');
  claimed := public.gcal_claim_sync('${C}');
  if claimed->>'claimed' is distinct from 'true' then
    raise exception 'first-sync claim failed';
  end if;
  dirty := (claimed->>'dirty_at')::timestamptz;
  if (public.gcal_finish_sync('${C}', dirty, true)->>'kept') is distinct from 'false' then
    raise exception 'gcal_finish_sync kept a first-sync queue row';
  end if;
  if (select count(*) from public.gcal_sync_queue where user_id = '${C}') <> 0 then
    raise exception 'gcal_finish_sync did not clear a first-sync queue row';
  end if;
  perform public.gcal_release_sync('${C}', (claimed->>'lock_token')::uuid);

  if has_function_privilege('anon', 'public.gcal_sync_secret_ok(text)', 'execute')
     or has_function_privilege('authenticated', 'public.gcal_sync_secret_ok(text)', 'execute') then
    raise exception 'anon or authenticated can execute gcal_sync_secret_ok';
  end if;
  if not has_function_privilege('service_role', 'public.gcal_sync_secret_ok(text)', 'execute') then
    raise exception 'service_role cannot execute gcal_sync_secret_ok';
  end if;
end $$;

do $$
begin
  perform set_config('request.jwt.claim.sub', '${C}', true);
  execute 'set local role authenticated';
  begin
    perform public.gcal_sync_secret_ok('${dummy}');
    raise exception 'authenticated executed gcal_sync_secret_ok';
  exception when insufficient_privilege then
    null;
  end;
end $$;

do $$
begin
  execute 'set local role anon';
  begin
    perform public.gcal_sync_secret_ok('${dummy}');
    raise exception 'anon executed gcal_sync_secret_ok';
  exception when insufficient_privilege then
    null;
  end;
end $$;
`);

psql('wb_gcal_test', null, path.join(root, 'supabase/migrations/rollback/20261229030000_gcal_sync_retry_vault.sql'));
psql('wb_gcal_test', `
do $$
declare
  def text;
begin
  if to_regprocedure('public.gcal_sync_secret_ok(text)') is not null then
    raise exception 'rollback left gcal_sync_secret_ok';
  end if;
  def := pg_get_functiondef('private.gcal_notify_sync(uuid)'::regprocedure);
  if def not like '%Authorization%' or def not like '%sync_secret%' then
    raise exception 'rollback did not restore notify';
  end if;
  def := pg_get_functiondef('private.gcal_kick_due()'::regprocedure);
  if def not like '%limit 50%' then
    raise exception 'rollback did not restore kick_due';
  end if;
  if to_regclass('vault.secrets') is null or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    raise exception 'rollback dropped vault or pg_net stubs';
  end if;
end $$;
`);

console.log('gcal sql ok');

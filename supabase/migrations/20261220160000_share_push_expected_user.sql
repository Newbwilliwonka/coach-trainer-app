-- share_push: ignore a push when the signed-in account changed after the
-- device read local workouts. Apply once in the Supabase SQL editor AFTER
-- 20261220150000_delete_account_password_check.sql.
-- Do not run this from the app. Do not apply it to the live project until
-- William approves it. Safe to run again.
--
-- Drops the old 2-arg overload so PostgREST never sees two share_push
-- functions. The new third argument defaults to null, so existing 2-arg
-- callers keep working. A mismatched p_expected_user returns
-- { skipped: true, reason: 'user_mismatch' } and writes nothing.
-- The approval gate (private.is_approved / access_approved) stays in place.

drop function if exists public.share_push(jsonb, jsonb);

create or replace function public.share_push(
  p_workouts jsonb,
  p_sessions jsonb,
  p_expected_user uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  item jsonb;
  local text;
  wname text;
  ids text[] := '{}';
  session_ids text[] := '{}';
  results jsonb;
  workout_count int := 0;
  session_count int := 0;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if p_expected_user is not null and uid is distinct from p_expected_user then
    return jsonb_build_object('skipped', true, 'reason', 'user_mismatch');
  end if;
  if not private.is_approved((select auth.uid())) then
    raise exception 'Your account is waiting for approval.';
  end if;
  if not public.share_is_enthusiast(uid) then
    raise exception 'Only an Enthusiast can share workouts and tracking.';
  end if;
  if jsonb_typeof(p_workouts) is distinct from 'array'
     or jsonb_typeof(p_sessions) is distinct from 'array' then
    raise exception 'Could not read workouts to share.';
  end if;
  if jsonb_array_length(p_workouts) > 40
     or jsonb_array_length(p_sessions) > 60
     or octet_length(p_workouts::text) > 800000
     or octet_length(p_sessions::text) > 800000 then
    raise exception 'Could not share that much tracking.';
  end if;

  for item in select value from jsonb_array_elements(p_workouts) loop
    local := nullif(btrim(coalesce(item->>'localId', '')), '');
    wname := btrim(coalesce(item->>'name', ''));
    if local is null or char_length(local) > 80 or wname = '' or char_length(wname) > 120 then
      raise exception 'Could not share a workout.';
    end if;
    if jsonb_typeof(item->'items') is distinct from 'array'
       or jsonb_array_length(item->'items') > 200 then
      raise exception 'Could not share a workout.';
    end if;
    if local = any (ids) then continue; end if;
    ids := ids || local;
    insert into public.own_workouts (owner_id, local_id, name, items, updated_at)
    values (uid, local, wname, item->'items', now())
    on conflict (owner_id, local_id) do update
      set name = excluded.name,
          items = excluded.items,
          updated_at = now();
    workout_count := workout_count + 1;
  end loop;
  delete from public.own_workouts
    where owner_id = uid
      and not (local_id = any (ids));

  for item in select value from jsonb_array_elements(p_sessions) loop
    local := nullif(btrim(coalesce(item->>'localId', '')), '');
    if local is null or char_length(local) > 80 then
      raise exception 'Could not share a session.';
    end if;
    if local = any (session_ids) then continue; end if;
    results := case
      when jsonb_typeof(item->'results') = 'array' then item->'results'
      else '[]'::jsonb
    end;
    if jsonb_array_length(results) > 400 or octet_length(results::text) > 400000 then
      raise exception 'Could not share a session.';
    end if;
    session_ids := session_ids || local;
    wname := btrim(coalesce(item->>'workoutName', ''));
    if char_length(wname) > 120 then wname := left(wname, 120); end if;
    insert into public.own_sessions (
      owner_id, local_id, workout_id, workout_name, started_at, ended_at, results, updated_at
    ) values (
      uid,
      local,
      nullif(left(btrim(coalesce(item->>'workoutId', '')), 80), ''),
      nullif(wname, ''),
      public.share_time(item->>'startedAt'),
      public.share_time(item->>'endedAt'),
      results,
      now()
    )
    on conflict (owner_id, local_id) do update
      set workout_id = excluded.workout_id,
          workout_name = excluded.workout_name,
          started_at = excluded.started_at,
          ended_at = excluded.ended_at,
          results = excluded.results,
          updated_at = now();
    session_count := session_count + 1;
  end loop;
  delete from public.own_sessions
    where owner_id = uid
      and not (local_id = any (session_ids));

  return jsonb_build_object('ok', true, 'workouts', workout_count, 'sessions', session_count);
end;
$$;

revoke all on function public.share_push(jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.share_push(jsonb, jsonb, uuid) to authenticated;
do $revoke_service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on function public.share_push(jsonb, jsonb, uuid) from service_role;
  end if;
end
$revoke_service$;

notify pgrst, 'reload schema';

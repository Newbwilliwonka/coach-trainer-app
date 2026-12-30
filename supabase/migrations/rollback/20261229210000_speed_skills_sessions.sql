-- Rollback for Speed Skills saved sessions.
-- Apply only after the matching forward migration, and only when the live
-- front end no longer calls the new tables or RPCs.

do $pub$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'drill_session_copies'
  ) then
    alter publication supabase_realtime drop table public.drill_session_copies;
  end if;
end
$pub$;

create or replace function public.program_entries_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and new.author_id is null
     and old.author_id is not null
     and new.id is not distinct from old.id
     and new.owner_id is not distinct from old.owner_id
     and session_user in ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role') then
    new.updated_at := now();
    return new;
  end if;

  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'INSERT' then
    if not public.program_can_write(new.owner_id) then
      raise exception 'You cannot schedule on this calendar.';
    end if;
    new.author_id := auth.uid();
    new.updated_at := now();
    if new.presence is null or new.presence not in ('trainer', 'solo') then
      new.presence := 'solo';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not public.program_can_write(old.owner_id) or not public.program_can_write(new.owner_id) then
      raise exception 'You cannot move workouts on this calendar.';
    end if;
    if new.id is distinct from old.id
       or new.owner_id is distinct from old.owner_id
       or new.local_id is distinct from old.local_id then
      raise exception 'That calendar entry cannot be reassigned.';
    end if;
    new.author_id := auth.uid();
    new.updated_at := now();
    if new.presence is null or new.presence not in ('trainer', 'solo') then
      new.presence := old.presence;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not public.program_can_write(old.owner_id) then
      raise exception 'You cannot remove workouts from this calendar.';
    end if;
    return old;
  end if;

  return null;
end;
$$;


revoke all on function public.program_entries_guard() from public, anon;
grant execute on function public.program_entries_guard() to authenticated;

create or replace function public.nav_badges()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  uid uuid := (select auth.uid());
  seen public.nav_seen;
  messages int := 0;
  hub int := 0;
  requests int := 0;
  tracking int := 0;
  workouts int := 0;
  welcome int := 0;
  staff boolean := false;
begin
  if uid is null then
    return jsonb_build_object('messages', 0, 'hub', 0, 'tracking', 0, 'workouts', 0);
  end if;
  select * into seen from public.nav_seen where user_id = uid;

  select count(*)::int into messages
  from public.messages m
  where (m.trainer_id = uid or m.client_id = uid)
    and m.sender_id <> uid
    and m.read_at is null
    and (seen.messages_at is null or m.created_at > seen.messages_at);

  messages := coalesce(messages, 0) + coalesce(private.my_unread_moderation_notices_count(seen.messages_at), 0);

  select count(*)::int into hub
  from public.hub_replies r
  join public.hub_posts p on p.id = r.post_id
  where p.author_id = uid
    and r.author_id <> uid
    and (seen.hub_at is null or r.created_at > seen.hub_at);

  select exists (
    select 1
    from public.profiles pr
    where pr.id = uid
      and pr.membership in ('trainer', 'master_trainer')
  ) into staff;

  if staff then
    select count(*)::int into requests
    from public.trainer_requests q
    where q.trainer_id = uid
      and q.status = 'open'
      and (seen.hub_at is null or q.created_at > seen.hub_at);
    hub := hub + coalesce(requests, 0);
  else
    select count(*)::int into tracking
    from public.shared_dashboards d
    where d.client_id = uid
      and d.viewed_at is null;

    select count(*)::int into workouts
    from public.workout_copies c
    where c.owner_id = uid
      and (seen.workouts_at is null or c.created_at > seen.workouts_at);
  end if;

  if private.hub_welcome_unread_for(uid) then
    welcome := 1;
  end if;
  hub := hub + coalesce(welcome, 0);

  return jsonb_build_object(
    'messages', messages,
    'hub', hub,
    'tracking', tracking,
    'workouts', workouts
  );
end;
$function$;


revoke all on function public.nav_badges() from public, anon, authenticated;
grant execute on function public.nav_badges() to authenticated;

create or replace function public.drill_save_run(p_run jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  run_key text;
  started timestamptz;
  ended timestamptz;
  zone text;
  local_day date;
  start_day date;
  end_day date;
  existing uuid;
  v_session_id uuid;
  drills jsonb;
  players jsonb;
  tries jsonb;
  drill jsonb;
  player jsonb;
  try_row jsonb;
  i int;
  j int;
  n_drills int;
  n_players int;
  n_tries int;
  pos int;
  line_no int;
  try_no int;
  tries_cap int;
  drill_name text;
  unit_name text;
  word_name text;
  snapshot jsonb;
  segs jsonb;
  seg_count int;
  drill_uuid uuid;
  client_uuid uuid;
  display text;
  total_ms int;
  splits int[];
  split_n int;
  split_sum int;
  events jsonb;
  ev_key text;
  ev_val text;
  ev_idx int;
  seg jsonb;
  ev_text text;
  ev_icon text;
  seen_pos int[] := '{}';
  seen_line int[] := '{}';
  seen_client uuid[] := '{}';
  seen_try text[] := '{}';
  try_key text;
  v_player_id uuid;
  v_session_drill_id uuid;
  tries_here int;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if not private.is_approved(uid) or not private.can_build_drills() then
    raise exception 'Speed drills are part of Master Trainer.' using errcode = '42501';
  end if;
  if p_run is null or jsonb_typeof(p_run) is distinct from 'object' then
    perform private.drill_run_fail('That run could not be saved.');
  end if;
  if octet_length(p_run::text) > 200 * 1024 then
    perform private.drill_run_fail('That run is too large.');
  end if;

  run_key := btrim(coalesce(p_run->>'runId', p_run->>'run_id', ''));
  if run_key = '' or char_length(run_key) > 80 or run_key !~ '^[A-Za-z0-9_-]+$' then
    perform private.drill_run_fail('That run could not be saved.');
  end if;

  select s.id into existing
  from public.drill_sessions s
  where s.trainer_id = uid and s.run_id = run_key;
  if existing is not null then
    return existing;
  end if;

  begin
    started := coalesce(p_run->>'startedAt', p_run->>'started_at')::timestamptz;
    ended := coalesce(p_run->>'endedAt', p_run->>'ended_at')::timestamptz;
  exception when others then
    perform private.drill_run_fail('That run could not be saved.');
  end;
  if started is null or ended is null then
    perform private.drill_run_fail('That run could not be saved.');
  end if;
  if started < now() - interval '7 days'
     or started > now() + interval '5 minutes'
     or ended < started
     or ended > started + interval '6 hours' then
    raise exception 'That run is outside the save window.' using errcode = 'P0101';
  end if;

  zone := btrim(coalesce(p_run->>'timezone', p_run->>'timeZone', p_run->>'time_zone', ''));
  if zone = '' or char_length(zone) > 64 then
    perform private.drill_run_fail('That run could not be saved.');
  end if;
  begin
    perform now() at time zone zone;
  exception when others then
    perform private.drill_run_fail('That run could not be saved.');
  end;

  begin
    local_day := coalesce(p_run->>'localDate', p_run->>'local_date')::date;
  exception when others then
    perform private.drill_run_fail('That run could not be saved.');
  end;
  if local_day is null then
    perform private.drill_run_fail('That run could not be saved.');
  end if;
  start_day := (started at time zone zone)::date;
  end_day := (ended at time zone zone)::date;
  if local_day < start_day - 1 or local_day > end_day + 1 then
    perform private.drill_run_fail('That run could not be saved.');
  end if;

  drills := coalesce(p_run->'drills', '[]'::jsonb);
  players := coalesce(p_run->'players', '[]'::jsonb);
  tries := coalesce(p_run->'tries', '[]'::jsonb);
  if jsonb_typeof(drills) is distinct from 'array'
     or jsonb_typeof(players) is distinct from 'array'
     or jsonb_typeof(tries) is distinct from 'array' then
    perform private.drill_run_fail('That run could not be saved.');
  end if;
  n_drills := jsonb_array_length(drills);
  n_players := jsonb_array_length(players);
  n_tries := jsonb_array_length(tries);
  if n_drills < 1 or n_drills > 20 then
    perform private.drill_run_fail('A run needs 1 to 20 drills.');
  end if;
  if n_players < 1 or n_players > 20 then
    perform private.drill_run_fail('A run needs 1 to 20 players.');
  end if;
  if n_tries < 1 then
    perform private.drill_run_fail('Record at least one try.');
  end if;

  insert into public.drill_sessions (
    trainer_id, run_id, status, started_at, ended_at, local_date, timezone
  ) values (
    uid, run_key, 'completed', started, ended, local_day, zone
  )
  returning id into v_session_id;

  for i in 0..n_drills - 1 loop
    drill := drills->i;
    if drill is null or jsonb_typeof(drill) is distinct from 'object' then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    begin
      pos := coalesce(drill->>'position', (i + 1)::text)::int;
      tries_cap := coalesce(drill->>'triesPerPlayer', drill->>'tries_per_player')::int;
    exception when others then
      perform private.drill_run_fail('That run could not be saved.');
    end;
    if pos is null or pos < 1 or pos > 20 or pos = any (seen_pos) then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    seen_pos := seen_pos || pos;
    if tries_cap is null or tries_cap < 1 or tries_cap > 9 then
      perform private.drill_run_fail('Tries per player must be 1 to 9.');
    end if;
    drill_name := btrim(coalesce(drill->>'drillName', drill->>'drill_name', drill->>'name', ''));
    if drill_name = '' or char_length(drill_name) > 80 or position('@' in drill_name) > 0 then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    unit_name := lower(btrim(coalesce(drill->>'unit', '')));
    if unit_name = 'imperial' then unit_name := 'yd'; end if;
    if unit_name = 'metric' then unit_name := 'm'; end if;
    if unit_name is distinct from 'yd' and unit_name is distinct from 'm' then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    word_name := lower(btrim(coalesce(drill->>'word', 'lap')));
    if word_name is distinct from 'lap' and word_name is distinct from 'leg' then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    snapshot := coalesce(drill->'drillSnapshot', drill->'drill_snapshot', drill->'snapshot');
    if snapshot is null or jsonb_typeof(snapshot) is distinct from 'object' then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    segs := snapshot->'segments';
    if segs is null or jsonb_typeof(segs) is distinct from 'array' then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    seg_count := jsonb_array_length(segs);
    if seg_count < 1 or seg_count > 80 then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    drill_uuid := null;
    if coalesce(drill->>'drillId', drill->>'drill_id', '') <> '' then
      begin
        drill_uuid := coalesce(drill->>'drillId', drill->>'drill_id')::uuid;
      exception when others then
        perform private.drill_run_fail('That run could not be saved.');
      end;
      if not exists (
        select 1 from public.saved_drills d
        where d.id = drill_uuid and d.owner_id = uid
      ) then
        drill_uuid := null;
      end if;
    end if;
    insert into public.drill_session_drills (
      session_id, position, drill_id, drill_name, unit, word, tries_per_player, drill_snapshot
    ) values (
      v_session_id, pos, drill_uuid, drill_name, unit_name, word_name, tries_cap, snapshot
    );
  end loop;

  for i in 0..n_players - 1 loop
    player := players->i;
    if player is null or jsonb_typeof(player) is distinct from 'object' then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    begin
      line_no := coalesce(player->>'lineOrder', player->>'line_order', (i + 1)::text)::int;
    exception when others then
      perform private.drill_run_fail('That run could not be saved.');
    end;
    if line_no is null or line_no < 1 or line_no > 20 or line_no = any (seen_line) then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    seen_line := seen_line || line_no;
    client_uuid := null;
    if coalesce(player->>'clientId', player->>'client_id', '') <> '' then
      begin
        client_uuid := coalesce(player->>'clientId', player->>'client_id')::uuid;
      exception when others then
        perform private.drill_run_fail('That run could not be saved.');
      end;
    end if;
    display := btrim(coalesce(player->>'displayName', player->>'display_name', player->>'name', ''));
    if client_uuid is not null then
      if client_uuid = uid then
        perform private.drill_run_fail('A run cannot include Self.');
      end if;
      if client_uuid = any (seen_client) then
        perform private.drill_run_fail('That client is already in this line.');
      end if;
      if not exists (
        select 1 from public.trainer_clients tc
        where tc.trainer_id = uid
          and tc.client_id = client_uuid
          and tc.ended_at is null
      ) then
        perform private.drill_run_fail('Choose a linked client.');
      end if;
      seen_client := seen_client || client_uuid;
      select private.shown_name(p.display_name, 'Client') into display
      from public.profiles p
      where p.id = client_uuid;
      if display is null or display = '' then display := 'Client'; end if;
      insert into public.drill_session_players (
        session_id, line_order, client_id, display_name, manual_expires_at, merged_at
      ) values (
        v_session_id, line_no, client_uuid, display, null, null
      );
    else
      if display = '' or char_length(display) > 80 or position('@' in display) > 0 then
        perform private.drill_run_fail('Enter a player name.');
      end if;
      insert into public.drill_session_players (
        session_id, line_order, client_id, display_name, manual_expires_at, merged_at
      ) values (
        v_session_id, line_no, null, display, ended + interval '48 hours', null
      );
    end if;
  end loop;

  for i in 0..n_tries - 1 loop
    try_row := tries->i;
    if try_row is null or jsonb_typeof(try_row) is distinct from 'object' then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    begin
      pos := coalesce(try_row->>'drillPosition', try_row->>'drill_position', try_row->>'position')::int;
      line_no := coalesce(try_row->>'lineOrder', try_row->>'line_order')::int;
      try_no := coalesce(try_row->>'tryNumber', try_row->>'try_number')::int;
      total_ms := coalesce(try_row->>'totalMs', try_row->>'total_ms')::int;
    exception when others then
      perform private.drill_run_fail('That run could not be saved.');
    end;
    if pos is null or line_no is null or try_no is null or total_ms is null then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    if try_no < 1 or try_no > 9 then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    if total_ms <= 0 or total_ms > 3600000 then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    try_key := pos::text || ':' || line_no::text || ':' || try_no::text;
    if try_key = any (seen_try) then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    seen_try := seen_try || try_key;

    select d.id, d.tries_per_player, d.drill_snapshot
      into v_session_drill_id, tries_cap, snapshot
    from public.drill_session_drills d
    where d.session_id = v_session_id and d.position = pos;
    if v_session_drill_id is null then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    if try_no > tries_cap then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    select p.id into v_player_id
    from public.drill_session_players p
    where p.session_id = v_session_id and p.line_order = line_no;
    if v_player_id is null then
      perform private.drill_run_fail('That run could not be saved.');
    end if;

    segs := snapshot->'segments';
    seg_count := jsonb_array_length(segs);
    if jsonb_typeof(coalesce(try_row->'lapSplitsMs', try_row->'lap_splits_ms')) is distinct from 'array' then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    splits := '{}';
    split_sum := 0;
    split_n := jsonb_array_length(coalesce(try_row->'lapSplitsMs', try_row->'lap_splits_ms'));
    if split_n < 1 or split_n > seg_count or split_n > 80 then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    for j in 0..split_n - 1 loop
      begin
        if jsonb_typeof((coalesce(try_row->'lapSplitsMs', try_row->'lap_splits_ms'))->j) is distinct from 'number' then
          perform private.drill_run_fail('That run could not be saved.');
        end if;
        splits := splits || ((coalesce(try_row->'lapSplitsMs', try_row->'lap_splits_ms'))->>j)::int;
      exception when others then
        perform private.drill_run_fail('That run could not be saved.');
      end;
      if splits[j + 1] is null or splits[j + 1] <= 0 or splits[j + 1] > total_ms then
        perform private.drill_run_fail('That run could not be saved.');
      end if;
      split_sum := split_sum + splits[j + 1];
    end loop;
    -- Stopwatch rounding can leave a small gap between the split sum and the total.
    if abs(split_sum - total_ms) > greatest(250, total_ms / 20) then
      perform private.drill_run_fail('That run could not be saved.');
    end if;

    events := coalesce(try_row->'eventResults', try_row->'event_results', '{}'::jsonb);
    if jsonb_typeof(events) is distinct from 'object' then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
    for ev_key, ev_val in select key, value from jsonb_each_text(events)
    loop
      if ev_key !~ '^[1-9][0-9]*$' then
        perform private.drill_run_fail('That run could not be saved.');
      end if;
      ev_idx := ev_key::int;
      if ev_idx < 1 or ev_idx > seg_count then
        perform private.drill_run_fail('That run could not be saved.');
      end if;
      if ev_val is distinct from 'pass' and ev_val is distinct from 'fail' then
        perform private.drill_run_fail('That run could not be saved.');
      end if;
      seg := segs->(ev_idx - 1);
      ev_text := btrim(coalesce(seg->>'event', ''));
      ev_icon := btrim(coalesce(seg->>'eventIcon', ''));
      if ev_text = '' and ev_icon = '' then
        perform private.drill_run_fail('That run could not be saved.');
      end if;
    end loop;

    insert into public.drill_session_tries (
      session_drill_id, player_id, try_number, total_ms, lap_splits_ms, event_results
    ) values (
      v_session_drill_id, v_player_id, try_no, total_ms, splits, events
    );
  end loop;

  -- Each player may finish early with fewer tries than tries_per_player.
  for i in 1..n_players loop
    select count(*) into tries_here
    from public.drill_session_tries t
    join public.drill_session_players p on p.id = t.player_id
    where p.session_id = v_session_id and p.line_order = i;
    if tries_here > 9 * n_drills then
      perform private.drill_run_fail('That run could not be saved.');
    end if;
  end loop;

  return v_session_id;
exception
  when unique_violation then
    select s.id into existing
    from public.drill_sessions s
    where s.trainer_id = uid and s.run_id = run_key;
    if existing is not null then
      return existing;
    end if;
    raise;
end;
$$;


revoke all on function public.drill_save_run(jsonb) from public, anon, authenticated;
grant execute on function public.drill_save_run(jsonb) to authenticated;

create or replace function public.prepare_account_deletion(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role text;
  v_n integer := 0;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);

  if p_user is null then
    raise exception 'That account was not found.';
  end if;

  select coalesce(p.membership, '') into v_role
  from public.profiles p
  where p.id = p_user;

  if v_role in ('trainer', 'master_trainer') then
    update public.profiles p
      set trainer_left_grace_until = now() + interval '7 days'
    where p.membership = 'free_client'
      and exists (
        select 1
        from public.trainer_clients c
        where c.trainer_id = p_user
          and c.client_id = p.id
          and c.ended_at is null
      )
      and not exists (
        select 1
        from public.trainer_clients other
        where other.client_id = p.id
          and other.trainer_id <> p_user
          and other.ended_at is null
      );
    get diagnostics v_n = row_count;

    delete from public.workout_copies w
    where w.trainer_id = p_user
      and not exists (
        select 1
        from public.profiles owner
        where owner.id = w.owner_id
          and owner.membership = 'free_client'
          and owner.trainer_left_grace_until is not null
          and owner.trainer_left_grace_until > now()
      );
  end if;

  delete from private.hub_events where user_id = p_user;

  return jsonb_build_object('ok', true, 'free_clients', v_n);
end;
$fn$;


revoke all on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;

create or replace function private.purge_ended_account(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.profiles;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  if auth.uid() is not null then
    raise exception 'This cleanup does not run for a signed-in session.';
  end if;
  if p_profile is null then
    return;
  end if;

  select * into v_row
  from public.profiles
  where id = p_profile
  for update;

  if not found then
    return;
  end if;
  if v_row.membership is distinct from 'none' then
    return;
  end if;
  if v_row.membership = 'free_client' then
    return;
  end if;
  if v_row.plan_ended_at is null or v_row.plan_ended_at >= now() - interval '14 days' then
    return;
  end if;

  update public.trainer_clients
    set ended_at = now()
  where ended_at is null
    and (trainer_id = p_profile or client_id = p_profile);

  delete from public.workout_sessions where client_id = p_profile;
  delete from public.workout_sets where client_id = p_profile;
  delete from public.personal_exercises where user_id = p_profile;
  delete from public.shared_dashboards
    where client_id = p_profile or trainer_id = p_profile;

  delete from public.circuit_placement_invites
    where trainer_id = p_profile or client_id = p_profile;
  delete from public.program_entries where owner_id = p_profile;
  delete from public.messages
    where trainer_id = p_profile or client_id = p_profile or sender_id = p_profile;
  delete from public.workout_copies
    where owner_id = p_profile or trainer_id = p_profile;
  delete from public.own_sessions where owner_id = p_profile;
  delete from public.own_workouts where owner_id = p_profile;
  delete from public.account_workout_imports where owner_id = p_profile;
  delete from public.account_workouts where owner_id = p_profile;
  delete from public.calendar_feeds where user_id = p_profile;
  delete from public.dashboard_layouts where user_id = p_profile;
  delete from public.client_info where user_id = p_profile;
  delete from public.nav_seen where user_id = p_profile;
  delete from public.feedback where user_id = p_profile;
  delete from public.verification_requests where user_id = p_profile;
  delete from public.hub_posts where author_id = p_profile;
  delete from public.hub_replies where author_id = p_profile;
  delete from public.hub_reports where reporter_id = p_profile;
  delete from private.hub_events where user_id = p_profile;
  delete from public.circuits where owner_id = p_profile;
  delete from public.circuit_runs where trainer_id = p_profile;
  delete from public.drill_sessions where trainer_id = p_profile;
  delete from public.drill_session_players where client_id = p_profile;
  delete from public.trainer_requests
    where trainer_id = p_profile or client_id = p_profile;
  delete from public.trainer_temp_links
    where trainer_id = p_profile or client_id = p_profile;
  delete from public.invites where trainer_id = p_profile;
  delete from public.beta_reservations where profile_id = p_profile;
  delete from private.trainer_locations where trainer_id = p_profile;
  delete from private.client_locations where client_id = p_profile;

  update public.profiles
    set plan_ended_at = null,
        beta_locked = false,
        listed = false,
        checkout_claim_until = null,
        checkout_claim_plan = null,
        checkout_claim_token = null
  where id = p_profile
    and membership = 'none';
end;
$fn$;



drop table if exists public.drill_session_copies;
drop table if exists public.saved_drill_session_drills;
drop table if exists public.saved_drill_sessions;
drop trigger if exists saved_drill_cleanup_sessions on public.saved_drill_session_drills;
drop function if exists public.drill_session_copies_mine();
drop function if exists public.drill_session_send(jsonb, uuid);
drop function if exists public.saved_drill_sessions_reorder(uuid[]);
drop function if exists public.saved_drill_session_save(uuid, text, uuid[]);
drop function if exists private.saved_drill_cleanup_sessions();
drop function if exists private.drill_session_snapshot(uuid, uuid);
drop function if exists private.drill_session_copy_visible(uuid, uuid);
drop function if exists public.circuit_guest_remove(text);

create or replace function public.program_entry_invitees_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted uuid[];
begin
  if tg_op = 'UPDATE' and new.invitees is not distinct from old.invitees then
    return new;
  end if;

  select coalesce(array_agg(distinct cid), '{}'::uuid[])
    into wanted
  from unnest(coalesce(new.invitees, '{}'::uuid[])) as cid
  where cid is not null;
  new.invitees := wanted;

  if cardinality(wanted) = 0 then
    return new;
  end if;
  -- Migrations and the service role run with no signed-in user, same as
  -- program_entries_guard. A signed-in caller still has to own the row,
  -- be a trainer, and invite only a live linked client.
  if auth.uid() is null then
    return new;
  end if;
  if new.owner_id is distinct from auth.uid() or not public.program_is_trainer(auth.uid()) then
    raise exception 'Only a trainer can invite clients.';
  end if;
  if exists (
    select 1
    from unnest(wanted) as cid
    where not exists (
      select 1
      from public.trainer_clients link
      where link.trainer_id = auth.uid()
        and link.client_id = cid
        and link.ended_at is null
    )
  ) then
    raise exception 'Invite only linked clients.';
  end if;
  return new;
end;
$$;

revoke all on function public.program_entry_invitees_guard() from public, anon;
grant execute on function public.program_entry_invitees_guard() to authenticated;

notify pgrst, 'reload schema';

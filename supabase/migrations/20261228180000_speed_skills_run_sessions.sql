-- Speed Skills finished runs. A Master Trainer saves one completed session.
-- Linked clients can read their own tries. Manual walk-on names expire after 48 hours.
-- This file is not applied by the app. The owner reviews it and applies it
-- once in the Supabase SQL editor. No Edge Function. Safe to run again.
--
-- Writes go through public.drill_save_run and public.drill_merge_manual_player.
-- authenticated has no direct INSERT, UPDATE, or DELETE on these tables.
-- saved_drills stays owner-only.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.drill_sessions (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles (id) on delete cascade,
  run_id text not null,
  status text not null default 'completed' check (status in ('completed')),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  local_date date not null,
  timezone text not null,
  created_at timestamptz not null default now(),
  unique (trainer_id, run_id)
);

create table if not exists public.drill_session_drills (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.drill_sessions (id) on delete cascade,
  position smallint not null check (position between 1 and 20),
  drill_id uuid references public.saved_drills (id) on delete set null,
  drill_name text not null,
  unit text not null check (unit in ('yd', 'm')),
  word text not null check (word in ('lap', 'leg')),
  tries_per_player smallint not null check (tries_per_player between 1 and 9),
  drill_snapshot jsonb not null,
  unique (session_id, position)
);

create table if not exists public.drill_session_players (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.drill_sessions (id) on delete cascade,
  line_order smallint not null check (line_order between 1 and 20),
  client_id uuid references public.profiles (id) on delete cascade,
  display_name text not null,
  manual_expires_at timestamptz,
  merged_at timestamptz,
  unique (session_id, line_order),
  check (
    (client_id is null and manual_expires_at is not null)
    or (client_id is not null and manual_expires_at is null)
  )
);

create unique index if not exists drill_session_players_session_client_uidx
  on public.drill_session_players (session_id, client_id)
  where client_id is not null;

create table if not exists public.drill_session_tries (
  id uuid primary key default gen_random_uuid(),
  session_drill_id uuid not null references public.drill_session_drills (id) on delete cascade,
  player_id uuid not null references public.drill_session_players (id) on delete cascade,
  try_number smallint not null check (try_number between 1 and 9),
  total_ms integer not null check (total_ms > 0 and total_ms <= 3600000),
  lap_splits_ms integer[] not null,
  event_results jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null default now(),
  unique (session_drill_id, player_id, try_number)
);

create index if not exists drill_sessions_trainer_ended_idx
  on public.drill_sessions (trainer_id, ended_at desc);
create index if not exists drill_session_drills_session_idx
  on public.drill_session_drills (session_id, position);
create index if not exists drill_session_players_session_idx
  on public.drill_session_players (session_id, line_order);
create index if not exists drill_session_players_client_idx
  on public.drill_session_players (client_id)
  where client_id is not null;
create index if not exists drill_session_tries_player_idx
  on public.drill_session_tries (player_id);
create index if not exists drill_session_players_manual_exp_idx
  on public.drill_session_players (manual_expires_at)
  where client_id is null;

comment on table public.drill_sessions is
  'One finished Speed Skills run. trainer_id owns the session. run_id makes a retry idempotent.';
comment on table public.drill_session_drills is
  'Drills as they were run. drill_snapshot keeps History stable after a saved drill is edited or deleted.';
comment on table public.drill_session_players is
  'Line order for a run. client_id is null for a + Manual walk-on until merged.';
comment on table public.drill_session_tries is
  'One recorded try: overall time, lap or leg splits, and event Pass/Fail.';

alter table public.drill_sessions enable row level security;
alter table public.drill_session_drills enable row level security;
alter table public.drill_session_players enable row level security;
alter table public.drill_session_tries enable row level security;

revoke all on public.drill_sessions from public, anon, authenticated;
revoke all on public.drill_session_drills from public, anon, authenticated;
revoke all on public.drill_session_players from public, anon, authenticated;
revoke all on public.drill_session_tries from public, anon, authenticated;

grant select on public.drill_sessions to authenticated;
grant select on public.drill_session_drills to authenticated;
grant select on public.drill_session_players to authenticated;
grant select on public.drill_session_tries to authenticated;

-- ---------------------------------------------------------------------------
-- Non-recursive SELECT helpers
-- ---------------------------------------------------------------------------

create or replace function private.drill_session_is_trainer(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and p_session_id is not null
    and exists (
      select 1
      from public.drill_sessions s
      where s.id = p_session_id
        and s.trainer_id = (select auth.uid())
    );
$$;

create or replace function private.drill_session_can_read_client(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and p_session_id is not null
    and exists (
      select 1
      from public.drill_session_players p
      where p.session_id = p_session_id
        and p.client_id is not null
        and (
          p.client_id = (select auth.uid())
          or private.tracking_can_read(p.client_id)
        )
    );
$$;

create or replace function private.drill_session_player_visible(p_player_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and p_player_id is not null
    and exists (
      select 1
      from public.drill_session_players p
      where p.id = p_player_id
        and (
          (
            private.drill_session_is_trainer(p.session_id)
            and (p.manual_expires_at is null or p.manual_expires_at > now())
          )
          or p.client_id = (select auth.uid())
          or (
            p.client_id is not null
            and private.tracking_can_read(p.client_id)
          )
        )
    );
$$;

revoke all on function private.drill_session_is_trainer(uuid) from public, anon, authenticated;
revoke all on function private.drill_session_can_read_client(uuid) from public, anon, authenticated;
revoke all on function private.drill_session_player_visible(uuid) from public, anon, authenticated;
grant execute on function private.drill_session_is_trainer(uuid) to authenticated;
grant execute on function private.drill_session_can_read_client(uuid) to authenticated;
grant execute on function private.drill_session_player_visible(uuid) to authenticated;

drop policy if exists drill_sessions_select on public.drill_sessions;
create policy drill_sessions_select
  on public.drill_sessions
  for select
  to authenticated
  using (
    trainer_id = (select auth.uid())
    or private.drill_session_can_read_client(id)
  );

drop policy if exists drill_session_drills_select on public.drill_session_drills;
create policy drill_session_drills_select
  on public.drill_session_drills
  for select
  to authenticated
  using (
    private.drill_session_is_trainer(session_id)
    or private.drill_session_can_read_client(session_id)
  );

drop policy if exists drill_session_players_select on public.drill_session_players;
create policy drill_session_players_select
  on public.drill_session_players
  for select
  to authenticated
  using (
    (
      private.drill_session_is_trainer(session_id)
      and (manual_expires_at is null or manual_expires_at > now())
    )
    or client_id = (select auth.uid())
    or (
      client_id is not null
      and private.tracking_can_read(client_id)
    )
  );

drop policy if exists drill_session_tries_select on public.drill_session_tries;
create policy drill_session_tries_select
  on public.drill_session_tries
  for select
  to authenticated
  using (private.drill_session_player_visible(player_id));

-- ---------------------------------------------------------------------------
-- Save a finished run
-- ---------------------------------------------------------------------------

create or replace function private.drill_run_fail(p_msg text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  raise exception '%', p_msg using errcode = '22023';
end;
$$;

revoke all on function private.drill_run_fail(text) from public, anon, authenticated;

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

-- ---------------------------------------------------------------------------
-- Merge a walk-on into a linked client
-- ---------------------------------------------------------------------------

create or replace function public.drill_merge_manual_player(p_player_id uuid, p_client_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  player public.drill_session_players;
  session public.drill_sessions;
  shown text;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if not private.is_approved(uid) or not private.can_build_drills() then
    raise exception 'Speed drills are part of Master Trainer.' using errcode = '42501';
  end if;
  if p_player_id is null or p_client_id is null then
    return false;
  end if;
  if p_client_id = uid then
    raise exception 'A run cannot include Self.' using errcode = '22023';
  end if;

  select * into player
  from public.drill_session_players
  where id = p_player_id
  for update;
  if not found then
    return false;
  end if;
  select * into session
  from public.drill_sessions
  where id = player.session_id
  for update;
  if not found or session.trainer_id is distinct from uid then
    return false;
  end if;
  if player.client_id is not null then
    return false;
  end if;
  if player.manual_expires_at is null or player.manual_expires_at <= now() then
    return false;
  end if;
  if not exists (
    select 1 from public.trainer_clients tc
    where tc.trainer_id = uid
      and tc.client_id = p_client_id
      and tc.ended_at is null
  ) then
    raise exception 'Choose a linked client.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.drill_session_players p
    where p.session_id = player.session_id
      and p.client_id = p_client_id
  ) then
    raise exception 'That client is already in this line.' using errcode = '22023';
  end if;

  select private.shown_name(p.display_name, 'Client') into shown
  from public.profiles p
  where p.id = p_client_id;
  if shown is null or btrim(shown) = '' or position('@' in shown) > 0 then
    shown := 'Client';
  end if;

  update public.drill_session_players
    set client_id = p_client_id,
        display_name = shown,
        manual_expires_at = null,
        merged_at = now()
  where id = player.id
    and client_id is null;

  return found;
end;
$$;

revoke all on function public.drill_merge_manual_player(uuid, uuid) from public, anon, authenticated;
grant execute on function public.drill_merge_manual_player(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Empty-session cleanup and 48-hour manual purge
-- ---------------------------------------------------------------------------

create or replace function private.drill_session_drop_if_empty()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.session_id is null then
    return old;
  end if;
  -- Parent session may already be gone during ON DELETE CASCADE.
  if not exists (
    select 1 from public.drill_sessions s where s.id = old.session_id
  ) then
    return old;
  end if;
  if not exists (
    select 1 from public.drill_session_players p where p.session_id = old.session_id
  ) then
    delete from public.drill_sessions s where s.id = old.session_id;
  end if;
  return old;
end;
$$;

revoke all on function private.drill_session_drop_if_empty() from public, anon, authenticated;

drop trigger if exists drill_session_players_drop_empty on public.drill_session_players;
create trigger drill_session_players_drop_empty
  after delete on public.drill_session_players
  for each row execute function private.drill_session_drop_if_empty();

create or replace function private.purge_expired_drill_manuals()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.drill_session_players
  where client_id is null
    and manual_expires_at <= now();

  delete from public.drill_sessions s
  where not exists (
    select 1 from public.drill_session_players p where p.session_id = s.id
  );
end;
$$;

revoke all on function private.purge_expired_drill_manuals() from public, anon, authenticated;

do $cron$
begin
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception when others then
    raise notice 'pg_cron create skipped: %', sqlerrm;
  end;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (
      select 1
      from cron.job
      where jobname = 'purge-expired-drill-manuals'
        and schedule = '0 * * * *'
        and btrim(command) = 'select private.purge_expired_drill_manuals()'
    ) then
      if exists (
        select 1 from cron.job where jobname = 'purge-expired-drill-manuals'
      ) then
        perform cron.unschedule('purge-expired-drill-manuals');
      end if;
      perform cron.schedule(
        'purge-expired-drill-manuals',
        '0 * * * *',
        'select private.purge_expired_drill_manuals()'
      );
    end if;
  end if;
exception when others then
  raise notice 'purge-expired-drill-manuals pg_cron schedule skipped: %', sqlerrm;
end
$cron$;

-- Same cleanup as 20261202150000_beta_pricing_mode.sql, plus Speed Skills rows.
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

notify pgrst, 'reload schema';

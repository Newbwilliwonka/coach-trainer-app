-- Speed Skills saved sessions, calendar snapshots, and sent copies.
-- Apply once in the Supabase SQL editor AFTER 20261229010000_stripe_event_claim.sql.
-- Do not run this from the app. This file is not applied to the live project from this PR.
-- Safe to run again.

create table if not exists public.saved_drill_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint saved_drill_sessions_name_len
    check (char_length(name) >= 1 and char_length(name) <= 80),
  constraint saved_drill_sessions_sort
    check (sort_order >= 0 and sort_order <= 1000000)
);

create table if not exists public.saved_drill_session_drills (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.saved_drill_sessions(id) on delete cascade,
  drill_id uuid not null references public.saved_drills(id) on delete cascade,
  position smallint not null,
  constraint saved_drill_session_drills_pos
    check (position >= 1 and position <= 20),
  constraint saved_drill_session_drills_session_pos_key
    unique (session_id, position) deferrable initially deferred,
  constraint saved_drill_session_drills_session_drill_key
    unique (session_id, drill_id)
);

create table if not exists public.drill_session_copies (
  id uuid primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  trainer_id uuid references public.profiles(id) on delete set null,
  source_session_id uuid references public.saved_drill_sessions(id) on delete set null,
  name text not null,
  drills jsonb not null,
  created_at timestamptz not null default now(),
  constraint drill_session_copies_distinct_pair check (owner_id <> trainer_id),
  constraint drill_session_copies_name_len check (char_length(name) >= 1 and char_length(name) <= 80),
  constraint drill_session_copies_drills_valid check (
    jsonb_typeof(drills) = 'array'
    and jsonb_array_length(drills) >= 1
    and jsonb_array_length(drills) <= 20
    and octet_length(drills::text) <= 2000000
  )
);

create index if not exists saved_drill_sessions_owner_sort_idx
  on public.saved_drill_sessions (owner_id, sort_order, created_at);
create index if not exists saved_drill_session_drills_drill_idx
  on public.saved_drill_session_drills (drill_id);
create index if not exists drill_session_copies_owner_created_idx
  on public.drill_session_copies (owner_id, created_at desc);
create index if not exists drill_session_copies_trainer_idx
  on public.drill_session_copies (trainer_id)
  where trainer_id is not null;
create index if not exists drill_session_copies_source_idx
  on public.drill_session_copies (source_session_id)
  where source_session_id is not null;

alter table public.saved_drill_sessions enable row level security;
alter table public.saved_drill_session_drills enable row level security;
alter table public.drill_session_copies enable row level security;

revoke all on table public.saved_drill_sessions from public, anon, authenticated;
revoke all on table public.saved_drill_session_drills from public, anon, authenticated;
revoke all on table public.drill_session_copies from public, anon, authenticated;

grant select, delete on table public.saved_drill_sessions to authenticated;
grant select on table public.saved_drill_session_drills to authenticated;
grant select on table public.drill_session_copies to authenticated;

drop policy if exists saved_drill_sessions_select on public.saved_drill_sessions;
create policy saved_drill_sessions_select
  on public.saved_drill_sessions
  for select
  to authenticated
  using (
    owner_id = (select auth.uid())
    and (select private.is_approved((select auth.uid())))
    and private.can_build_drills()
  );

drop policy if exists saved_drill_sessions_delete on public.saved_drill_sessions;
create policy saved_drill_sessions_delete
  on public.saved_drill_sessions
  for delete
  to authenticated
  using (
    owner_id = (select auth.uid())
    and (select private.is_approved((select auth.uid())))
  );

drop policy if exists saved_drill_session_drills_select on public.saved_drill_session_drills;
create policy saved_drill_session_drills_select
  on public.saved_drill_session_drills
  for select
  to authenticated
  using (
    exists (
      select 1 from public.saved_drill_sessions s
      where s.id = session_id and s.owner_id = (select auth.uid())
    )
    and (select private.is_approved((select auth.uid())))
    and private.can_build_drills()
  );

create or replace function private.drill_session_copy_visible(p_trainer uuid, p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_owner is not null
    and p_owner = (select auth.uid())
    and (
      public.workout_linked(p_trainer, p_owner)
      or (
        p_trainer is null
        and exists (
          select 1
          from public.profiles me
          where me.id = p_owner
            and (
              (me.trainer_left_grace_until is not null and me.trainer_left_grace_until > now())
              or me.membership in ('enthusiast', 'trainer', 'master_trainer')
              or exists (
                select 1 from public.trainer_clients tc
                where tc.client_id = p_owner and tc.ended_at is null
              )
            )
        )
      )
    );
$$;

revoke all on function private.drill_session_copy_visible(uuid, uuid) from public, anon, authenticated;
grant execute on function private.drill_session_copy_visible(uuid, uuid) to authenticated;

drop policy if exists drill_session_copies_select_own on public.drill_session_copies;
create policy drill_session_copies_select_own
  on public.drill_session_copies
  for select
  to authenticated
  using (
    owner_id = (select auth.uid())
    and (select private.is_approved((select auth.uid())))
    and private.drill_session_copy_visible(trainer_id, owner_id)
  );

drop policy if exists drill_session_copies_select_trainer on public.drill_session_copies;
create policy drill_session_copies_select_trainer
  on public.drill_session_copies
  for select
  to authenticated
  using (
    trainer_id = (select auth.uid())
    and (select private.is_approved((select auth.uid())))
    and public.workout_linked((select auth.uid()), owner_id)
  );

create or replace function private.drill_session_snapshot(p_session uuid, p_owner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_drills jsonb;
begin
  select jsonb_agg(
    jsonb_build_object(
      'id', d.id,
      'name', d.name,
      'unit', d.unit,
      'data', d.data
    )
    order by sd.position
  )
  into v_drills
  from public.saved_drill_session_drills sd
  join public.saved_drills d on d.id = sd.drill_id and d.owner_id = p_owner
  where sd.session_id = p_session;

  if v_drills is null
     or jsonb_typeof(v_drills) is distinct from 'array'
     or jsonb_array_length(v_drills) < 1
     or jsonb_array_length(v_drills) > 20
     or octet_length(v_drills::text) > 2000000 then
    raise exception 'That session could not be saved.';
  end if;
  return v_drills;
end;
$$;

revoke all on function private.drill_session_snapshot(uuid, uuid) from public, anon, authenticated;

create or replace function private.saved_drill_cleanup_sessions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  remaining int;
begin
  if exists (select 1 from public.saved_drills d where d.id = old.drill_id) then
    return old;
  end if;

  perform 1 from public.saved_drill_sessions s where s.id = old.session_id for update;
  if not found then
    return old;
  end if;

  select count(*) into remaining
  from public.saved_drill_session_drills
  where session_id = old.session_id;

  if remaining = 0 then
    delete from public.saved_drill_sessions where id = old.session_id;
    return old;
  end if;

  update public.saved_drill_session_drills sd
  set position = numbered.pos
  from (
    select id, row_number() over (order by position) as pos
    from public.saved_drill_session_drills
    where session_id = old.session_id
  ) numbered
  where sd.id = numbered.id;

  update public.saved_drill_sessions
  set updated_at = now()
  where id = old.session_id;

  return old;
end;
$$;

revoke all on function private.saved_drill_cleanup_sessions() from public, anon, authenticated;

drop trigger if exists saved_drill_cleanup_sessions on public.saved_drill_session_drills;
create trigger saved_drill_cleanup_sessions
  after delete on public.saved_drill_session_drills
  for each row execute function private.saved_drill_cleanup_sessions();

create or replace function public.saved_drill_session_save(p_id uuid, p_name text, p_drill_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  clean text;
  n int;
  next_sort int;
  new_id uuid;
  drill_uuid uuid;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if not private.is_approved(uid) then
    raise exception 'Choose a plan to continue.' using errcode = '42501';
  end if;
  if not private.can_build_drills() then
    raise exception 'Speed drills are part of Master Trainer.' using errcode = '42501';
  end if;

  clean := btrim(coalesce(p_name, ''));
  if clean = '' or position('@' in clean) > 0 then
    raise exception 'Name this session.';
  end if;
  if char_length(clean) > 80 then
    raise exception 'That name is too long.';
  end if;

  if p_drill_ids is null then
    raise exception 'Pick at least one drill.';
  end if;
  n := coalesce(array_length(p_drill_ids, 1), 0);
  if n < 1 or n > 20 then
    raise exception 'Pick at least one drill.';
  end if;
  if exists (select 1 from unnest(p_drill_ids) as d(id) where d.id is null) then
    raise exception 'That session could not be saved.';
  end if;
  if (select count(*) from (select distinct unnest(p_drill_ids)) as u) is distinct from n then
    raise exception 'That session could not be saved.';
  end if;

  for drill_uuid in
    select d.id from public.saved_drills d
    where d.id = any (p_drill_ids) and d.owner_id = uid
    order by d.id
    for share
  loop
    null;
  end loop;

  if (
    select count(*) from public.saved_drills d
    where d.id = any (p_drill_ids) and d.owner_id = uid
  ) is distinct from n then
    raise exception 'That session could not be saved.';
  end if;

  if p_id is null then
    select coalesce(max(sort_order), -1) + 1 into next_sort
    from public.saved_drill_sessions
    where owner_id = uid;
    insert into public.saved_drill_sessions (owner_id, name, sort_order)
    values (uid, clean, next_sort)
    returning id into new_id;
  else
    select s.id into new_id
    from public.saved_drill_sessions s
    where s.id = p_id and s.owner_id = uid
    for update;
    if new_id is null then
      raise exception 'You can only change your own session.';
    end if;
    update public.saved_drill_sessions
    set name = clean, updated_at = now()
    where id = new_id;
    delete from public.saved_drill_session_drills where session_id = new_id;
  end if;

  insert into public.saved_drill_session_drills (session_id, drill_id, position)
  select new_id, ordered.id, ordered.pos
  from unnest(p_drill_ids) with ordinality as ordered(id, pos);

  return new_id;
end;
$$;

create or replace function public.saved_drill_sessions_reorder(ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
  owned int;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if not private.is_approved((select auth.uid())) then
    raise exception 'Choose a plan to continue.' using errcode = '42501';
  end if;
  if not private.can_build_drills() then
    raise exception 'Speed drills are part of Master Trainer.' using errcode = '42501';
  end if;
  if ids is null then
    raise exception 'That order could not be saved.';
  end if;
  n := coalesce(array_length(ids, 1), 0);
  if n > 0 and (
    select count(*) from (select distinct unnest(ids)) as unique_ids
  ) is distinct from n then
    raise exception 'That order could not be saved.';
  end if;
  select count(*) into owned
  from public.saved_drill_sessions
  where owner_id = (select auth.uid());
  if owned is distinct from n then
    raise exception 'That order could not be saved.';
  end if;
  if n > 0 and exists (
    select 1
    from unnest(ids) as wanted(id)
    where not exists (
      select 1
      from public.saved_drill_sessions as sess
      where sess.id = wanted.id
        and sess.owner_id = (select auth.uid())
    )
  ) then
    raise exception 'You can only change your own session.';
  end if;
  update public.saved_drill_sessions as sess
  set sort_order = ordered.pos - 1
  from unnest(ids) with ordinality as ordered(id, pos)
  where sess.id = ordered.id
    and sess.owner_id = (select auth.uid());
end;
$$;

create or replace function public.drill_session_send(p_deliveries jsonb, p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_name text;
  v_drills jsonb;
  item jsonb;
  copy_id uuid;
  client_id uuid;
  seen_clients uuid[] := '{}';
  seen_ids uuid[] := '{}';
  n int := 0;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if not private.is_approved(uid) then
    raise exception 'Choose a plan to continue.' using errcode = '42501';
  end if;
  if not private.can_build_drills() then
    raise exception 'Speed drills are part of Master Trainer.' using errcode = '42501';
  end if;
  if p_session_id is null or not exists (
    select 1 from public.saved_drill_sessions s
    where s.id = p_session_id and s.owner_id = uid
  ) then
    raise exception 'That session could not be sent.';
  end if;

  select s.name into v_name
  from public.saved_drill_sessions s
  where s.id = p_session_id and s.owner_id = uid;

  v_drills := private.drill_session_snapshot(p_session_id, uid);

  if jsonb_typeof(p_deliveries) is distinct from 'array'
     or jsonb_array_length(p_deliveries) < 1
     or jsonb_array_length(p_deliveries) > 30 then
    raise exception 'Choose a linked client.';
  end if;

  for item in select value from jsonb_array_elements(p_deliveries)
  loop
    begin
      copy_id := (item->>'id')::uuid;
      client_id := (item->>'clientId')::uuid;
    exception
      when invalid_text_representation then
        raise exception 'Choose a linked client.';
    end;
    if copy_id is null or client_id is null
       or client_id = uid
       or client_id = any (seen_clients)
       or copy_id = any (seen_ids) then
      raise exception 'Choose a linked client.';
    end if;
    seen_clients := seen_clients || client_id;
    seen_ids := seen_ids || copy_id;
    if not public.workout_linked(uid, client_id) then
      raise exception 'Choose a linked client.';
    end if;
    insert into public.drill_session_copies (id, owner_id, trainer_id, source_session_id, name, drills)
    values (copy_id, client_id, uid, p_session_id, v_name, v_drills)
    on conflict (id) do nothing;
    if not exists (
      select 1 from public.drill_session_copies c
      where c.id = copy_id and c.owner_id = client_id and c.trainer_id = uid
    ) then
      raise exception 'Could not send that session.';
    end if;
    n := n + 1;
  end loop;

  return jsonb_build_object('name', v_name, 'count', n);
end;
$$;

create or replace function public.drill_session_copies_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  if not private.is_approved(uid) then
    raise exception 'Choose a plan to continue.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'drills', c.drills,
      'sourceTrainerId', c.trainer_id,
      'sourceTrainerName', private.shown_name(p.display_name, 'your trainer'),
      'sourceTrainerVerified', coalesce(
        p.membership = 'master_trainer'
        and p.verified_until is not null
        and p.verified_until >= current_date,
        false
      ),
      'sourceSessionId', c.source_session_id,
      'createdAt', c.created_at
    ) order by c.created_at desc)
    from public.drill_session_copies c
    left join public.profiles p on p.id = c.trainer_id
    where c.owner_id = uid
      and (
        public.workout_linked(c.trainer_id, uid)
        or (
          c.trainer_id is null
          and exists (
            select 1
            from public.profiles me
            where me.id = uid
              and (
                (me.trainer_left_grace_until is not null and me.trainer_left_grace_until > now())
                or me.membership in ('enthusiast', 'trainer', 'master_trainer')
                or exists (
                  select 1 from public.trainer_clients tc
                  where tc.client_id = uid and tc.ended_at is null
                )
              )
          )
        )
      )
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.saved_drill_session_save(uuid, text, uuid[]) from public, anon, authenticated;
revoke all on function public.saved_drill_sessions_reorder(uuid[]) from public, anon, authenticated;
revoke all on function public.drill_session_send(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.drill_session_copies_mine() from public, anon, authenticated;
grant execute on function public.saved_drill_session_save(uuid, text, uuid[]) to authenticated;
grant execute on function public.saved_drill_sessions_reorder(uuid[]) to authenticated;
grant execute on function public.drill_session_send(jsonb, uuid) to authenticated;
grant execute on function public.drill_session_copies_mine() to authenticated;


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
  if octet_length(p_run::text) > 2 * 1024 * 1024 then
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

create or replace function public.program_entries_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_is boolean := false;
  existing public.program_entries;
  session_text text;
  session_uuid uuid;
  snap jsonb;
  session_name text;
begin
  -- Guest circuit removal (circuit_guest_remove). Only lets the invited
  -- Enthusiast drop their own id from invitees. Every other column stays.
  if tg_op = 'UPDATE'
     and coalesce(current_setting('cta.guest_circuit_remove', true), '') = 'on'
     and auth.uid() is not null
     and auth.uid() = any (coalesce(old.invitees, '{}'::uuid[]))
     and new.invitees is not distinct from array_remove(old.invitees, auth.uid())
     and new.id is not distinct from old.id
     and new.owner_id is not distinct from old.owner_id
     and new.local_id is not distinct from old.local_id
     and new.workout_local_id is not distinct from old.workout_local_id
     and new.workout_name is not distinct from old.workout_name
     and new.items is not distinct from old.items
     and new.day is not distinct from old.day
     and new.presence is not distinct from old.presence
     and new.starts_at is not distinct from old.starts_at
     and new.ends_at is not distinct from old.ends_at then
    new.author_id := old.author_id;
    new.updated_at := now();
    return new;
  end if;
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
  elsif tg_op = 'UPDATE' then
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
  elsif tg_op = 'DELETE' then
    if not public.program_can_write(old.owner_id) then
      raise exception 'You cannot remove workouts from this calendar.';
    end if;
    return old;
  else
    return null;
  end if;

  -- Items 1 and 6: on their own calendar, someone who is not a Master Trainer
  -- (or admin) may only delete a Speed Skills session or a circuit. No
  -- scheduling, retiming, moving, presence change, or edit. DELETE returned above.
  -- author_id is not used: every update rewrites it to the caller.
  if tg_op in ('INSERT', 'UPDATE')
     and new.owner_id = auth.uid()
     and not private.can_build_drills()
     and (
       exists (
         select 1 from jsonb_array_elements(case when jsonb_typeof(new.items) = 'array' then new.items else '[]'::jsonb end) item
         where item->>'source' in ('drill_session', 'circuit')
       )
       or (
         tg_op = 'UPDATE'
         and exists (
           select 1 from jsonb_array_elements(case when jsonb_typeof(old.items) = 'array' then old.items else '[]'::jsonb end) item
           where item->>'source' in ('drill_session', 'circuit')
         )
       )
     ) then
    raise exception 'Only your Master Trainer can change this.';
  end if;

  -- Item 5: circuits and Speed Skills sessions are always Trainer present.
  if jsonb_typeof(new.items) = 'array'
     and exists (
       select 1 from jsonb_array_elements(new.items) item
       where item->>'source' in ('circuit', 'drill_session')
     ) then
    new.presence := 'trainer';
  end if;

  -- Speed Skills session entries. Runs only for a signed-in caller, after the
  -- existing write checks. Upsert fires BEFORE INSERT even when the row exists.
  if jsonb_typeof(new.items) = 'array' then
    select exists (
      select 1
      from jsonb_array_elements(new.items) as item
      where item->>'source' = 'drill_session'
    ) into new_is;
  end if;

  if tg_op = 'UPDATE' then
    existing := old;
  else
    select * into existing
    from public.program_entries
    where owner_id = new.owner_id
      and local_id = new.local_id;
  end if;

  if existing.id is not null
     and jsonb_typeof(existing.items) = 'array'
     and exists (
       select 1
       from jsonb_array_elements(existing.items) as item
       where item->>'source' = 'drill_session'
     )
     and new_is
     and (existing.items->0->>'sessionId') is not distinct from (new.items->0->>'sessionId') then
    new.items := existing.items;
    new.workout_name := existing.workout_name;
    new.workout_local_id := existing.workout_local_id;
    new.invitees := '{}'::uuid[];
    return new;
  end if;

  if new_is then
    if not private.is_approved(auth.uid()) or not private.can_build_drills() then
      raise exception 'Speed drills are part of Master Trainer.';
    end if;
    if jsonb_typeof(new.items) is distinct from 'array' or jsonb_array_length(new.items) <> 1 then
      raise exception 'That session could not be scheduled.';
    end if;
    session_text := btrim(coalesce(new.items->0->>'sessionId', ''));
    if session_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'That session could not be scheduled.';
    end if;
    session_uuid := session_text::uuid;
    if not exists (
      select 1 from public.saved_drill_sessions s
      where s.id = session_uuid and s.owner_id = auth.uid()
    ) then
      raise exception 'That session could not be scheduled.';
    end if;
    snap := private.drill_session_snapshot(session_uuid, auth.uid());
    select s.name into session_name
    from public.saved_drill_sessions s
    where s.id = session_uuid and s.owner_id = auth.uid();
    new.items := jsonb_build_array(jsonb_build_object(
      'source', 'drill_session',
      'sessionId', session_uuid::text,
      'drills', snap
    ));
    new.workout_name := session_name;
    new.workout_local_id := session_uuid::text;
    new.invitees := '{}'::uuid[];
    return new;
  end if;

  if existing.id is not null
     and jsonb_typeof(existing.items) = 'array'
     and exists (
       select 1
       from jsonb_array_elements(existing.items) as item
       where item->>'source' = 'drill_session'
     )
     and not new_is then
    if not private.can_build_drills() then
      raise exception 'Speed drills are part of Master Trainer.';
    end if;
  end if;
  return new;
end;
$$;

update public.program_entries e
set presence = 'trainer'
where e.presence = 'solo'
  and jsonb_typeof(e.items) = 'array'
  and exists (select 1 from jsonb_array_elements(e.items) i where i->>'source' in ('circuit', 'drill_session'));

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

    workouts := coalesce(workouts, 0) + coalesce((
      select count(*)::int
      from public.drill_session_copies sc
      where sc.owner_id = uid
        and (seen.workouts_at is null or sc.created_at > seen.workouts_at)
        and (
          public.workout_linked(sc.trainer_id, uid)
          or sc.trainer_id is null
        )
    ), 0);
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

    delete from public.drill_session_copies sc
    where sc.trainer_id = p_user
      and not exists (
        select 1
        from public.profiles owner
        where owner.id = sc.owner_id
          and owner.membership = 'free_client'
          and owner.trainer_left_grace_until is not null
          and owner.trainer_left_grace_until > now()
      );
  end if;

  delete from private.hub_events where user_id = p_user;

  return jsonb_build_object('ok', true, 'free_clients', v_n);
end;
$fn$;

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
  delete from public.saved_drill_sessions where owner_id = p_profile;
  delete from public.drill_session_copies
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

  -- Guest circuit removal: the invited Enthusiast drops only their own id.
  if tg_op = 'UPDATE'
     and coalesce(current_setting('cta.guest_circuit_remove', true), '') = 'on'
     and auth.uid() is not null
     and auth.uid() = any (coalesce(old.invitees, '{}'::uuid[]))
     and new.invitees is not distinct from array_remove(old.invitees, auth.uid()) then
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

create or replace function public.circuit_guest_remove(p_placement text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  changed int;
begin
  if auth.uid() is null then
    raise exception 'Sign in to remove that circuit.';
  end if;
  if not public.share_is_enthusiast(auth.uid()) then
    raise exception 'That circuit could not be removed.';
  end if;
  if p_placement is null or char_length(btrim(p_placement)) not between 1 and 80 then
    raise exception 'That circuit was not found.';
  end if;

  perform set_config('cta.guest_circuit_remove', 'on', true);
  update public.program_entries e
  set invitees = array_remove(e.invitees, auth.uid())
  where e.local_id = btrim(p_placement)
    and e.owner_id <> auth.uid()
    and auth.uid() = any (e.invitees)
    and exists (
      select 1
      from public.circuit_placement_invites inv
      where inv.trainer_id = e.owner_id
        and inv.placement_id = e.local_id
        and inv.client_id = auth.uid()
    )
    and exists (
      select 1
      from public.trainer_clients link
      where link.trainer_id = e.owner_id
        and link.client_id = auth.uid()
        and link.ended_at is null
    )
    and exists (
      select 1
      from jsonb_array_elements(case when jsonb_typeof(e.items) = 'array' then e.items else '[]'::jsonb end) item
      where item->>'source' = 'circuit'
    );
  get diagnostics changed = row_count;
  perform set_config('cta.guest_circuit_remove', 'off', true);

  if changed = 0 then
    raise exception 'That circuit was not found.';
  end if;
end;
$$;

revoke all on function public.circuit_guest_remove(text) from public, anon;
grant execute on function public.circuit_guest_remove(text) to authenticated;

revoke all on function public.drill_save_run(jsonb) from public, anon, authenticated;
grant execute on function public.drill_save_run(jsonb) to authenticated;

revoke all on function public.program_entries_guard() from public, anon;
grant execute on function public.program_entries_guard() to authenticated;

revoke all on function public.program_entry_invitees_guard() from public, anon;
grant execute on function public.program_entry_invitees_guard() to authenticated;

revoke all on function public.nav_badges() from public, anon, authenticated;
grant execute on function public.nav_badges() to authenticated;

revoke all on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;

do $pub$
begin
  if exists (
    select 1 from pg_publication
    where pubname = 'supabase_realtime' and not puballtables
  ) then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'drill_session_copies'
    ) then
      alter publication supabase_realtime add table public.drill_session_copies;
    end if;
  end if;
end
$pub$;

notify pgrst, 'reload schema';

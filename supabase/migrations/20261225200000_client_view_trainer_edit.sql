-- Trainer view and edit of a linked client's Height, Weight, and Goals.
-- Apply once in the Supabase SQL editor AFTER 20261225180000_public_profile.sql.
-- Do not run this from the app. Do not deploy an Edge Function.
-- Safe to run again.
--
-- What it adds
--   public.client_info_trainer_can_write(uuid): live trainer_clients link,
--     approved Trainer or Master Trainer (or admin). Never trainer_temp_links.
--   public.client_info_guard(): trainers may insert/update a linked client's
--     row, but birthday and sex stay client-only. Direct table RLS stays
--     self-only. DELETE stays owner-only.
--   public.share_status(uuid): same active-link gate and return fields, plus
--     bio, city, state, and onlineOnly. Never latitude, longitude, or email.
--   public.trainer_save_client_info(uuid, jsonb): whitelist height_cm,
--     weight_kg, goals, and goals_other. Birthday and sex are never written.

create or replace function public.client_info_trainer_can_write(p_client uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select
    (select auth.uid()) is not null
    and p_client is not null
    and private.is_approved((select auth.uid()))
    and (
      private.is_admin()
      or exists (
        select 1
        from public.profiles me
        where me.id = (select auth.uid())
          and (
            me.membership in ('trainer', 'master_trainer')
            or public.invite_role(me) in ('trainer', 'master_trainer')
          )
      )
    )
    and exists (
      select 1
      from public.trainer_clients link
      where link.trainer_id = (select auth.uid())
        and link.client_id = p_client
        and link.ended_at is null
    );
$function$;

revoke all on function public.client_info_trainer_can_write(uuid) from public, anon, authenticated;
grant execute on function public.client_info_trainer_can_write(uuid) to authenticated;

create or replace function public.client_info_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  goal text;
  allowed text[] := array[
    'Weight or fat loss',
    'Building strength and muscle',
    'General health and fitness',
    'Mobility or pain relief',
    'Athletic performance',
    'Other'
  ];
  uid uuid := (select auth.uid());
begin
  if tg_op = 'DELETE' then
    if uid is not null and old.user_id is distinct from uid then
      raise exception 'Only you can change your client info.';
    end if;
    return old;
  end if;

  if uid is not null
     and new.user_id is distinct from uid
     and not public.client_info_trainer_can_write(new.user_id) then
    raise exception 'Only you can change your client info.';
  end if;
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'That client info cannot be reassigned.';
  end if;

  if uid is not null and new.user_id is distinct from uid then
    if tg_op = 'INSERT' and (new.birthday is not null or new.sex is not null) then
      raise exception 'Only you can change your client info.';
    end if;
    if tg_op = 'UPDATE' and (
      new.birthday is distinct from old.birthday
      or new.sex is distinct from old.sex
    ) then
      raise exception 'Only you can change your client info.';
    end if;
  end if;

  if new.sex is not null and new.sex not in ('male', 'female') then
    raise exception 'Choose Male or Female.';
  end if;
  if new.birthday is not null and new.birthday > current_date then
    raise exception 'Birthday cannot be in the future.';
  end if;

  if new.goals_other is not null then
    new.goals_other := btrim(new.goals_other);
    if new.goals_other = '' then
      new.goals_other := null;
    end if;
  end if;
  if new.goals_other is not null and char_length(new.goals_other) > 120 then
    raise exception 'Other goals can be at most 120 characters.';
  end if;
  if new.goals_other is not null and position('@' in new.goals_other) > 0 then
    raise exception 'Other goals cannot include an email.';
  end if;

  if new.goals is null then
    new.goals := '{}';
  end if;
  foreach goal in array new.goals loop
    if goal is null or not (goal = any (allowed)) then
      raise exception 'Choose a goal from the list.';
    end if;
  end loop;

  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function public.client_info_guard() from public, anon, authenticated;

comment on table public.client_info is
  'Optional body and goal notes. The person can change the row. A linked trainer can change height, weight, and goals.';

create or replace function public.share_status(p_client uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  me public.profiles;
  client public.profiles;
  enthusiast boolean;
  pin_city text;
  pin_region text;
  city_val text;
  state_val text;
  online_flag boolean := false;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved(uid) then raise exception 'Choose a plan to continue.'; end if;
  select * into me from public.profiles where id = uid;
  if not found or public.invite_role(me) is null then
    raise exception 'Only a trainer can view a client.';
  end if;
  if p_client is null or not exists (
    select 1 from public.trainer_clients
    where trainer_id = uid and client_id = p_client and ended_at is null
  ) then
    raise exception 'There is no connection.';
  end if;
  select * into client from public.profiles where id = p_client;
  if not found then raise exception 'There is no connection.'; end if;
  enthusiast := coalesce(client.membership, '') = 'enthusiast'
    or coalesce(client.intended_plan, '') = 'enthusiast';

  select loc.city, loc.region
    into pin_city, pin_region
  from private.client_locations loc
  where loc.client_id = p_client
  limit 1;

  city_val := nullif(btrim(coalesce(pin_city, '')), '');
  state_val := nullif(btrim(coalesce(pin_region, '')), '');
  if city_val is null and state_val is null then
    city_val := nullif(btrim(coalesce(client.city, '')), '');
    state_val := nullif(btrim(coalesce(client.state, '')), '');
  end if;

  if coalesce(client.online_only, false) then
    online_flag := true;
    city_val := null;
    state_val := null;
  end if;

  return jsonb_build_object(
    'linked', true,
    'enthusiast', enthusiast,
    'shared', enthusiast and client.share_with_trainer,
    'name', private.shown_name(client.display_name, case when enthusiast then 'Enthusiast' else 'Client' end),
    'avatarPath', client.avatar_path,
    'plan', case when enthusiast then 'Enthusiast' else 'Free Client' end,
    'bio', nullif(btrim(coalesce(client.bio, '')), ''),
    'city', city_val,
    'state', state_val,
    'onlineOnly', online_flag
  );
end;
$function$;

revoke all on function public.share_status(uuid) from public, anon, authenticated;
grant execute on function public.share_status(uuid) to authenticated;

create or replace function public.trainer_save_client_info(p_client uuid, p_fields jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  saved public.client_info;
  v_height numeric;
  v_weight numeric;
  v_goals text[];
  v_other text;
  has_height boolean := false;
  has_weight boolean := false;
  has_goals boolean := false;
  has_other boolean := false;
begin
  if uid is null then
    raise exception 'Sign in first.';
  end if;
  if not private.is_approved(uid) then
    raise exception 'Only you can change your client info.';
  end if;
  if p_client is null or p_client is not distinct from uid then
    raise exception 'Only you can change your client info.';
  end if;
  if not public.client_info_trainer_can_write(p_client) then
    raise exception 'Only you can change your client info.';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' then
    raise exception 'Could not save client info.';
  end if;

  if p_fields ? 'height_cm' then
    has_height := true;
    if jsonb_typeof(p_fields->'height_cm') = 'null' then
      v_height := null;
    else
      v_height := nullif(btrim(p_fields->>'height_cm'), '')::numeric;
    end if;
  end if;
  if p_fields ? 'weight_kg' then
    has_weight := true;
    if jsonb_typeof(p_fields->'weight_kg') = 'null' then
      v_weight := null;
    else
      v_weight := nullif(btrim(p_fields->>'weight_kg'), '')::numeric;
    end if;
  end if;
  if p_fields ? 'goals' then
    has_goals := true;
    if jsonb_typeof(p_fields->'goals') = 'null' then
      v_goals := '{}';
    elsif jsonb_typeof(p_fields->'goals') is distinct from 'array' then
      raise exception 'Choose a goal from the list.';
    else
      select coalesce(array_agg(elem #>> '{}'), '{}'::text[])
        into v_goals
      from jsonb_array_elements(p_fields->'goals') as elem;
    end if;
  end if;
  if p_fields ? 'goals_other' then
    has_other := true;
    if jsonb_typeof(p_fields->'goals_other') = 'null' then
      v_other := null;
    else
      v_other := p_fields->>'goals_other';
    end if;
  end if;

  if not (has_height or has_weight or has_goals or has_other) then
    raise exception 'Could not save client info.';
  end if;

  insert into public.client_info as info (
    user_id, birthday, sex, height_cm, weight_kg, goals, goals_other
  ) values (
    p_client,
    null,
    null,
    case when has_height then v_height else null end,
    case when has_weight then v_weight else null end,
    case when has_goals then v_goals else '{}'::text[] end,
    case when has_other then v_other else null end
  )
  on conflict (user_id) do update set
    height_cm = case when has_height then excluded.height_cm else info.height_cm end,
    weight_kg = case when has_weight then excluded.weight_kg else info.weight_kg end,
    goals = case when has_goals then excluded.goals else info.goals end,
    goals_other = case when has_other then excluded.goals_other else info.goals_other end;

  select * into saved from public.client_info where user_id = p_client;
  return jsonb_build_object(
    'birthday', saved.birthday,
    'sex', saved.sex,
    'height_cm', saved.height_cm,
    'weight_kg', saved.weight_kg,
    'goals', to_jsonb(saved.goals),
    'goals_other', saved.goals_other
  );
end;
$function$;

revoke all on function public.trainer_save_client_info(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.trainer_save_client_info(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';

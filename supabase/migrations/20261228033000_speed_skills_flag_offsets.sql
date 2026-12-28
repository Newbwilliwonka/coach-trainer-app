-- Speed Skills: allow optional top-level "startFlag" and "finishFlag" manual
-- offsets ({ dx, dy } in grid-square units, signed <= 6 decimals, radius <= 2)
-- in saved_drills.data.
-- Based on live public.drills_guard() from 20261227140000_speed_skills_event_icon.sql
-- (preserves eventIcon/eventSpots/word/start/move/turn checks, 180 x 95 m bounds,
-- Phase 1 'Choose a plan to continue.' wording, SECURITY DEFINER, SET search_path = '').

create or replace function public.drills_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  i int;
  cone_count int;
  seg_count int;
  num int;
  from_n int;
  to_n int;
  x numeric;
  y numeric;
  angle numeric;
  dist numeric;
  side text;
  du text;
  ev text;
  j int;
  ev_icon text;
  spot_count int;
  spot numeric;
  flag_key text;
  flag_obj jsonb;
  raw_dx text;
  raw_dy text;
  fdx numeric;
  fdy numeric;
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null and old.owner_id is distinct from auth.uid() then
      raise exception 'You can only delete your own drill.';
    end if;
    return old;
  end if;

  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.owner_id is not null and new.owner_id is distinct from auth.uid() then
        raise exception 'You can only change your own drill.';
      end if;
      new.owner_id := auth.uid();
      new.created_at := now();
      if not private.can_build_drills() then
        raise exception 'Speed drills are part of Master Trainer.';
      end if;
      if not private.is_approved(auth.uid()) then
        raise exception 'Choose a plan to continue.';
      end if;
    else
      if old.owner_id is distinct from auth.uid() then
        raise exception 'You can only change your own drill.';
      end if;
      if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id then
        raise exception 'That drill cannot be reassigned.';
      end if;
      new.owner_id := old.owner_id;
      new.created_at := old.created_at;
      if not private.can_build_drills() then
        raise exception 'Speed drills are part of Master Trainer.';
      end if;
      if not private.is_approved(auth.uid()) then
        raise exception 'Choose a plan to continue.';
      end if;
    end if;
  end if;

  if tg_op = 'INSERT' then
    select coalesce(max(sort_order), -1) + 1
      into new.sort_order
    from public.saved_drills
    where owner_id = new.owner_id;
  end if;

  new.updated_at := now();
  new.name := btrim(coalesce(new.name, ''));
  if char_length(new.name) < 1 or position('@' in new.name) > 0 then
    raise exception 'Name this drill.';
  end if;
  if char_length(new.name) > 80 then
    raise exception 'That name is too long.';
  end if;
  if new.unit is distinct from 'imperial' and new.unit is distinct from 'metric' then
    raise exception 'Choose yards and feet, or meters.';
  end if;
  if new.sort_order is null or new.sort_order < 0 or new.sort_order > 1000000 then
    raise exception 'That order could not be saved.';
  end if;

  if new.data is null or jsonb_typeof(new.data) is distinct from 'object' then
    raise exception 'That drill could not be saved.';
  end if;
  if octet_length(new.data::text) > 80000 then
    raise exception 'This drill is too large.';
  end if;
  if private.drill_keys(new.data - 'start' - 'word' - 'startFlag' - 'finishFlag') is distinct from array['cones', 'segments']::text[] then
    raise exception 'That drill could not be saved.';
  end if;
  if jsonb_typeof(new.data->'cones') is distinct from 'array'
     or jsonb_typeof(new.data->'segments') is distinct from 'array' then
    raise exception 'That drill could not be saved.';
  end if;

  cone_count := jsonb_array_length(new.data->'cones');
  seg_count := jsonb_array_length(new.data->'segments');
  if cone_count > 40 then
    raise exception 'Too many cones.';
  end if;
  if seg_count > 80 then
    raise exception 'Too many segments.';
  end if;

  for i in 1..cone_count loop
    item := (new.data->'cones')->(i - 1);
    if item is null or jsonb_typeof(item) is distinct from 'object'
       or private.drill_keys(item) is distinct from array['n', 'x', 'y']::text[] then
      raise exception 'That drill could not be saved.';
    end if;
    num := private.drill_int(item->'n', 1, 40);
    if num is distinct from i then
      raise exception 'Number the cones from 1.';
    end if;
    x := private.drill_num(item->'x', (1::numeric / 0.9144) - 0.000001, (181::numeric / 0.9144) + 0.000001);
    y := private.drill_num(item->'y', (1::numeric / 0.9144) - 0.000001, (96::numeric / 0.9144) + 0.000001);
    if x is null or y is null then
      raise exception 'Move that cone inside the field.';
    end if;
  end loop;

  for i in 1..seg_count loop
    item := (new.data->'segments')->(i - 1);
    if item is null or jsonb_typeof(item) is distinct from 'object'
       or private.drill_keys(item - 'move' - 'turn' - 'eventIcon' - 'eventSpots')
          is distinct from array['angle', 'distance', 'distanceUnit', 'event', 'from', 'side', 'to']::text[] then
      raise exception 'That drill could not be saved.';
    end if;
    from_n := private.drill_int(item->'from', 1, greatest(cone_count, 1));
    to_n := private.drill_int(item->'to', 1, greatest(cone_count, 1));
    if cone_count < 1 or from_n is null or to_n is null then
      raise exception 'That path uses a missing cone.';
    end if;
    if from_n = to_n then
      raise exception 'A segment needs two different cones.';
    end if;
    dist := private.drill_num(item->'distance', 0.000001, 10000);
    if dist is null then
      raise exception 'Enter the distance.';
    end if;
    du := item->>'distanceUnit';
    if new.unit = 'metric' then
      if du is distinct from 'm' then
        raise exception 'Use meters for this drill.';
      end if;
    elsif du is distinct from 'yd' and du is distinct from 'ft' then
      raise exception 'Use yards or feet for this drill.';
    end if;
    angle := private.drill_num(item->'angle', 0, 180);
    if angle is null then
      raise exception 'Enter a turn from 0 to 180.';
    end if;
    if jsonb_typeof(item->'side') = 'null' then
      side := null;
    elsif jsonb_typeof(item->'side') = 'string' then
      side := item->>'side';
    else
      raise exception 'Mark the turn left or right.';
    end if;
    if side is not null and side is distinct from 'left' and side is distinct from 'right' then
      raise exception 'Mark the turn left or right.';
    end if;
    if angle = 0 then
      if side is not null then
        raise exception 'A straight path has no turn.';
      end if;
    elsif angle <> 180 and (side is distinct from 'left' and side is distinct from 'right') then
      raise exception 'Mark the turn left or right.';
    end if;
    if jsonb_typeof(item->'event') is distinct from 'string' then
      raise exception 'That drill could not be saved.';
    end if;
    ev := item->>'event';
    if ev is distinct from btrim(ev)
       or char_length(ev) > 80
       or position('@' in ev) > 0 then
      raise exception 'That event name could not be saved.';
    end if;
    -- Older laps omit these. A new save may include both.
    if jsonb_exists(item, 'move') then
      if jsonb_typeof(item->'move') is distinct from 'string'
         or (item->>'move' is distinct from 'sprint'
             and item->>'move' is distinct from 'shuffle'
             and item->>'move' is distinct from 'backpedal') then
        raise exception 'Choose sprint, shuffle, or backpedal.';
      end if;
    end if;
    if jsonb_exists(item, 'turn') then
      if jsonb_typeof(item->'turn') is distinct from 'string'
         or (item->>'turn' is distinct from 'auto'
             and item->>'turn' is distinct from 'left'
             and item->>'turn' is distinct from 'right'
             and item->>'turn' is distinct from 'back') then
        raise exception 'Choose the turn.';
      end if;
    end if;
    ev_icon := null;
    if jsonb_exists(item, 'eventIcon') then
      if jsonb_typeof(item->'eventIcon') is distinct from 'string' then
        raise exception 'Choose a valid event icon.';
      end if;
      ev_icon := item->>'eventIcon';
      if ev_icon !~ '^[a-z][a-z0-9_]{0,31}$' then
        raise exception 'Choose a valid event icon.';
      end if;
    end if;
    if jsonb_exists(item, 'eventSpots') then
      if jsonb_typeof(item->'eventSpots') is distinct from 'array' then
        raise exception 'That drill could not be saved.';
      end if;
      spot_count := jsonb_array_length(item->'eventSpots');
      if spot_count > 20 then
        raise exception 'Too many event spots on one lap.';
      end if;
      if spot_count > 0 and ev_icon is null then
        raise exception 'Choose an event icon first.';
      end if;
      for j in 1..spot_count loop
        spot := private.drill_num((item->'eventSpots')->(j - 1), 0.001, 0.999);
        if spot is null then
          raise exception 'Move that event inside the lap.';
        end if;
      end loop;
    end if;
  end loop;

  if jsonb_exists(new.data, 'start') then
    if jsonb_typeof(new.data->'start') is distinct from 'string'
       or (new.data->>'start' is distinct from 'left' and new.data->>'start' is distinct from 'right') then
      raise exception 'Put the start on the left or right.';
    end if;
  end if;

  if jsonb_exists(new.data, 'word') then
    if jsonb_typeof(new.data->'word') is distinct from 'string'
       or (new.data->>'word' is distinct from 'lap' and new.data->>'word' is distinct from 'leg') then
      raise exception 'Choose Lap or Leg.';
    end if;
  end if;

  foreach flag_key in array array['startFlag', 'finishFlag']::text[] loop
    if jsonb_exists(new.data, flag_key) then
      flag_obj := new.data->flag_key;
      if flag_obj is null
         or jsonb_typeof(flag_obj) is distinct from 'object'
         or private.drill_keys(flag_obj) is distinct from array['dx', 'dy']::text[]
         or jsonb_typeof(flag_obj->'dx') is distinct from 'number'
         or jsonb_typeof(flag_obj->'dy') is distinct from 'number' then
        raise exception 'Move that flag closer to its spot.';
      end if;
      raw_dx := (flag_obj->'dx') #>> '{}';
      raw_dy := (flag_obj->'dy') #>> '{}';
      if raw_dx !~ '^-?(0|[1-9][0-9]{0,6})(\.[0-9]{1,6})?$'
         or raw_dy !~ '^-?(0|[1-9][0-9]{0,6})(\.[0-9]{1,6})?$' then
        raise exception 'Move that flag closer to its spot.';
      end if;
      fdx := raw_dx::numeric;
      fdy := raw_dy::numeric;
      if fdx < -2 or fdx > 2 or fdy < -2 or fdy > 2
         or (fdx * fdx + fdy * fdy) > 4.00001 then
        raise exception 'Move that flag closer to its spot.';
      end if;
    end if;
  end loop;

  return new;
end;
$$;

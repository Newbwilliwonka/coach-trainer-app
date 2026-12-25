-- Public profile cards for Messages and Trainer Hub.
-- Apply once in the Supabase SQL editor AFTER 20261222160000_biometrics_v4_goals_decimals.sql.
-- Do not run this from the app. Do not deploy an Edge Function.
-- Safe to run again.
--
-- What it adds
--   public.public_profile(uuid): whitelist-only public card for an approved
--     signed-in member. No email, phone, birthday, metrics, or map pin.
--   public.hub_feed.author_id and public.hub_reply_feed.author_id, appended
--     at the end of each view so existing columns stay in place.
--   public.trainer_request_inbox() includes clientId so a request face can
--     open that person's public card.
--
-- Views stay owned by postgres without security_invoker, matching live.

create or replace function public.public_profile(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  uid uuid := auth.uid();
  person public.profiles;
  role_label text;
  name_fallback text;
  pin_city text;
  pin_region text;
  city_val text;
  state_val text;
  online_flag boolean := false;
  linked boolean := false;
  trainer boolean := false;
begin
  if uid is null or not private.is_approved(uid) then
    return null;
  end if;
  if p_id is null then
    return null;
  end if;

  select * into person from public.profiles where id = p_id;
  if not found then
    return null;
  end if;
  if person.banned_at is not null or person.deletion_started_at is not null then
    return null;
  end if;

  role_label := case person.membership
    when 'free_client' then 'Free Client'
    when 'enthusiast' then 'Enthusiast'
    when 'trainer' then 'Trainer'
    when 'master_trainer' then 'Master Trainer'
    else 'Member'
  end;
  name_fallback := case person.membership
    when 'free_client' then 'Client'
    when 'enthusiast' then 'Enthusiast'
    when 'trainer' then 'Trainer'
    when 'master_trainer' then 'Trainer'
    else 'Member'
  end;

  trainer := person.membership in ('trainer', 'master_trainer');
  if trainer then
    select loc.city, loc.region
      into pin_city, pin_region
    from private.trainer_locations loc
    where loc.trainer_id = p_id
    order by loc.slot asc
    limit 1;
  else
    select loc.city, loc.region
      into pin_city, pin_region
    from private.client_locations loc
    where loc.client_id = p_id
    limit 1;
  end if;

  city_val := nullif(btrim(coalesce(pin_city, '')), '');
  state_val := nullif(btrim(coalesce(pin_region, '')), '');
  if city_val is null then
    city_val := nullif(btrim(coalesce(person.city, '')), '');
  end if;
  if state_val is null then
    state_val := nullif(btrim(coalesce(person.state, '')), '');
  end if;

  if trainer then
    if person.service_type in ('online', 'online_only')
       or (
         coalesce(person.online_only, false)
         and city_val is null
         and state_val is null
       ) then
      online_flag := true;
      city_val := null;
      state_val := null;
    end if;
  elsif coalesce(person.online_only, false) then
    online_flag := true;
    city_val := null;
    state_val := null;
  end if;

  if p_id is distinct from uid then
    linked := exists (
      select 1
      from public.trainer_clients c
      where c.trainer_id = uid
        and c.client_id = p_id
        and c.ended_at is null
    );
  end if;

  return jsonb_build_object(
    'id', person.id,
    'name', private.shown_name(person.display_name, name_fallback),
    'role', role_label,
    'membership', person.membership,
    'avatarPath', person.avatar_path,
    'verified', coalesce(
      person.membership = 'master_trainer'
      and person.verified_until is not null
      and person.verified_until >= current_date,
      false
    ),
    'bio', nullif(btrim(coalesce(person.bio, '')), ''),
    'city', city_val,
    'state', state_val,
    'onlineOnly', online_flag,
    'isLinkedClient', linked
  );
end;
$function$;

revoke all on function public.public_profile(uuid) from public, anon;
grant execute on function public.public_profile(uuid) to authenticated;

create or replace view public.hub_feed as
select
  p.id,
  p.title,
  p.body,
  p.created_at,
  p.updated_at,
  p.activity_at,
  coalesce(a.author_name, 'Member'::text) as author_name,
  coalesce(a.author_role, 'Member'::text) as author_role,
  coalesce(a.author_verified, false) as author_verified,
  (
    select count(*)::integer as count
    from public.hub_replies r
    where r.post_id = p.id
  ) as reply_count,
  (
    exists (
      select 1
      from public.hub_reports rep
      where rep.reporter_id = (select auth.uid() as uid)
        and rep.post_id = p.id
        and rep.reply_id is null
        and rep.status = 'open'::text
    )
  ) as reported,
  p.author_id = (select auth.uid() as uid) as mine,
  a.author_avatar_path,
  p.welcome_pinned_at,
  p.author_id
from public.hub_posts p
left join lateral (
  select
    s.j ->> 'name'::text as author_name,
    s.j ->> 'role'::text as author_role,
    coalesce((s.j ->> 'verified'::text)::boolean, false) as author_verified,
    s.j ->> 'avatarPath'::text as author_avatar_path
  from (select private.hub_author(p.author_id) as j) s
) a on true
where (select private.is_approved((select auth.uid() as uid)) as is_approved);

alter view public.hub_feed owner to postgres;
revoke all on table public.hub_feed from public, anon, authenticated;
grant select on table public.hub_feed to authenticated;

create or replace view public.hub_reply_feed as
select
  r.id,
  r.post_id,
  r.body,
  r.created_at,
  r.updated_at,
  coalesce(a.author_name, 'Member'::text) as author_name,
  coalesce(a.author_role, 'Member'::text) as author_role,
  coalesce(a.author_verified, false) as author_verified,
  (
    exists (
      select 1
      from public.hub_reports rep
      where rep.reporter_id = (select auth.uid() as uid)
        and rep.reply_id = r.id
        and rep.status = 'open'::text
    )
  ) as reported,
  r.author_id = (select auth.uid() as uid) as mine,
  a.author_avatar_path,
  r.author_id
from public.hub_replies r
left join lateral (
  select
    s.j ->> 'name'::text as author_name,
    s.j ->> 'role'::text as author_role,
    coalesce((s.j ->> 'verified'::text)::boolean, false) as author_verified,
    s.j ->> 'avatarPath'::text as author_avatar_path
  from (select private.hub_author(r.author_id) as j) s
) a on true
where (select private.is_approved((select auth.uid() as uid)) as is_approved);

alter view public.hub_reply_feed owner to postgres;
revoke all on table public.hub_reply_feed from public, anon, authenticated;
grant select on table public.hub_reply_feed to authenticated;

create or replace function public.trainer_request_inbox()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  rows jsonb;
begin
  if uid is null or not private.is_approved(uid) then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'name', person.name,
      'role', person.role,
      'verified', person.verified,
      'avatarPath', person.avatar_path,
      'note', r.note,
      'at', r.created_at,
      'clientId', r.client_id
    )
    order by r.created_at asc, r.id asc
  ), '[]'::jsonb)
  into rows
  from public.trainer_requests r
  cross join lateral (
    select
      j->>'name' as name,
      j->>'role' as role,
      coalesce((j->>'verified')::boolean, false) as verified,
      j->>'avatarPath' as avatar_path
    from (select private.public_person(r.client_id) as j) raw
  ) person
  where r.trainer_id = uid
    and r.status = 'open';
  return rows;
end;
$function$;

revoke all on function public.trainer_request_inbox() from public, anon, authenticated;
grant execute on function public.trainer_request_inbox() to authenticated;

notify pgrst, 'reload schema';

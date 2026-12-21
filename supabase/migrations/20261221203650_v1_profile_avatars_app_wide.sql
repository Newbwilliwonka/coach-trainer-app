-- Option A: Make profile images readable to signed-in approved members & admins inside the app
-- (keeping the avatars bucket private: public = false, insert/update strictly owner-only),
-- and expose avatarPath / author_avatar_path / reporter_avatar_path in Hub, Trainer Search,
-- Trainer Request Inbox, and Admin Moderation views/RPCs.

-- 1. Storage RLS: widen avatars_select to signed-in approved members and admins
do $avatars$
begin
  -- Skipped when Storage is absent, like the earlier avatar migrations.
  if to_regclass('storage.objects') is null then
    return;
  end if;
  execute 'drop policy if exists avatars_select on storage.objects';
  execute $policy$
    create policy avatars_select
    on storage.objects
    for select
    to authenticated
    using (
      bucket_id = 'avatars'
      and (
        public.profile_owns_avatar(name)
        or private.is_approved((select auth.uid()))
        or private.is_admin()
      )
    )
  $policy$;
end
$avatars$;

-- 2. private.public_person(uid): include avatarPath
create or replace function private.public_person(uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  person public.profiles;
  role_label text;
  name_fallback text;
begin
  if uid is null then
    return jsonb_build_object('name', 'Member', 'role', 'Member', 'verified', false, 'avatarPath', null);
  end if;
  select * into person from public.profiles where id = uid;
  if not found then
    return jsonb_build_object('name', 'Member', 'role', 'Member', 'verified', false, 'avatarPath', null);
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
  return jsonb_build_object(
    'name', private.shown_name(person.display_name, name_fallback),
    'role', role_label,
    'verified', coalesce(
      person.membership = 'master_trainer'
      and person.verified_until is not null
      and person.verified_until >= current_date,
      false
    ),
    'avatarPath', person.avatar_path
  );
end;
$function$;

-- 3. private.hub_author(uid): include avatarPath
create or replace function private.hub_author(uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  who uuid := (select auth.uid());
  person public.profiles;
  role_label text;
  name_fallback text;
  visible boolean;
begin
  if uid is null then
    return null;
  end if;
  visible := private.is_admin()
    or who = uid
    or (
      private.is_approved(who)
      and (
        exists (select 1 from public.hub_posts p where p.author_id = uid)
        or exists (select 1 from public.hub_replies r where r.author_id = uid)
      )
    );
  if not coalesce(visible, false) then
    return null;
  end if;
  select * into person from public.profiles where id = uid;
  if not found then
    return jsonb_build_object('name', 'Member', 'role', 'Member', 'verified', false, 'avatarPath', null);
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
  return jsonb_build_object(
    'name', private.shown_name(person.display_name, name_fallback),
    'role', role_label,
    'verified', coalesce(
      person.membership = 'master_trainer'
      and person.verified_until is not null
      and person.verified_until >= current_date,
      false
    ),
    'avatarPath', person.avatar_path
  );
end;
$function$;

-- 4. public.hub_feed: append author_avatar_path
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
  a.author_avatar_path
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

-- 5. public.hub_reply_feed: append author_avatar_path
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
  a.author_avatar_path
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

-- 6. public.hub_report_queue: append author_avatar_path and reporter_avatar_path
create or replace view public.hub_report_queue as
select
  r.id,
  r.post_id,
  r.reply_id,
  case
    when r.reply_id is null then 'post'::text
    else 'reply'::text
  end as kind,
  r.created_at,
  p.title,
  case
    when r.reply_id is null then p.body
    else y.body
  end as body,
  coalesce(a.author_name, 'Member'::text) as author_name,
  coalesce(a.author_role, 'Member'::text) as author_role,
  coalesce(a.author_verified, false) as author_verified,
  coalesce(w.reporter_name, 'Member'::text) as reporter_name,
  a.author_avatar_path,
  w.reporter_avatar_path
from public.hub_reports r
join public.hub_posts p on p.id = r.post_id
left join public.hub_replies y on y.id = r.reply_id
left join lateral (
  select
    s.j ->> 'name'::text as author_name,
    s.j ->> 'role'::text as author_role,
    coalesce((s.j ->> 'verified'::text)::boolean, false) as author_verified,
    s.j ->> 'avatarPath'::text as author_avatar_path
  from (
    select private.hub_author(
      case
        when r.reply_id is null then p.author_id
        else y.author_id
      end
    ) as j
  ) s
) a on true
left join lateral (
  select
    s.j ->> 'name'::text as reporter_name,
    s.j ->> 'avatarPath'::text as reporter_avatar_path
  from (select private.hub_author(r.reporter_id) as j) s
) w on true
where r.status = 'open'::text
  and (select private.is_admin() as is_admin)
  and (r.reply_id is null or y.id is not null);

-- 7. public.trainer_search: include avatarPath in all 3 blocks (linked, near, online)
create or replace function public.trainer_search(
  p_mode text,
  p_lat double precision default null::double precision,
  p_lng double precision default null::double precision
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  me public.profiles;
  mode text := lower(btrim(coalesce(p_mode, '')));
  linked_id uuid;
  linked jsonb;
  rows jsonb;
begin
  if uid is null then
    raise exception 'Sign in first.';
  end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;
  select * into me from public.profiles where id = uid;
  if not found or not private.can_find_trainer(me) then
    raise exception 'Find a trainer is for clients and enthusiasts.';
  end if;

  if mode = 'near' then
    if p_lat is null or p_lng is null
       or p_lat <> p_lat or p_lng <> p_lng
       or p_lat < -90 or p_lat > 90
       or p_lng < -180 or p_lng > 180 then
      raise exception 'Choose a location.';
    end if;
  elsif mode <> 'online' then
    raise exception 'Choose online or near me.';
  end if;

  select c.trainer_id into linked_id
  from public.trainer_clients c
  where c.client_id = uid
    and c.ended_at is null
    and c.trainer_id <> uid
  limit 1;

  if linked_id is not null then
    select jsonb_build_object(
      'id', p.id,
      'name', person.name,
      'role', person.role,
      'verified', person.verified,
      'avatarPath', person.avatar_path,
      'serviceType', p.service_type,
      'city', place.city,
      'state', place.region,
      'distanceMiles', case when mode = 'near' then place.miles else null end,
      'request', 'none',
      'isLinked', true
    )
    into linked
    from public.profiles p
    cross join lateral (
      select
        j->>'name' as name,
        j->>'role' as role,
        coalesce((j->>'verified')::boolean, false) as verified,
        j->>'avatarPath' as avatar_path
      from (select private.public_person(p.id) as j) raw
    ) person
    left join lateral (
      select
        l.city,
        l.region,
        case
          when mode = 'near' then private.rounded_miles(p_lat, p_lng, l.latitude, l.longitude)
          else null
        end as miles
      from private.trainer_locations l
      where l.trainer_id = p.id
      order by
        case
          when mode = 'near' then private.distance_miles(p_lat, p_lng, l.latitude, l.longitude)
          else 0::double precision
        end asc,
        l.slot asc
      limit 1
    ) place on true
    where p.id = linked_id;

    if linked is not null and (mode <> 'near' or linked->'distanceMiles' = 'null'::jsonb) then
      linked := linked - 'distanceMiles';
    end if;
  end if;

  if mode = 'near' then
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'role', s.role,
        'verified', s.verified,
        'avatarPath', s.avatar_path,
        'serviceType', s.service_type,
        'city', s.city,
        'state', s.region,
        'distanceMiles', s.miles,
        'request', s.request_state,
        'isLinked', false
      )
      order by s.exact_miles asc, s.name asc, s.id asc
    ), '[]'::jsonb)
    into rows
    from (
      select
        p.id,
        person.name,
        person.role,
        person.verified,
        person.avatar_path,
        p.service_type,
        place.city,
        place.region,
        place.miles,
        place.exact_miles,
        case
          when exists (
            select 1 from public.trainer_requests q
            where q.client_id = uid
              and q.trainer_id = p.id
              and q.status = 'open'
          ) then 'open'
          when exists (
            select 1 from public.trainer_requests q
            where q.client_id = uid
              and q.trainer_id = p.id
              and q.status = 'declined'
              and q.decided_at > now() - interval '30 days'
          ) then 'cooldown'
          else 'none'
        end as request_state
      from public.profiles p
      cross join lateral (
        select
          j->>'name' as name,
          j->>'role' as role,
          coalesce((j->>'verified')::boolean, false) as verified,
          j->>'avatarPath' as avatar_path
        from (select private.public_person(p.id) as j) raw
      ) person
      join lateral (
        select
          l.city,
          l.region,
          private.distance_miles(p_lat, p_lng, l.latitude, l.longitude) as exact_miles,
          private.rounded_miles(p_lat, p_lng, l.latitude, l.longitude) as miles
        from private.trainer_locations l
        where l.trainer_id = p.id
        order by private.distance_miles(p_lat, p_lng, l.latitude, l.longitude) asc, l.slot asc
        limit 1
      ) place on true
      where p.listed
        and p.service_type in ('in_person', 'both')
        and p.membership in ('trainer', 'master_trainer')
        and private.is_approved(p.id)
        and p.id <> uid
        and p.id is distinct from linked_id
        and not exists (
          select 1 from public.trainer_clients c
          where c.trainer_id = p.id
            and c.client_id = uid
            and c.ended_at is null
        )
        and not exists (
          select 1 from public.trainer_temp_links t
          where t.trainer_id = p.id
            and t.client_id = uid
            and t.ended_at is null
            and t.converted_at is null
            and t.expires_at > now()
        )
      order by place.exact_miles asc, person.name asc, p.id asc
      limit 10
    ) s;
  else
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'role', s.role,
        'verified', s.verified,
        'avatarPath', s.avatar_path,
        'serviceType', s.service_type,
        'city', s.city,
        'state', s.region,
        'request', s.request_state,
        'isLinked', false
      )
      order by s.score desc, s.name asc, s.id asc
    ), '[]'::jsonb)
    into rows
    from (
      select
        p.id,
        person.name,
        person.role,
        person.verified,
        person.avatar_path,
        p.service_type,
        place.city,
        place.region,
        case
          when exists (
            select 1 from public.trainer_requests q
            where q.client_id = uid
              and q.trainer_id = p.id
              and q.status = 'open'
          ) then 'open'
          when exists (
            select 1 from public.trainer_requests q
            where q.client_id = uid
              and q.trainer_id = p.id
              and q.status = 'declined'
              and q.decided_at > now() - interval '30 days'
          ) then 'cooldown'
          else 'none'
        end as request_state,
        private.trainer_activity_score(p.id) as score
      from public.profiles p
      cross join lateral (
        select
          j->>'name' as name,
          j->>'role' as role,
          coalesce((j->>'verified')::boolean, false) as verified,
          j->>'avatarPath' as avatar_path
        from (select private.public_person(p.id) as j) raw
      ) person
      left join lateral (
        select l.city, l.region
        from private.trainer_locations l
        where l.trainer_id = p.id
        order by l.slot asc
        limit 1
      ) place on true
      where p.listed
        and p.service_type in ('online', 'both')
        and p.membership in ('trainer', 'master_trainer')
        and private.is_approved(p.id)
        and p.id <> uid
        and p.id is distinct from linked_id
        and not exists (
          select 1 from public.trainer_clients c
          where c.trainer_id = p.id
            and c.client_id = uid
            and c.ended_at is null
        )
        and not exists (
          select 1 from public.trainer_temp_links t
          where t.trainer_id = p.id
            and t.client_id = uid
            and t.ended_at is null
            and t.converted_at is null
            and t.expires_at > now()
        )
      order by private.trainer_activity_score(p.id) desc, person.name asc, p.id asc
      limit 10
    ) s;
  end if;

  rows := coalesce(rows, '[]'::jsonb);
  if linked is not null then
    rows := jsonb_build_array(linked) || rows;
  end if;

  return jsonb_build_object(
    'mode', mode,
    'comingSoon', false,
    'trainers', rows
  );
end;
$function$;

-- 8. public.trainer_request_inbox: include avatarPath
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
      'at', r.created_at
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

-- 9. public.admin_moderation_members: include avatarPath
create or replace function public.admin_moderation_members(
  p_search text default null::text,
  p_filter text default 'all'::text,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_filter text := coalesce(nullif(lower(btrim(coalesce(p_filter, ''))), ''), 'all');
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_total integer := 0;
  v_members jsonb := '[]'::jsonb;
begin
  if not private.is_admin() then
    raise exception 'Not authorized.';
  end if;
  if v_filter not in ('all', 'warned', 'muted', 'banned') then
    raise exception 'Invalid filter.';
  end if;

  with base as (
    select
      p.id,
      nullif(btrim(p.display_name), '') as display_name,
      p.avatar_path,
      u.email::text as email,
      p.membership,
      private.is_protected_admin(p.id) as is_admin,
      p.muted_until,
      (p.muted_until is not null and p.muted_until > now()) as is_muted,
      p.banned_at,
      p.ban_reason,
      p.created_at,
      coalesce(w.warning_count, 0)::int as warning_count
    from public.profiles p
    join auth.users u on u.id = p.id
    left join lateral (
      select count(*)::int as warning_count
      from public.moderation_actions ma
      where ma.user_id = p.id and ma.action = 'warning'
    ) w on true
    where (
      v_search is null
      or lower(coalesce(p.display_name, '')) like '%' || v_search || '%'
      or lower(coalesce(u.email::text, '')) like '%' || v_search || '%'
    )
    and (
      v_filter = 'all'
      or (v_filter = 'warned' and coalesce(w.warning_count, 0) > 0)
      or (v_filter = 'muted' and p.muted_until is not null and p.muted_until > now())
      or (v_filter = 'banned' and p.banned_at is not null)
    )
  )
  select
    (select count(*)::int from base),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id,
        'displayName', b.display_name,
        'avatarPath', b.avatar_path,
        'email', b.email,
        'membership', b.membership,
        'isAdmin', b.is_admin,
        'warningCount', b.warning_count,
        'mutedUntil', b.muted_until,
        'isMuted', b.is_muted,
        'bannedAt', b.banned_at,
        'banReason', b.ban_reason,
        'createdAt', b.created_at
      ) order by (b.banned_at is not null) desc, b.is_muted desc, b.warning_count desc, b.created_at desc)
      from (
        select * from base
        order by (banned_at is not null) desc, is_muted desc, warning_count desc, created_at desc
        limit v_limit offset v_offset
      ) b
    ), '[]'::jsonb)
  into v_total, v_members;

  return jsonb_build_object(
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'members', v_members
  );
end;
$function$;
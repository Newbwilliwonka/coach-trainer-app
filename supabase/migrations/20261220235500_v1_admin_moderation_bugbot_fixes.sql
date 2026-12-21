-- v1 Admin Moderation Bugbot follow-up fixes (PR #228):
-- 1. Restrict public.moderation_actions SELECT RLS to admins only (hide internal reason/actor_id from members).
-- 2. Expose only safe member notice fields via private SECURITY DEFINER helpers for message_threads, message_open, and nav_badges.
-- 3. Include unread warning/mute moderation notices in public.nav_badges() Messages count.

-- 1. Admin-only SELECT RLS on public.moderation_actions
drop policy if exists moderation_actions_select on public.moderation_actions;
create policy moderation_actions_select
  on public.moderation_actions
  for select
  to authenticated
  using ((select private.is_admin()));

-- 2. Safe private SECURITY DEFINER helpers for the signed-in member's own notices (never expose reason or actor_id)
create or replace function private.my_moderation_notices(p_limit integer default 200)
returns table (
  id uuid,
  action text,
  rule_number smallint,
  rule_name text,
  message_body text,
  muted_until timestamptz,
  created_at timestamptz,
  read_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    a.id,
    a.action,
    a.rule_number,
    a.rule_name,
    a.message_body,
    a.muted_until,
    a.created_at,
    a.read_at
  from public.moderation_actions a
  where a.user_id = (select auth.uid())
    and a.action in ('warning', 'mute')
    and a.message_body is not null
  order by a.created_at desc, a.id desc
  limit greatest(1, least(coalesce(p_limit, 200), 200));
$$;

create or replace function private.my_unread_moderation_notices_count(p_since timestamptz default null)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
  from public.moderation_actions a
  where a.user_id = (select auth.uid())
    and a.action in ('warning', 'mute')
    and a.message_body is not null
    and a.read_at is null
    and (p_since is null or a.created_at > p_since);
$$;

revoke all on function private.my_moderation_notices(integer) from public, anon;
revoke all on function private.my_unread_moderation_notices_count(timestamptz) from public, anon;
grant execute on function private.my_moderation_notices(integer) to authenticated;
grant execute on function private.my_unread_moderation_notices_count(timestamptz) to authenticated;

-- 3. Update public.nav_badges() so unread warning/mute notices light up the Messages tab badge
create or replace function public.nav_badges()
returns jsonb
language plpgsql
stable
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  seen public.nav_seen;
  messages int := 0;
  hub int := 0;
  requests int := 0;
  tracking int := 0;
  workouts int := 0;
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

  return jsonb_build_object(
    'messages', messages,
    'hub', hub,
    'tracking', tracking,
    'workouts', workouts
  );
end;
$function$;

-- 4. Update public.message_threads() and public.message_open() to read via safe private helpers
create or replace function public.message_threads()
returns jsonb
language plpgsql
stable
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  me public.profiles;
  role text;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;
  select * into me from public.profiles where id = uid;
  if not found then raise exception 'Sign in first.'; end if;
  role := case
    when me.membership in ('trainer', 'master_trainer')
      or me.intended_plan in ('trainer', 'master_trainer')
    then 'trainer'
    else 'client'
  end;
  return jsonb_build_object(
    'role', role,
    'mutedUntil', private.muted_until_of(uid),
    'requestCount', case when role = 'trainer' then public.trainer_request_count() else 0 end,
    'requests', case when role = 'trainer' then public.trainer_request_inbox() else '[]'::jsonb end,
    'threads', coalesce((
      select jsonb_agg(t.item order by t.sort_at desc nulls last, t.sort_name)
      from (
        select
          lm.created_at as sort_at,
          r.name as sort_name,
          jsonb_build_object(
            'id', r.person_id,
            'name', r.name,
            'plan', r.plan,
            'system', false,
            'avatarPath', r.avatar_path,
            'verified', r.verified,
            'temporary', r.temporary,
            'canSend', r.can_send,
            'daysLeft', r.days_left,
            'expiresAt', r.expires_at,
            'preview', lm.body,
            'at', lm.created_at,
            'unread', (
              select count(*)::int from public.messages m
              where m.trainer_id = r.trainer_id
                and m.client_id = r.client_id
                and m.sender_id <> uid
                and m.read_at is null
            )
          ) as item
        from public.message_roster() r
        left join lateral (
          select body, created_at
          from public.messages
          where trainer_id = r.trainer_id and client_id = r.client_id
          order by created_at desc, id desc
          limit 1
        ) lm on true
        union all
        select
          sn.created_at as sort_at,
          'Coach Trainer App'::text as sort_name,
          jsonb_build_object(
            'id', '00000000-0000-0000-0000-000000000001'::uuid,
            'name', 'Coach Trainer App',
            'plan', 'System',
            'system', true,
            'avatarPath', null,
            'verified', true,
            'temporary', false,
            'canSend', false,
            'daysLeft', null,
            'expiresAt', null,
            'preview', sn.message_body,
            'at', sn.created_at,
            'unread', private.my_unread_moderation_notices_count(null)
          ) as item
        from private.my_moderation_notices(1) sn
      ) t
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function public.message_open(p_person uuid)
returns jsonb
language plpgsql
stable
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  pair record;
  person jsonb;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;

  if p_person = '00000000-0000-0000-0000-000000000001'::uuid then
    return jsonb_build_object(
      'person', jsonb_build_object(
        'id', '00000000-0000-0000-0000-000000000001'::uuid,
        'name', 'Coach Trainer App',
        'plan', 'System',
        'system', true,
        'avatarPath', null,
        'verified', true,
        'temporary', false,
        'canSend', false,
        'daysLeft', null,
        'expiresAt', null
      ),
      'messages', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', a.id,
          'senderId', '00000000-0000-0000-0000-000000000001'::uuid,
          'mine', false,
          'body', a.message_body,
          'at', a.created_at,
          'readAt', a.read_at,
          'action', a.action,
          'ruleNumber', a.rule_number,
          'ruleName', a.rule_name,
          'mutedUntil', a.muted_until
        ) order by a.created_at, a.id)
        from private.my_moderation_notices(200) a
      ), '[]'::jsonb)
    );
  end if;

  select * into pair from public.message_pair(p_person);
  if not found then raise exception 'There is no connection.'; end if;
  select jsonb_build_object(
    'id', r.person_id,
    'name', r.name,
    'plan', r.plan,
    'system', false,
    'avatarPath', r.avatar_path,
    'verified', r.verified,
    'temporary', r.temporary,
    'canSend', r.can_send,
    'daysLeft', r.days_left,
    'expiresAt', r.expires_at
  )
    into person
  from public.message_roster() r
  where r.person_id = p_person
  limit 1;
  return jsonb_build_object(
    'person', person,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'senderId', m.sender_id,
        'mine', m.sender_id = uid,
        'body', m.body,
        'at', m.created_at,
        'readAt', m.read_at
      ) order by m.created_at, m.id)
      from (
        select *
        from public.messages
        where trainer_id = pair.trainer_id and client_id = pair.client_id
        order by created_at desc, id desc
        limit 200
      ) m
    ), '[]'::jsonb)
  );
end;
$function$;

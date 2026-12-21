-- v1 Admin Moderation Bugbot Round 2 follow-up fixes (PR #228):
-- 1. Fix public.message_open(uuid) to reference pair.trainer and pair.client (matching public.message_pair's TABLE(trainer uuid, client uuid)).
-- 2. Add public.profiles.pre_ban_access_approved (locked in private.lock_moderation_columns) so ban sets access_approved = false while preserving the prior value for unban.

alter table public.profiles
  add column if not exists pre_ban_access_approved boolean null;

create or replace function private.lock_moderation_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null
       and current_setting('app.moderation_write', true) is distinct from 'on' then
      if new.muted_until is not null
         or new.banned_at is not null
         or new.ban_reason is not null
         or new.pre_ban_access_approved is not null then
        raise exception 'Moderation state cannot be changed here.';
      end if;
    end if;
    return new;
  end if;

  if (select auth.uid()) is not null
     and current_setting('app.moderation_write', true) is distinct from 'on'
     and (
       new.muted_until is distinct from old.muted_until
       or new.banned_at is distinct from old.banned_at
       or new.ban_reason is distinct from old.ban_reason
       or new.pre_ban_access_approved is distinct from old.pre_ban_access_approved
     ) then
    raise exception 'Moderation state cannot be changed here.';
  end if;
  return new;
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
        where trainer_id = pair.trainer and client_id = pair.client
        order by created_at desc, id desc
        limit 200
      ) m
    ), '[]'::jsonb)
  );
end;
$function$;

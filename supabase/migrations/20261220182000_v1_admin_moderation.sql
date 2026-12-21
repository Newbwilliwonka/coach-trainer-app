-- v1 Admin Moderation (Option A) for Coach Trainer App
-- Idempotent migration: profiles moderation columns, moderation_actions table + RLS,
-- mute enforcement on Trainer Hub & Messages, read-only "Coach Trainer App" system thread,
-- ban enforcement in is_approved / has_full_access / plan-end email guards, and admin RPCs.

-- 1. Profiles columns & constraints
alter table public.profiles
  add column if not exists muted_until timestamptz null,
  add column if not exists banned_at timestamptz null,
  add column if not exists ban_reason text null;

alter table public.profiles
  drop constraint if exists profiles_plan_end_email_kind_check;

alter table public.profiles
  add constraint profiles_plan_end_email_kind_check
  check (
    plan_end_email_kind is null
    or plan_end_email_kind = any (array['plan_ended'::text, 'payment_failed'::text, 'banned'::text])
  );

-- Protect moderation columns from user self-modification on INSERT/UPDATE
create or replace function private.lock_moderation_columns()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null
       and current_setting('app.moderation_write', true) is distinct from 'on' then
      if new.muted_until is not null
         or new.banned_at is not null
         or new.ban_reason is not null then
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
     ) then
    raise exception 'Moderation state cannot be changed here.';
  end if;
  return new;
end;
$function$;

drop trigger if exists profiles_lock_moderation on public.profiles;
create trigger profiles_lock_moderation
  before insert or update on public.profiles
  for each row
  execute function private.lock_moderation_columns();

-- 2. Private moderation helper functions
create or replace function private.is_protected_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    uid is not null
    and exists (
      select 1
      from auth.users u
      where u.id = uid
        and (
          lower(u.email) = 'kinisiathletics@gmail.com'
          or exists (
            select 1
            from public.admins a
            where a.email = lower(u.email)
          )
        )
    ),
    false
  );
$function$;

create or replace function private.is_banned(uid uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    uid is not null
    and not private.is_protected_admin(uid)
    and exists (
      select 1
      from public.profiles p
      where p.id = uid
        and p.banned_at is not null
    ),
    false
  );
$function$;

create or replace function private.muted_until_of(uid uuid)
returns timestamptz
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when uid is null or private.is_protected_admin(uid) then null::timestamptz
    else (
      select p.muted_until
      from public.profiles p
      where p.id = uid
        and p.muted_until is not null
        and p.muted_until > now()
    )
  end;
$function$;

create or replace function private.is_muted(uid uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select private.muted_until_of(uid) is not null;
$function$;

revoke all on function private.is_protected_admin(uuid) from public, anon;
revoke all on function private.is_banned(uuid) from public, anon;
revoke all on function private.muted_until_of(uuid) from public, anon;
revoke all on function private.is_muted(uuid) from public, anon;
grant execute on function private.is_protected_admin(uuid) to authenticated, service_role;
grant execute on function private.is_banned(uuid) to authenticated, service_role;
grant execute on function private.muted_until_of(uuid) to authenticated, service_role;
grant execute on function private.is_muted(uuid) to authenticated, service_role;

-- 3. Update access gates so banned non-admins are blocked everywhere
create or replace function private.has_full_access(uid uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    uid is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = uid
        and p.banned_at is null
        and (
          coalesce(p.complimentary, false)
          or private.paid_plan_active(p)
          or p.membership = 'free_client'
        )
    ),
    false
  );
$function$;

create or replace function private.is_approved(uid uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    uid is not null
    and (
      exists (
        select 1
        from auth.users u
        join public.admins a on a.email = lower(u.email)
        where u.id = uid
      )
      or (
        not private.is_banned(uid)
        and case
          when private.approval_removed() then private.has_full_access(uid)
          else exists (
            select 1
            from public.profiles p
            where p.id = uid
              and p.access_approved
              and p.banned_at is null
          )
        end
      )
    ),
    false
  );
$function$;

-- 4. Prevent Stripe webhook from emailing plan-ended / payment-failed to banned accounts
create or replace function private.sync_plan_end_email_kind()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if tg_op <> 'UPDATE' then
    return new;
  end if;

  if new.banned_at is not null then
    new.plan_end_email_kind := 'banned';
    return new;
  end if;

  if new.plan_ended_at is distinct from old.plan_ended_at
     and new.plan_end_email_kind is not distinct from old.plan_end_email_kind then
    new.plan_end_email_kind := null;
  end if;

  -- deletion_started_at is optional here. Its own rollback drops the column,
  -- and this trigger must still run after that.
  if old.plan_ended_at is null
     and new.plan_ended_at is not null
     and old.cancel_at is not null
     and new.membership = 'none'
     and new.plan_end_email_kind is null
     and not (
       to_jsonb(new) ? 'deletion_started_at'
       and (to_jsonb(new) ->> 'deletion_started_at') is not null
     ) then
    new.plan_end_email_kind := 'plan_ended';
  end if;

  return new;
end;
$function$;

create or replace function public.claim_plan_end_email(
  p_profile uuid,
  p_plan_ended_at timestamptz,
  p_kind text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_kind text := nullif(lower(btrim(coalesce(p_kind, ''))), '');
  v_row public.profiles;
  v_existing text;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);

  if p_profile is null or p_plan_ended_at is null then
    raise exception 'That plan end was not found.';
  end if;
  if v_kind is null or v_kind not in ('plan_ended', 'payment_failed') then
    raise exception 'That plan end email is not valid.';
  end if;

  select * into v_row
    from public.profiles
    where id = p_profile
    for update;

  if not found then
    raise exception 'That plan end was not found.';
  end if;
  if v_row.plan_ended_at is distinct from p_plan_ended_at then
    raise exception 'That plan end was not found.';
  end if;

  -- Banned accounts receive Template #4 instead of plan-ended / payment-failed mail.
  -- Returning the opposite valid kind with claimed=false makes stripe-webhook skip
  -- sending cleanly without failing the webhook event.
  if v_row.banned_at is not null or v_row.plan_end_email_kind = 'banned' then
    return jsonb_build_object(
      'kind', case when v_kind = 'plan_ended' then 'payment_failed' else 'plan_ended' end,
      'claimed', false
    );
  end if;

  v_existing := v_row.plan_end_email_kind;
  if v_existing is not null then
    return jsonb_build_object(
      'kind', v_existing,
      'claimed', false
    );
  end if;

  update public.profiles
    set plan_end_email_kind = v_kind
    where id = p_profile;

  return jsonb_build_object(
    'kind', v_kind,
    'claimed', true
  );
end;
$function$;

revoke all on function public.claim_plan_end_email(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.claim_plan_end_email(uuid, timestamptz, text) to service_role;

-- 5. Moderation actions log + read-only member notice table
create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid null references auth.users(id) on delete set null,
  action text not null check (action in ('warning', 'mute', 'unmute', 'ban', 'unban', 'hub_delete')),
  rule_number smallint null check (rule_number is null or (rule_number >= 1 and rule_number <= 7)),
  rule_name text null,
  reason text null,
  message_body text null,
  muted_until timestamptz null,
  created_at timestamptz not null default now(),
  read_at timestamptz null
);

create index if not exists moderation_actions_user_created_idx
  on public.moderation_actions (user_id, created_at desc);

create index if not exists moderation_actions_user_unread_idx
  on public.moderation_actions (user_id)
  where read_at is null;

create index if not exists moderation_actions_actor_idx
  on public.moderation_actions (actor_id)
  where actor_id is not null;

alter table public.moderation_actions enable row level security;

revoke all on table public.moderation_actions from public, anon, authenticated;
grant select on table public.moderation_actions to authenticated;
grant all on table public.moderation_actions to service_role;

drop policy if exists moderation_actions_select on public.moderation_actions;
drop policy if exists moderation_actions_select_own on public.moderation_actions;
drop policy if exists moderation_actions_select_admin on public.moderation_actions;

create policy moderation_actions_select
  on public.moderation_actions
  for select
  to authenticated
  using (
    (select private.is_admin())
    or (
      (select auth.uid()) = user_id
      and action in ('warning', 'mute')
      and message_body is not null
    )
  );

-- 6. Mute enforcement on Trainer Hub (posts & replies)
create or replace function private.hub_posts_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  v_muted_until timestamptz;
begin
  if uid is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;

  if tg_op = 'INSERT' then
    v_muted_until := private.muted_until_of(uid);
    if v_muted_until is not null then
      raise exception 'Your posting and messaging permissions are muted until %.',
        to_char(v_muted_until at time zone 'UTC', 'Mon DD, YYYY HH24:MI "UTC"');
    end if;
    if new.author_id is distinct from uid then
      raise exception 'You can only post as yourself.';
    end if;
    new.title := btrim(coalesce(new.title, ''));
    new.body := btrim(coalesce(new.body, ''));
    if char_length(new.title) < 1 then
      raise exception 'Enter a title.';
    end if;
    if char_length(new.title) > 120 then
      raise exception 'That title is too long.';
    end if;
    if char_length(new.body) < 1 then
      raise exception 'Enter a post.';
    end if;
    if char_length(new.body) > 4000 then
      raise exception 'That post is too long.';
    end if;
    new.created_at := now();
    new.updated_at := now();
    new.activity_at := now();
    perform private.hub_note_write(uid, 'post', 5, 'You can post again in a little while.');
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if current_setting('app.hub_activity', true) = 'on' then
      if new.id is distinct from old.id
         or new.author_id is distinct from old.author_id
         or new.title is distinct from old.title
         or new.body is distinct from old.body
         or new.created_at is distinct from old.created_at
         or new.updated_at is distinct from old.updated_at then
        raise exception 'You can only edit your own post.';
      end if;
      new.activity_at := now();
      return new;
    end if;
    v_muted_until := private.muted_until_of(uid);
    if v_muted_until is not null then
      raise exception 'Your posting and messaging permissions are muted until %.',
        to_char(v_muted_until at time zone 'UTC', 'Mon DD, YYYY HH24:MI "UTC"');
    end if;
    if old.author_id is distinct from uid then
      raise exception 'You can only edit your own post.';
    end if;
    if new.id is distinct from old.id
       or new.author_id is distinct from old.author_id
       or new.created_at is distinct from old.created_at then
      raise exception 'You can only edit your own post.';
    end if;
    new.title := btrim(coalesce(new.title, ''));
    new.body := btrim(coalesce(new.body, ''));
    if char_length(new.title) < 1 then
      raise exception 'Enter a title.';
    end if;
    if char_length(new.title) > 120 then
      raise exception 'That title is too long.';
    end if;
    if char_length(new.body) < 1 then
      raise exception 'Enter a post.';
    end if;
    if char_length(new.body) > 4000 then
      raise exception 'That post is too long.';
    end if;
    new.activity_at := old.activity_at;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.author_id is distinct from uid and not private.is_admin() then
      raise exception 'You can only delete your own post.';
    end if;
    perform set_config('app.hub_cleanup', 'on', true);
    delete from public.hub_reports where post_id = old.id;
    delete from public.hub_replies where post_id = old.id;
    perform set_config('app.hub_cleanup', 'off', true);
    return old;
  end if;
  return null;
end;
$function$;

create or replace function private.hub_replies_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  cleaning boolean := current_setting('app.hub_cleanup', true) = 'on';
  v_muted_until timestamptz;
begin
  if uid is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;

  if tg_op = 'INSERT' then
    v_muted_until := private.muted_until_of(uid);
    if v_muted_until is not null then
      raise exception 'Your posting and messaging permissions are muted until %.',
        to_char(v_muted_until at time zone 'UTC', 'Mon DD, YYYY HH24:MI "UTC"');
    end if;
    if new.author_id is distinct from uid then
      raise exception 'You can only reply as yourself.';
    end if;
    if not exists (select 1 from public.hub_posts p where p.id = new.post_id) then
      raise exception 'That post is not available.';
    end if;
    new.body := btrim(coalesce(new.body, ''));
    if char_length(new.body) < 1 then
      raise exception 'Enter a reply.';
    end if;
    if char_length(new.body) > 2000 then
      raise exception 'That reply is too long.';
    end if;
    new.created_at := now();
    new.updated_at := now();
    perform private.hub_note_write(uid, 'reply', 20, 'You can reply again in a little while.');
    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_muted_until := private.muted_until_of(uid);
    if v_muted_until is not null then
      raise exception 'Your posting and messaging permissions are muted until %.',
        to_char(v_muted_until at time zone 'UTC', 'Mon DD, YYYY HH24:MI "UTC"');
    end if;
    if old.author_id is distinct from uid then
      raise exception 'You can only edit your own reply.';
    end if;
    if new.id is distinct from old.id
       or new.post_id is distinct from old.post_id
       or new.author_id is distinct from old.author_id
       or new.created_at is distinct from old.created_at then
      raise exception 'You can only edit your own reply.';
    end if;
    new.body := btrim(coalesce(new.body, ''));
    if char_length(new.body) < 1 then
      raise exception 'Enter a reply.';
    end if;
    if char_length(new.body) > 2000 then
      raise exception 'That reply is too long.';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not cleaning and old.author_id is distinct from uid and not private.is_admin() then
      raise exception 'You can only delete your own reply.';
    end if;
    if not cleaning then
      perform set_config('app.hub_cleanup', 'on', true);
    end if;
    delete from public.hub_reports where reply_id = old.id;
    if not cleaning then
      perform set_config('app.hub_cleanup', 'off', true);
    end if;
    return old;
  end if;
  return null;
end;
$function$;

drop policy if exists hub_posts_insert on public.hub_posts;
create policy hub_posts_insert
  on public.hub_posts
  for insert
  to authenticated
  with check (
    (select private.is_approved((select auth.uid())))
    and not (select private.is_muted((select auth.uid())))
    and author_id = (select auth.uid())
  );

drop policy if exists hub_posts_update on public.hub_posts;
create policy hub_posts_update
  on public.hub_posts
  for update
  to authenticated
  using (
    (select private.is_approved((select auth.uid())))
    and not (select private.is_muted((select auth.uid())))
    and author_id = (select auth.uid())
  )
  with check (
    (select private.is_approved((select auth.uid())))
    and not (select private.is_muted((select auth.uid())))
    and author_id = (select auth.uid())
  );

drop policy if exists hub_replies_insert on public.hub_replies;
create policy hub_replies_insert
  on public.hub_replies
  for insert
  to authenticated
  with check (
    (select private.is_approved((select auth.uid())))
    and not (select private.is_muted((select auth.uid())))
    and author_id = (select auth.uid())
  );

drop policy if exists hub_replies_update on public.hub_replies;
create policy hub_replies_update
  on public.hub_replies
  for update
  to authenticated
  using (
    (select private.is_approved((select auth.uid())))
    and not (select private.is_muted((select auth.uid())))
    and author_id = (select auth.uid())
  )
  with check (
    (select private.is_approved((select auth.uid())))
    and not (select private.is_muted((select auth.uid())))
    and author_id = (select auth.uid())
  );

-- 7. Mute enforcement on 1:1 Messages + Read-only "Coach Trainer App" system thread
create or replace function public.message_can_send(p_trainer uuid, p_client uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select (select auth.uid()) is not null
    and (select auth.uid()) in (p_trainer, p_client)
    and not private.is_muted((select auth.uid()))
    and (
      exists (
        select 1
        from public.trainer_clients c
        where c.trainer_id = p_trainer
          and c.client_id = p_client
          and c.ended_at is null
      )
      or exists (
        select 1
        from public.trainer_temp_links t
        where t.trainer_id = p_trainer
          and t.client_id = p_client
          and t.ended_at is null
          and t.converted_at is null
          and t.expires_at > now()
      )
    );
$function$;

create or replace function public.message_guard()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_muted_until timestamptz;
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null and new.sender_id is distinct from (select auth.uid()) then
      raise exception 'You can only send as yourself.';
    end if;
    new.read_at := null;
    if (select auth.uid()) is not null then
      v_muted_until := private.muted_until_of((select auth.uid()));
      if v_muted_until is not null then
        raise exception 'Your posting and messaging permissions are muted until %.',
          to_char(v_muted_until at time zone 'UTC', 'Mon DD, YYYY HH24:MI "UTC"');
      end if;
      new.created_at := now();
      if not public.message_can_send(new.trainer_id, new.client_id) then
        if public.message_live(new.trainer_id, new.client_id) then
          raise exception 'This conversation is read-only.';
        end if;
        raise exception 'There is no connection.';
      end if;
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.trainer_id is distinct from old.trainer_id
       or new.client_id is distinct from old.client_id
       or new.sender_id is distinct from old.sender_id
       or new.body is distinct from old.body
       or new.created_at is distinct from old.created_at then
      raise exception 'Only read state can change.';
    end if;
    if new.read_at is distinct from old.read_at then
      if old.read_at is not null or new.read_at is null then
        raise exception 'Only read state can change.';
      end if;
    end if;
    if (select auth.uid()) is not null and (select auth.uid()) = old.sender_id then
      raise exception 'You cannot mark your own message read.';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if (select auth.uid()) is not null then
      raise exception 'Messages cannot be deleted.';
    end if;
    return old;
  end if;
  return null;
end;
$function$;

create or replace function public.message_roster()
returns table(
  person_id uuid,
  name text,
  plan text,
  trainer_id uuid,
  client_id uuid,
  avatar_path text,
  verified boolean,
  temporary boolean,
  expires_at timestamptz,
  can_send boolean,
  days_left integer
)
language sql
stable
security definer
set search_path to ''
as $function$
  select
    case when c.trainer_id = (select auth.uid()) then c.client_id else c.trainer_id end,
    private.shown_name(
      p.display_name,
      case
        when c.trainer_id = (select auth.uid())
         and (p.membership = 'enthusiast' or p.intended_plan = 'enthusiast') then 'Enthusiast'
        when c.trainer_id = (select auth.uid()) then 'Client'
        when p.membership = 'master_trainer' then 'Master Trainer'
        else 'Trainer'
      end
    ),
    case
      when c.trainer_id = (select auth.uid())
        and (p.membership = 'enthusiast' or p.intended_plan = 'enthusiast') then 'Enthusiast'
      when c.trainer_id = (select auth.uid()) then 'Free Client'
      when p.membership = 'master_trainer' then 'Master Trainer'
      else 'Trainer'
    end,
    c.trainer_id,
    c.client_id,
    p.avatar_path,
    coalesce(
      p.membership = 'master_trainer'
      and p.verified_until is not null
      and p.verified_until >= current_date,
      false
    ),
    false,
    null::timestamptz,
    not private.is_muted((select auth.uid())),
    null::integer
  from public.trainer_clients c
  join public.profiles p
    on p.id = case when c.trainer_id = (select auth.uid()) then c.client_id else c.trainer_id end
  where private.is_approved((select auth.uid()))
    and c.ended_at is null
    and (select auth.uid()) is not null
    and (c.trainer_id = (select auth.uid()) or c.client_id = (select auth.uid()))
  union all
  select
    case when t.trainer_id = (select auth.uid()) then t.client_id else t.trainer_id end,
    private.shown_name(
      p.display_name,
      case
        when t.trainer_id = (select auth.uid())
         and (p.membership = 'enthusiast' or p.intended_plan = 'enthusiast') then 'Enthusiast'
        when t.trainer_id = (select auth.uid()) then 'Client'
        when p.membership = 'master_trainer' then 'Master Trainer'
        else 'Trainer'
      end
    ),
    case
      when t.trainer_id = (select auth.uid())
        and (p.membership = 'enthusiast' or p.intended_plan = 'enthusiast') then 'Enthusiast'
      when t.trainer_id = (select auth.uid()) then 'Free Client'
      when p.membership = 'master_trainer' then 'Master Trainer'
      else 'Trainer'
    end,
    t.trainer_id,
    t.client_id,
    p.avatar_path,
    coalesce(
      p.membership = 'master_trainer'
      and p.verified_until is not null
      and p.verified_until >= current_date,
      false
    ),
    true,
    t.expires_at,
    (t.expires_at > now()) and not private.is_muted((select auth.uid())),
    case
      when t.expires_at <= now() then 0
      else ceil(extract(epoch from (t.expires_at - now())) / 86400.0)::integer
    end
  from public.trainer_temp_links t
  join public.profiles p
    on p.id = case when t.trainer_id = (select auth.uid()) then t.client_id else t.trainer_id end
  where private.is_approved((select auth.uid()))
    and t.ended_at is null
    and t.converted_at is null
    and (select auth.uid()) is not null
    and (t.trainer_id = (select auth.uid()) or t.client_id = (select auth.uid()))
    and not exists (
      select 1
      from public.trainer_clients c
      where c.trainer_id = t.trainer_id
        and c.client_id = t.client_id
        and c.ended_at is null
    );
$function$;

create or replace function public.message_send(p_person uuid, p_id uuid, p_body text)
returns jsonb
language plpgsql
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  pair record;
  clean text := btrim(coalesce(p_body, ''));
  created public.messages;
  v_muted_until timestamptz;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;
  if p_person = '00000000-0000-0000-0000-000000000001'::uuid then
    raise exception 'This conversation is read-only.';
  end if;
  v_muted_until := private.muted_until_of(uid);
  if v_muted_until is not null then
    raise exception 'Your posting and messaging permissions are muted until %.',
      to_char(v_muted_until at time zone 'UTC', 'Mon DD, YYYY HH24:MI "UTC"');
  end if;
  if p_id is null then raise exception 'Could not send that message.'; end if;
  if char_length(clean) < 1 or char_length(clean) > 2000 then
    raise exception 'Enter a message.';
  end if;
  select * into pair from public.message_pair(p_person);
  if not found then raise exception 'There is no connection.'; end if;
  if not public.message_can_send(pair.trainer, pair.client) then
    if public.message_live(pair.trainer, pair.client) then
      raise exception 'This conversation is read-only.';
    end if;
    raise exception 'There is no connection.';
  end if;
  begin
    insert into public.messages (id, trainer_id, client_id, sender_id, body)
    values (p_id, pair.trainer, pair.client, uid, clean)
    on conflict (id) do nothing
    returning * into created;
  exception
    when insufficient_privilege then
      raise exception 'There is no connection.';
  end;
  if not found then
    select * into created from public.messages where id = p_id;
    if not found
       or created.sender_id is distinct from uid
       or created.trainer_id is distinct from pair.trainer
       or created.client_id is distinct from pair.client then
      raise exception 'Could not send that message.';
    end if;
  end if;
  return jsonb_build_object(
    'id', created.id,
    'senderId', created.sender_id,
    'mine', true,
    'body', created.body,
    'at', created.created_at,
    'readAt', created.read_at
  );
end;
$function$;

create or replace function public.moderation_notices_list()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;

  return jsonb_build_object(
    'mutedUntil', private.muted_until_of(uid),
    'unreadCount', (
      select count(*)::int
      from public.moderation_actions a
      where a.user_id = uid
        and a.action in ('warning', 'mute')
        and a.message_body is not null
        and a.read_at is null
    ),
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'action', a.action,
        'ruleNumber', a.rule_number,
        'ruleName', a.rule_name,
        'body', a.message_body,
        'mutedUntil', a.muted_until,
        'at', a.created_at,
        'readAt', a.read_at
      ) order by a.created_at, a.id)
      from public.moderation_actions a
      where a.user_id = uid
        and a.action in ('warning', 'mute')
        and a.message_body is not null
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function public.moderation_notices_mark_read()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  v_marked integer := 0;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;

  update public.moderation_actions
    set read_at = now()
    where user_id = uid
      and action in ('warning', 'mute')
      and message_body is not null
      and read_at is null;
  get diagnostics v_marked = row_count;

  return jsonb_build_object('ok', true, 'marked', v_marked);
end;
$function$;

revoke all on function public.moderation_notices_list() from public, anon;
revoke all on function public.moderation_notices_mark_read() from public, anon;
grant execute on function public.moderation_notices_list() to authenticated;
grant execute on function public.moderation_notices_mark_read() to authenticated;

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
            'unread', (
              select count(*)::int from public.moderation_actions a
              where a.user_id = uid
                and a.action in ('warning', 'mute')
                and a.message_body is not null
                and a.read_at is null
            )
          ) as item
        from (
          select message_body, created_at
          from public.moderation_actions
          where user_id = uid
            and action in ('warning', 'mute')
            and message_body is not null
          order by created_at desc, id desc
          limit 1
        ) sn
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
        from (
          select *
          from public.moderation_actions
          where user_id = uid
            and action in ('warning', 'mute')
            and message_body is not null
          order by created_at desc, id desc
          limit 200
        ) a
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

create or replace function public.message_read(p_person uuid)
returns jsonb
language plpgsql
set search_path to ''
as $function$
declare
  uid uuid := (select auth.uid());
  pair record;
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;
  if p_person = '00000000-0000-0000-0000-000000000001'::uuid then
    perform public.moderation_notices_mark_read();
    return jsonb_build_object('ok', true);
  end if;
  select * into pair from public.message_pair(p_person);
  if not found then raise exception 'There is no connection.'; end if;
  update public.messages
    set read_at = now()
    where trainer_id = pair.trainer
      and client_id = pair.client
      and sender_id <> uid
      and read_at is null;
  return jsonb_build_object('ok', true);
end;
$function$;

-- 8. Admin moderation RPCs (all SECURITY DEFINER, admin-only, self-ban & admin-protected)
create or replace function public.admin_moderation_members(
  p_search text default null,
  p_filter text default 'all',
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

create or replace function public.admin_moderation_history(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_user jsonb;
begin
  if not private.is_admin() then
    raise exception 'Not authorized.';
  end if;
  if p_user is null then
    raise exception 'Choose an account.';
  end if;

  select jsonb_build_object(
    'id', p.id,
    'displayName', nullif(btrim(p.display_name), ''),
    'email', u.email::text,
    'membership', p.membership,
    'isAdmin', private.is_protected_admin(p.id),
    'warningCount', (
      select count(*)::int
      from public.moderation_actions ma
      where ma.user_id = p.id and ma.action = 'warning'
    ),
    'mutedUntil', p.muted_until,
    'isMuted', (p.muted_until is not null and p.muted_until > now()),
    'bannedAt', p.banned_at,
    'banReason', p.ban_reason
  )
  into v_user
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = p_user;

  if v_user is null then
    raise exception 'That account was not found.';
  end if;

  return jsonb_build_object(
    'user', v_user,
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'userId', a.user_id,
        'actorId', a.actor_id,
        'action', a.action,
        'ruleNumber', a.rule_number,
        'ruleName', a.rule_name,
        'reason', a.reason,
        'messageBody', a.message_body,
        'mutedUntil', a.muted_until,
        'createdAt', a.created_at,
        'readAt', a.read_at
      ) order by a.created_at desc, a.id desc)
      from public.moderation_actions a
      where a.user_id = p_user
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function public.admin_warn_user(
  p_user uuid,
  p_rule_number smallint,
  p_rule_name text,
  p_reason text,
  p_message_body text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_body text := btrim(coalesce(p_message_body, ''));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_rule_name text := nullif(btrim(coalesce(p_rule_name, '')), '');
  v_row public.moderation_actions;
  v_count integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Not authorized.';
  end if;
  if p_user is null then
    raise exception 'Choose an account.';
  end if;
  if p_user = v_actor or private.is_protected_admin(p_user) then
    raise exception 'Admin accounts cannot be moderated.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'That account was not found.';
  end if;
  if p_rule_number is not null and (p_rule_number < 1 or p_rule_number > 7) then
    raise exception 'Choose a valid rule number (1 to 7).';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception 'Enter a warning message.';
  end if;

  insert into public.moderation_actions (
    user_id, actor_id, action, rule_number, rule_name, reason, message_body
  )
  values (
    p_user, v_actor, 'warning', p_rule_number, v_rule_name, v_reason, v_body
  )
  returning * into v_row;

  select count(*)::int into v_count
  from public.moderation_actions
  where user_id = p_user and action = 'warning';

  return jsonb_build_object(
    'ok', true,
    'actionId', v_row.id,
    'createdAt', v_row.created_at,
    'warningCount', v_count
  );
end;
$function$;

create or replace function public.admin_mute_user(
  p_user uuid,
  p_hours integer,
  p_rule_number smallint,
  p_rule_name text,
  p_reason text,
  p_message_body text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_body text := btrim(coalesce(p_message_body, ''));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_rule_name text := nullif(btrim(coalesce(p_rule_name, '')), '');
  v_until timestamptz;
  v_row public.moderation_actions;
begin
  if not private.is_admin() then
    raise exception 'Not authorized.';
  end if;
  if p_user is null then
    raise exception 'Choose an account.';
  end if;
  if p_user = v_actor or private.is_protected_admin(p_user) then
    raise exception 'Admin accounts cannot be moderated.';
  end if;
  if p_hours is null or p_hours < 1 or p_hours > 8760 then
    raise exception 'Choose a mute duration between 1 and 8760 hours.';
  end if;
  if p_rule_number is not null and (p_rule_number < 1 or p_rule_number > 7) then
    raise exception 'Choose a valid rule number (1 to 7).';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception 'Enter a mute notice message.';
  end if;

  perform set_config('app.moderation_write', 'on', true);
  update public.profiles
    set muted_until = now() + make_interval(hours => p_hours)
    where id = p_user
    returning muted_until into v_until;
  perform set_config('app.moderation_write', 'off', true);

  if not found then
    raise exception 'That account was not found.';
  end if;

  insert into public.moderation_actions (
    user_id, actor_id, action, rule_number, rule_name, reason, message_body, muted_until
  )
  values (
    p_user, v_actor, 'mute', p_rule_number, v_rule_name, v_reason, v_body, v_until
  )
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'actionId', v_row.id,
    'mutedUntil', v_until,
    'createdAt', v_row.created_at
  );
end;
$function$;

create or replace function public.admin_unmute_user(
  p_user uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_row public.moderation_actions;
begin
  if not private.is_admin() then
    raise exception 'Not authorized.';
  end if;
  if p_user is null then
    raise exception 'Choose an account.';
  end if;
  if p_user = v_actor or private.is_protected_admin(p_user) then
    raise exception 'Admin accounts cannot be moderated.';
  end if;

  perform set_config('app.moderation_write', 'on', true);
  update public.profiles
    set muted_until = null
    where id = p_user;
  perform set_config('app.moderation_write', 'off', true);

  if not found then
    raise exception 'That account was not found.';
  end if;

  insert into public.moderation_actions (
    user_id, actor_id, action, reason
  )
  values (
    p_user, v_actor, 'unmute', v_reason
  )
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'actionId', v_row.id,
    'createdAt', v_row.created_at
  );
end;
$function$;

create or replace function public.admin_delete_hub_item(
  p_kind text,
  p_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_author uuid;
  v_row public.moderation_actions;
begin
  if not private.is_admin() then
    raise exception 'Not authorized.';
  end if;
  if p_id is null or v_kind not in ('post', 'reply') then
    raise exception 'Choose a post or reply to delete.';
  end if;

  if v_kind = 'post' then
    select author_id into v_author from public.hub_posts where id = p_id;
    if not found then
      raise exception 'That post was not found.';
    end if;
    delete from public.hub_posts where id = p_id;
  else
    select author_id into v_author from public.hub_replies where id = p_id;
    if not found then
      raise exception 'That reply was not found.';
    end if;
    delete from public.hub_replies where id = p_id;
  end if;

  insert into public.moderation_actions (
    user_id, actor_id, action, reason
  )
  values (
    v_author, v_actor, 'hub_delete', v_reason
  )
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'deleted', v_kind,
    'id', p_id,
    'authorId', v_author,
    'actionId', v_row.id
  );
end;
$function$;

-- 9. Service-role helper for admin-ban-user Edge Function:
--    Applies 7-day grace window to solo Free Clients (matching prepare_account_deletion),
--    ends trainer/client links, cleans up non-grace copies & hub events, and revokes all Auth sessions.
create or replace function public.prepare_account_ban(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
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
  if private.is_protected_admin(p_user) then
    raise exception 'Admin accounts cannot be banned.';
  end if;

  select coalesce(p.membership, '') into v_role
  from public.profiles p
  where p.id = p_user;

  if not found then
    raise exception 'That account was not found.';
  end if;

  -- Grant 7-day grace window to solo Free Clients BEFORE ending trainer_clients links
  -- Also check active trainer_clients directly in case Stripe webhook already cleared membership.
  if v_role in ('trainer', 'master_trainer')
     or exists (
       select 1 from public.trainer_clients c
       where c.trainer_id = p_user and c.ended_at is null
     ) then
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

  update public.trainer_clients
    set ended_at = now()
    where ended_at is null
      and (trainer_id = p_user or client_id = p_user);

  update public.trainer_temp_links
    set ended_at = now()
    where ended_at is null
      and converted_at is null
      and (trainer_id = p_user or client_id = p_user);

  delete from private.hub_events where user_id = p_user;

  -- Immediately revoke all active sessions & refresh tokens
  delete from auth.sessions where user_id = p_user;
  delete from auth.refresh_tokens where user_id = p_user::text;

  return jsonb_build_object('ok', true, 'free_clients', v_n);
end;
$function$;

revoke all on function public.admin_moderation_members(text, text, integer, integer) from public, anon;
revoke all on function public.admin_moderation_history(uuid) from public, anon;
revoke all on function public.admin_warn_user(uuid, smallint, text, text, text) from public, anon;
revoke all on function public.admin_mute_user(uuid, integer, smallint, text, text, text) from public, anon;
revoke all on function public.admin_unmute_user(uuid, text) from public, anon;
revoke all on function public.admin_delete_hub_item(text, uuid, text) from public, anon;
revoke all on function public.prepare_account_ban(uuid) from public, anon, authenticated;

grant execute on function public.admin_moderation_members(text, text, integer, integer) to authenticated;
grant execute on function public.admin_moderation_history(uuid) to authenticated;
grant execute on function public.admin_warn_user(uuid, smallint, text, text, text) to authenticated;
grant execute on function public.admin_mute_user(uuid, integer, smallint, text, text, text) to authenticated;
grant execute on function public.admin_unmute_user(uuid, text) to authenticated;
grant execute on function public.admin_delete_hub_item(text, uuid, text) to authenticated;
grant execute on function public.prepare_account_ban(uuid) to service_role;

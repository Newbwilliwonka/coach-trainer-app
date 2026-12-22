-- Pinned Trainer Hub Welcome post and per-user unread state for new members.
-- Apply once in the Supabase SQL editor AFTER 20261221203650_v1_profile_avatars_app_wide.sql
-- and 20261220235500_v1_admin_moderation_bugbot_fixes.sql:
--   Dashboard → SQL → New query → paste this file → Run.
-- Do not run this from the app. This file was not applied to the live project.
-- Safe to run again. A second run does not duplicate rows, policies, or
-- functions, and it does not move welcome_pinned_at once that stamp is set.
-- No inner transaction.
--
-- What it stores
--   public.hub_posts.welcome_pinned_at
--     When this post became the Welcome pin. Empty for every other post.
--     The known Welcome post is stamped from created_at when that row is
--     present and the stamp is still empty.
--   public.hub_post_reads
--     One row per person per post they opened. Only that person can read
--     or write the row.
--
-- Who gets the pin
--   Every approved Free Client, Enthusiast, Trainer, and Master Trainer
--   whose profile was created at or after welcome_pinned_at. The post
--   author and anyone created before that stamp do not get the pin or
--   the unread badge.
--
-- What the counts are
--   public.nav_badges()
--     Hub still counts unread replies and open trainer requests. It also
--     counts 1 for an eligible unread Welcome post. Opening Hub still
--     stamps hub_at and still clears replies and requests. It does not
--     mark the Welcome post read, so the Hub count stays at least 1 until
--     that person opens the Welcome post.
--   public.hub_unread_replies()
--     Unread replies on this person's own posts, plus 1 on the Welcome
--     post while it is unread for this person.
--   public.hub_welcome_unread()
--     True when the signed-in person still has an unread Welcome pin.
--   public.mark_hub_post_read(p_post_id)
--     Records that this person opened the post. A second call does nothing.

alter table public.hub_posts
  add column if not exists welcome_pinned_at timestamptz;

comment on column public.hub_posts.welcome_pinned_at is
  'When this Hub post became the Welcome pin for new members. Empty for every other post.';

update public.hub_posts
set welcome_pinned_at = created_at
where id = '010266e3-597b-4eef-b476-d86c3e547e15'
  and welcome_pinned_at is null;

create table if not exists public.hub_post_reads (
  post_id uuid not null references public.hub_posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

comment on table public.hub_post_reads is
  'When this person opened a Hub post. Only they can read or write the row.';

alter table public.hub_post_reads enable row level security;

revoke all on public.hub_post_reads from public, anon, authenticated;
grant select, insert, update on public.hub_post_reads to authenticated;

drop policy if exists hub_post_reads_select on public.hub_post_reads;
create policy hub_post_reads_select
  on public.hub_post_reads
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists hub_post_reads_insert on public.hub_post_reads;
create policy hub_post_reads_insert
  on public.hub_post_reads
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists hub_post_reads_update on public.hub_post_reads;
create policy hub_post_reads_update
  on public.hub_post_reads
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create index if not exists hub_post_reads_user_idx
  on public.hub_post_reads (user_id, post_id);

create or replace function private.hub_posts_welcome_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.welcome_pinned_at := null;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.welcome_pinned_at := old.welcome_pinned_at;
    return new;
  end if;
  return new;
end;
$fn$;

revoke all on function private.hub_posts_welcome_guard() from public, anon, authenticated;

drop trigger if exists hub_posts_welcome_guard on public.hub_posts;
create trigger hub_posts_welcome_guard
  before insert or update on public.hub_posts
  for each row execute function private.hub_posts_welcome_guard();

create or replace function private.hub_welcome_unread_for(uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  me public.profiles;
  who uuid := (select auth.uid());
begin
  if who is null or uid is distinct from who then
    return false;
  end if;
  if not private.is_approved(who) then
    return false;
  end if;
  select * into me from public.profiles where id = who;
  if not found then
    return false;
  end if;
  if me.membership not in ('free_client', 'enthusiast', 'trainer', 'master_trainer') then
    return false;
  end if;
  return exists (
    select 1
    from public.hub_posts p
    where p.welcome_pinned_at is not null
      and p.author_id <> who
      and me.created_at >= p.welcome_pinned_at
      and not exists (
        select 1
        from public.hub_post_reads r
        where r.post_id = p.id
          and r.user_id = who
      )
  );
end;
$fn$;

revoke all on function private.hub_welcome_unread_for(uuid) from public, anon, authenticated;
grant execute on function private.hub_welcome_unread_for(uuid) to authenticated;

create or replace function public.hub_welcome_unread()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.hub_welcome_unread_for((select auth.uid()));
$$;

create or replace function public.mark_hub_post_read(p_post_id uuid)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  stamp timestamptz := now();
begin
  if uid is null then
    raise exception 'Sign in first.';
  end if;
  if p_post_id is null or not exists (
    select 1 from public.hub_posts p where p.id = p_post_id
  ) then
    return null;
  end if;
  if not private.is_approved(uid) then
    raise exception 'Your account is waiting for approval.';
  end if;
  insert into public.hub_post_reads (post_id, user_id, read_at)
  values (p_post_id, uid, stamp)
  on conflict (post_id, user_id) do nothing;
  return stamp;
end;
$$;

create or replace function public.hub_unread_replies()
returns table (post_id uuid, unread int)
language sql
stable
security invoker
set search_path = ''
as $$
  with reply_unread as (
    select p.id as post_id,
           count(r.id)::int as unread
    from public.hub_posts p
    left join public.hub_post_seen s
      on s.user_id = p.author_id
     and s.post_id = p.id
    left join public.hub_replies r
      on r.post_id = p.id
     and r.author_id <> p.author_id
     and r.created_at > coalesce(s.seen_at, '-infinity'::timestamptz)
    where p.author_id = (select auth.uid())
    group by p.id
    having count(r.id) > 0
  ),
  welcome_unread as (
    select p.id as post_id,
           1 as unread
    from public.hub_posts p
    where p.welcome_pinned_at is not null
      and private.hub_welcome_unread_for((select auth.uid()))
  )
  select coalesce(r.post_id, w.post_id) as post_id,
         (coalesce(r.unread, 0) + coalesce(w.unread, 0))::int as unread
  from reply_unread r
  full outer join welcome_unread w on w.post_id = r.post_id
  where (coalesce(r.unread, 0) + coalesce(w.unread, 0)) > 0;
$$;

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
  p.welcome_pinned_at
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

revoke all on function public.nav_badges() from public, anon, authenticated;
revoke all on function public.hub_unread_replies() from public, anon, authenticated;
revoke all on function public.hub_welcome_unread() from public, anon, authenticated;
revoke all on function public.mark_hub_post_read(uuid) from public, anon, authenticated;
grant execute on function public.nav_badges() to authenticated;
grant execute on function public.hub_unread_replies() to authenticated;
grant execute on function public.hub_welcome_unread() to authenticated;
grant execute on function public.mark_hub_post_read(uuid) to authenticated;

revoke all on table public.hub_feed from public, anon, authenticated;
grant select on table public.hub_feed to authenticated;

notify pgrst, 'reload schema';

-- v1 Admin Moderation Bugbot Round 3 follow-up fixes (PR #228):
-- Drop public.profiles.pre_ban_access_approved and restore private.lock_moderation_columns()
-- to guard only muted_until, banned_at, and ban_reason (ban/unban never modify access_approved).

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

alter table public.profiles
  drop column if exists pre_ban_access_approved;

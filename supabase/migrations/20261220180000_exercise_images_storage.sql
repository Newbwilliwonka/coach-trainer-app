-- Private custom exercise images.
-- Apply once in the Supabase SQL editor AFTER
-- 20261220160000_share_push_expected_user.sql.
-- Do not run this from the app. Do not apply it to the live project until
-- William approves it. Safe to run again.
--
-- The bucket is private. Files load only through short-lived signed URLs.
-- There is no hard file-size limit; the app shrinks images on upload.
-- Allowed types: image/webp, image/jpeg, image/png, image/gif.
-- Object path: <owner_uid>/<image_id>.<ext>
--
-- Who can write: the approved owner, and only Enthusiast, Trainer, or
-- Master Trainer. Free Client cannot insert, update, or delete.
-- Who can read:
--   the approved owner
--   an approved linked Free Client or Enthusiast, for their trainer's images
--   an approved linked Trainer or Master Trainer, for a linked Enthusiast's
--     images only while share_with_trainer is on
-- Membership wins over intended_plan whenever membership is a real tier.
-- intended_plan counts only when membership is none. A Trainer or Master
-- Trainer is never treated as a client reader, even if intended_plan is
-- still enthusiast. A Free Client owner is never treated as a trainer.
-- Ending the trainer-client link removes both sides' access.
-- The access_approved gate (private.is_approved) stays on every policy.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Owner folder from a clean object path, or null when the path is unsafe.
create or replace function private.exercise_image_owner_id(object_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $fn$
declare
  folder text;
  filename text;
  image_id text;
  ext text;
begin
  if object_name is null or object_name = '' then
    return null;
  end if;
  if object_name like '%..%'
     or object_name like '/%'
     or object_name like '%/'
     or object_name like '%//%'
     or position('/' in object_name) = 0 then
    return null;
  end if;
  if array_length(string_to_array(object_name, '/'), 1) is distinct from 2 then
    return null;
  end if;
  folder := split_part(object_name, '/', 1);
  filename := split_part(object_name, '/', 2);
  if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  if filename !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(webp|jpg|jpeg|png|gif)$' then
    return null;
  end if;
  image_id := regexp_replace(filename, '\.(webp|jpg|jpeg|png|gif)$', '');
  ext := substring(filename from '\.([^.]+)$');
  if image_id is null or image_id = '' or ext is null then
    return null;
  end if;
  if image_id like '%..%' or image_id like '.%' or image_id like '%.' then
    return null;
  end if;
  return folder::uuid;
end;
$fn$;

revoke all on function private.exercise_image_owner_id(text) from public, anon;
grant execute on function private.exercise_image_owner_id(text) to authenticated;

-- Enthusiast, Trainer, or Master Trainer. Free Client cannot write images.
create or replace function private.exercise_image_can_write_role(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select uid is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = uid
        and p.membership in ('enthusiast', 'trainer', 'master_trainer')
    );
$fn$;

revoke all on function private.exercise_image_can_write_role(uuid) from public, anon;
grant execute on function private.exercise_image_can_write_role(uuid) to authenticated;

create or replace function private.exercise_image_owns(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select (select auth.uid()) is not null
    and private.exercise_image_owner_id(object_name) is not null
    and private.exercise_image_owner_id(object_name) = (select auth.uid())
    and private.exercise_image_can_write_role((select auth.uid()));
$fn$;

revoke all on function private.exercise_image_owns(text) from public, anon;
grant execute on function private.exercise_image_owns(text) to authenticated;

-- Membership wins over intended_plan when membership is a real tier.
create or replace function private.exercise_image_effective_role(uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  select case
    when p.membership in ('free_client', 'enthusiast', 'trainer', 'master_trainer')
      then p.membership
    when p.intended_plan in ('enthusiast', 'trainer', 'master_trainer')
      then p.intended_plan
    else p.membership
  end
  from public.profiles p
  where p.id = uid;
$fn$;

revoke all on function private.exercise_image_effective_role(uuid) from public, anon;
grant execute on function private.exercise_image_effective_role(uuid) to authenticated;

-- Linked client sees the trainer's images. Linked trainer sees a linked
-- Enthusiast's images only while sharing is on. Membership wins over
-- intended_plan, so a Trainer is never treated as a client reader.
create or replace function private.exercise_image_can_read(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  owner uuid;
  reader uuid;
  reader_role text;
  owner_role text;
  sharing_on boolean;
begin
  reader := (select auth.uid());
  owner := private.exercise_image_owner_id(object_name);
  if reader is null or owner is null then
    return false;
  end if;
  if owner = reader then
    return true;
  end if;

  reader_role := private.exercise_image_effective_role(reader);
  owner_role := private.exercise_image_effective_role(owner);

  if reader_role in ('free_client', 'enthusiast')
     and owner_role in ('trainer', 'master_trainer')
     and public.workout_linked(owner, reader) then
    return true;
  end if;

  if reader_role in ('trainer', 'master_trainer')
     and owner_role = 'enthusiast' then
    select coalesce(p.share_with_trainer, false) into sharing_on
    from public.profiles p
    where p.id = owner;
    if sharing_on and public.workout_linked(reader, owner) then
      return true;
    end if;
  end if;

  return false;
end;
$fn$;

revoke all on function private.exercise_image_can_read(text) from public, anon;
grant execute on function private.exercise_image_can_read(text) to authenticated;

-- The image file is private. Skipped when Storage is not installed (local tests).
do $exercise_images$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'Exercise image bucket was not created here because Supabase Storage is not installed. Run this file in the Supabase SQL editor.';
    return;
  end if;

  insert into storage.buckets (id, name, public)
  values ('exercise-images', 'exercise-images', false)
  on conflict (id) do update set public = false;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit'
  ) then
    update storage.buckets set file_size_limit = null where id = 'exercise-images';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types'
  ) then
    update storage.buckets
      set allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'image/gif']::text[]
      where id = 'exercise-images';
  end if;

  execute 'alter table storage.objects enable row level security';
  execute 'drop policy if exists exercise_images_select on storage.objects';
  execute 'drop policy if exists exercise_images_insert_own on storage.objects';
  execute 'drop policy if exists exercise_images_update_own on storage.objects';
  execute 'drop policy if exists exercise_images_delete_own on storage.objects';
  execute $pol$
    create policy exercise_images_select
    on storage.objects
    for select
    to authenticated
    using (
      bucket_id = 'exercise-images'
      and private.is_approved((select auth.uid()))
      and private.exercise_image_can_read(name)
    )
  $pol$;
  execute $pol$
    create policy exercise_images_insert_own
    on storage.objects
    for insert
    to authenticated
    with check (
      bucket_id = 'exercise-images'
      and private.is_approved((select auth.uid()))
      and private.exercise_image_owns(name)
    )
  $pol$;
  execute $pol$
    create policy exercise_images_update_own
    on storage.objects
    for update
    to authenticated
    using (
      bucket_id = 'exercise-images'
      and private.is_approved((select auth.uid()))
      and private.exercise_image_owns(name)
    )
    with check (
      bucket_id = 'exercise-images'
      and private.is_approved((select auth.uid()))
      and private.exercise_image_owns(name)
    )
  $pol$;
  execute $pol$
    create policy exercise_images_delete_own
    on storage.objects
    for delete
    to authenticated
    using (
      bucket_id = 'exercise-images'
      and private.is_approved((select auth.uid()))
      and private.exercise_image_owns(name)
    )
  $pol$;
end
$exercise_images$;

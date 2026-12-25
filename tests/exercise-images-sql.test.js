// Private exercise-images bucket, path checks, and Storage RLS.
// Local Postgres only. Does not touch the live project.
// node tests/exercise-images-sql.test.js
const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261220180000_exercise_images_storage.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');
[
  "values ('exercise-images', 'exercise-images', false)",
  'file_size_limit = null',
  "array['image/webp', 'image/jpeg', 'image/png', 'image/gif']",
  'private.is_approved',
  'exercise_images_select',
  'exercise_images_insert_own',
  'exercise_images_update_own',
  'exercise_images_delete_own',
  'public.workout_linked',
  'private.exercise_image_effective_role',
  'Membership wins over intended_plan',
  'revoke all on function private.exercise_image_can_read(text) from public, anon',
  'grant execute on function private.exercise_image_can_read(text) to authenticated'
].forEach(function (bit) {
  assert.ok(sqlText.indexOf(bit) !== -1, bit);
});
assert.ok(sqlText.indexOf('public = true') === -1);
assert.ok(!/\b(sk|rk)_(live|test)_/i.test(sqlText));

const T = '11111111-1111-4111-8111-111111111111';
const M = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const F = '22222222-2222-4222-8222-222222222222';
const E = '33333333-3333-4333-8333-333333333333';
const P = '44444444-4444-4444-8444-444444444444';
const S = '55555555-5555-4555-8555-555555555555';
const U = '66666666-6666-4666-8666-666666666666';
const N = '77777777-7777-4777-8777-777777777777';
const IE = '88888888-8888-4888-8888-888888888888';
const IT = '99999999-9999-4999-8999-999999999999';
const NE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const UT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const UM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const FC = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const FR = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const IMG_T = T + '/img_coach.jpg';
const IMG_E = E + '/img_fan.png';
const IMG_P = P + '/img_priv.webp';
const IMG_M = M + '/img_master.gif';
const IMG_N = N + '/img_nina.jpg';
const IMG_IT = IT + '/img_intended.jpg';
const IMG_NE = NE + '/img_neo.jpg';
const IMG_FC = FC + '/img_free_owner.jpg';

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-d', db];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else {
    args.push('-f', '-');
    opts.input = sql;
  }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }
  return res.stdout || '';
}

psql('postgres', 'drop database if exists wb_exercise_images_test;\ncreate database wb_exercise_images_test;\n');
psql('wb_exercise_images_test', `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key, email text, encrypted_password text, raw_user_meta_data jsonb);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;

create schema if not exists storage;
create table storage.buckets (
  id text primary key,
  name text,
  public boolean,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text,
  name text,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create or replace function storage.foldername(name text)
returns text[]
language plpgsql
as $$
declare
  parts text[];
begin
  select string_to_array(name, '/') into parts;
  return parts[1:array_length(parts,1)-1];
end
$$;
grant usage on schema storage to authenticated, anon, service_role;
grant select on storage.buckets to authenticated, anon, service_role;
grant select, insert, update, delete on storage.objects to authenticated, service_role;
grant execute on function storage.foldername(text) to authenticated, anon, service_role;
`);

const migrations = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .filter(function (name) { return name.endsWith('.sql'); })
  .sort();
migrations.forEach(function (name) {
  psql('wb_exercise_images_test', null, path.join(root, 'supabase/migrations', name));
});
psql('wb_exercise_images_test', null, path.join(root, migration));

const setup = `
insert into auth.users (id, email) values
  ('${T}', 'coach@example.com'),
  ('${M}', 'master@example.com'),
  ('${F}', 'free@example.com'),
  ('${E}', 'fan@example.com'),
  ('${P}', 'priv@example.com'),
  ('${S}', 'stranger@example.com'),
  ('${U}', 'wait@example.com'),
  ('${N}', 'nina@example.com'),
  ('${IE}', 'intended-fan@example.com'),
  ('${IT}', 'intended-coach@example.com'),
  ('${NE}', 'neo@example.com'),
  ('${UT}', 'upgraded-trainer@example.com'),
  ('${UM}', 'upgraded-master@example.com'),
  ('${FC}', 'free-owner@example.com'),
  ('${FR}', 'free-reader@example.com');
update public.profiles set access_approved = true, complimentary = true, membership = 'trainer', display_name = 'Coach' where id = '${T}';
update public.profiles set access_approved = true, complimentary = true, membership = 'master_trainer', display_name = 'Master' where id = '${M}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Free' where id = '${F}';
update public.profiles set access_approved = true, complimentary = true, membership = 'enthusiast', intended_plan = 'enthusiast', share_with_trainer = true, display_name = 'Fan' where id = '${E}';
update public.profiles set access_approved = true, complimentary = true, membership = 'enthusiast', intended_plan = 'enthusiast', share_with_trainer = false, display_name = 'Priv' where id = '${P}';
update public.profiles set access_approved = true, complimentary = true, membership = 'trainer', display_name = 'Other' where id = '${S}';
update public.profiles set access_approved = false, membership = 'enthusiast', display_name = 'Wait' where id = '${U}';
update public.profiles set access_approved = true, complimentary = true, membership = 'enthusiast', intended_plan = 'enthusiast', share_with_trainer = true, display_name = 'Nina' where id = '${N}';
update public.profiles set access_approved = true, complimentary = true, membership = 'none', intended_plan = 'enthusiast', display_name = 'Intended Fan' where id = '${IE}';
update public.profiles set access_approved = true, complimentary = true, membership = 'none', intended_plan = 'trainer', display_name = 'Intended Coach' where id = '${IT}';
update public.profiles set access_approved = true, complimentary = true, membership = 'enthusiast', intended_plan = 'enthusiast', share_with_trainer = true, display_name = 'Neo' where id = '${NE}';
update public.profiles set access_approved = true, complimentary = true, membership = 'trainer', intended_plan = 'enthusiast', display_name = 'Upgraded Trainer' where id = '${UT}';
update public.profiles set access_approved = true, complimentary = true, membership = 'master_trainer', intended_plan = 'enthusiast', display_name = 'Upgraded Master' where id = '${UM}';
update public.profiles set access_approved = true, membership = 'free_client', intended_plan = 'trainer', display_name = 'Free Owner' where id = '${FC}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Free Reader' where id = '${FR}';
insert into public.trainer_clients (trainer_id, client_id) values
  ('${T}', '${F}'),
  ('${T}', '${E}'),
  ('${T}', '${P}'),
  ('${T}', '${IE}'),
  ('${T}', '${UT}'),
  ('${T}', '${UM}'),
  ('${M}', '${N}'),
  ('${IT}', '${NE}'),
  ('${FC}', '${FR}');

insert into storage.objects (bucket_id, name, owner) values
  ('exercise-images', '${IMG_T}', '${T}'),
  ('exercise-images', '${IMG_E}', '${E}'),
  ('exercise-images', '${IMG_P}', '${P}'),
  ('exercise-images', '${IMG_M}', '${M}'),
  ('exercise-images', '${IMG_N}', '${N}'),
  ('exercise-images', '${IMG_IT}', '${IT}'),
  ('exercise-images', '${IMG_NE}', '${NE}'),
  ('exercise-images', '${IMG_FC}', '${FC}'),
  ('avatars', '${T}/avatar.jpg', '${T}');
`;
psql('wb_exercise_images_test', setup);

const bucket = psql('wb_exercise_images_test', `
select public::text || '|' || coalesce(file_size_limit::text, 'null') || '|' || array_to_string(allowed_mime_types, ',')
from storage.buckets where id = 'exercise-images';
`);
assert.ok(bucket.indexOf('false|null|image/webp,image/jpeg,image/png,image/gif') !== -1, bucket);

function asUser(uid, sql) {
  return `
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '${uid}', false);
${sql}
`;
}

const checks = `
do $$
declare
  n int;
  ok boolean;
begin
  -- path helper rejects traversal and nested folders
  if private.exercise_image_owner_id('${T}/img_coach.jpg') is distinct from '${T}'::uuid then
    raise exception 'clean path was rejected';
  end if;
  if private.exercise_image_owner_id('${T}/../secret.jpg') is not null then
    raise exception 'path traversal was accepted';
  end if;
  if private.exercise_image_owner_id('${T}/nested/img.jpg') is not null then
    raise exception 'nested folder was accepted';
  end if;
  if private.exercise_image_owner_id('${T}/img_coach.exe') is not null then
    raise exception 'unsafe extension was accepted';
  end if;
  if private.exercise_image_owner_id('${T}/photo..jpg') is not null then
    raise exception 'double-dot image id was accepted';
  end if;
  if private.exercise_image_owner_id('${T}/a..b.jpg') is not null then
    raise exception 'embedded double-dot image id was accepted';
  end if;
end $$;

-- owner reads
${asUser(T, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 1 then raise exception 'trainer cannot read own image'; end if;
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_E}';
  if n <> 1 then raise exception 'trainer cannot read sharing enthusiast image'; end if;
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_P}';
  if n <> 0 then raise exception 'trainer read enthusiast image while sharing is off'; end if;
  insert into storage.objects (bucket_id, name, owner) values ('exercise-images', '${T}/img_new.jpg', '${T}');
  update storage.objects set owner = owner where bucket_id = 'exercise-images' and name = '${T}/img_new.jpg';
  begin
    update storage.objects set name = '${S}/img_new.jpg' where bucket_id = 'exercise-images' and name = '${T}/img_new.jpg';
    raise exception 'owner moved an image into another folder';
  exception when insufficient_privilege then null;
  when check_violation then null;
  end;
  if exists (select 1 from storage.objects where name = '${S}/img_new.jpg') then
    raise exception 'moved object is visible in the other folder';
  end if;
  delete from storage.objects where bucket_id = 'exercise-images' and name = '${T}/img_new.jpg';
  if exists (select 1 from storage.objects where name = '${T}/img_new.jpg') then
    raise exception 'owner could not delete own image';
  end if;
end $$;
`)}

${asUser(E, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_E}';
  if n <> 1 then raise exception 'enthusiast cannot read own image'; end if;
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 1 then raise exception 'linked enthusiast cannot read trainer image'; end if;
  insert into storage.objects (bucket_id, name, owner) values ('exercise-images', '${E}/img_more.png', '${E}');
  delete from storage.objects where bucket_id = 'exercise-images' and name = '${E}/img_more.png';
end $$;
`)}

${asUser(F, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 1 then raise exception 'linked free client cannot read trainer image'; end if;
  begin
    insert into storage.objects (bucket_id, name, owner) values ('exercise-images', '${F}/img_free.jpg', '${F}');
    raise exception 'free client inserted an exercise image';
  exception when insufficient_privilege then null;
  when check_violation then null;
  end;
  update storage.objects set owner = owner where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if not found then null; end if;
  delete from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if not exists (select 1 from storage.objects where name = '${IMG_T}') then
    raise exception 'free client deleted a trainer image';
  end if;
end $$;
`)}

${asUser(M, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_M}';
  if n <> 1 then raise exception 'master trainer cannot read own image'; end if;
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_N}';
  if n <> 1 then raise exception 'master trainer cannot read sharing enthusiast image'; end if;
  insert into storage.objects (bucket_id, name, owner) values ('exercise-images', '${M}/img_mt.jpg', '${M}');
  delete from storage.objects where bucket_id = 'exercise-images' and name = '${M}/img_mt.jpg';
end $$;
`)}

${asUser(S, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 0 then raise exception 'stranger read trainer image'; end if;
  begin
    insert into storage.objects (bucket_id, name, owner) values ('exercise-images', '${T}/img_steal.jpg', '${S}');
    raise exception 'stranger inserted into another folder';
  exception when insufficient_privilege then null;
  when check_violation then null;
  end;
end $$;
`)}

${asUser(U, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${U}/img_wait.jpg';
  if n <> 0 then raise exception 'unapproved owner read exercise images'; end if;
  begin
    insert into storage.objects (bucket_id, name, owner) values ('exercise-images', '${U}/img_wait.jpg', '${U}');
    raise exception 'unapproved enthusiast inserted an exercise image';
  exception when insufficient_privilege then null;
  when check_violation then null;
  end;
end $$;
`)}

${asUser(P, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_P}';
  if n <> 1 then raise exception 'enthusiast cannot read own private image'; end if;
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 1 then raise exception 'linked enthusiast lost trainer images when sharing is off'; end if;
end $$;
`)}

${asUser(IE, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 1 then raise exception 'linked intended enthusiast cannot read trainer image'; end if;
  begin
    insert into storage.objects (bucket_id, name, owner) values ('exercise-images', '${IE}/img_ie.jpg', '${IE}');
    raise exception 'intended enthusiast without membership wrote an exercise image';
  exception when insufficient_privilege then null;
  when check_violation then null;
  end;
end $$;
`)}

${asUser(IT, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_NE}';
  if n <> 1 then raise exception 'intended trainer cannot read sharing enthusiast image'; end if;
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_IT}';
  if n <> 1 then raise exception 'intended trainer cannot read own image'; end if;
end $$;
`)}

${asUser(UT, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 0 then raise exception 'upgraded trainer still read the other trainer images'; end if;
end $$;
`)}

${asUser(UM, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 0 then raise exception 'upgraded master trainer still read the other trainer images'; end if;
end $$;
`)}

${asUser(FR, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_FC}';
  if n <> 0 then raise exception 'free client owner was treated as a trainer'; end if;
end $$;
`)}

reset role;
update public.trainer_clients set ended_at = now() where trainer_id = '${T}' and client_id in ('${F}', '${E}');

${asUser(F, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 0 then raise exception 'unlinked free client still reads trainer image'; end if;
end $$;
`)}

${asUser(E, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_T}';
  if n <> 0 then raise exception 'unlinked enthusiast still reads trainer image'; end if;
end $$;
`)}

${asUser(T, `
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'exercise-images' and name = '${IMG_E}';
  if n <> 0 then raise exception 'trainer still reads unlinked enthusiast image'; end if;
  select count(*) into n from storage.objects where bucket_id = 'avatars' and name = '${T}/avatar.jpg';
  if n <> 1 then raise exception 'avatar read policy was broken'; end if;
end $$;
`)}
`;

psql('wb_exercise_images_test', checks);
console.log('EXERCISE IMAGES SQL OK');

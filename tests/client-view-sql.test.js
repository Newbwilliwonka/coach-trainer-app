// Trainer Client view writes, share_status location, and locked birthday/sex.
// Local Postgres only. Does not touch the live project.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const migration = 'supabase/migrations/20261225200000_client_view_trainer_edit.sql';
const sqlText = fs.readFileSync(path.join(root, migration), 'utf8');
[
  'public.client_info_trainer_can_write',
  'public.trainer_save_client_info',
  'public.client_info_guard',
  'public.share_status',
  "set search_path to ''",
  'security definer',
  'private.client_locations',
  'ended_at is null',
  "p_fields ? 'height_cm'",
  "p_fields ? 'weight_kg'",
  "p_fields ? 'goals'",
  "p_fields ? 'goals_other'",
  "notify pgrst, 'reload schema'"
].forEach(function (bit) {
  assert.ok(sqlText.indexOf(bit) !== -1, bit);
});
assert.ok(sqlText.indexOf("if not private.is_approved(uid) then raise exception 'Choose a plan to continue.'; end if;") !== -1);
assert.ok(/function public\.share_status[\s\S]*if uid is null then raise exception 'Sign in first\.'; end if;\s*if not private\.is_approved\(uid\) then raise exception 'Choose a plan to continue\.'; end if;/.test(sqlText));
assert.ok(sqlText.indexOf("nullif(btrim(p_fields->>'height_cm'), '')::numeric") !== -1);
assert.ok(sqlText.indexOf("nullif(btrim(p_fields->>'weight_kg'), '')::numeric") !== -1);
assert.ok(sqlText.indexOf('if not (has_height or has_weight or has_goals or has_other) then') !== -1);
assert.ok(sqlText.indexOf('from public.trainer_temp_links') === -1);
assert.ok(sqlText.indexOf('join public.trainer_temp_links') === -1);
assert.ok(sqlText.indexOf('loc.latitude') === -1);
assert.ok(sqlText.indexOf('loc.longitude') === -1);
assert.ok(!/client_info_insert[\s\S]*trainer/i.test(sqlText));

const T = '11111111-1111-4111-8111-111111111111';
const M = '12121212-1212-4121-8121-121212121212';
const C = '22222222-2222-4222-8222-222222222222';
const E = '33333333-3333-4333-8333-333333333333';
const S = '44444444-4444-4444-8444-444444444444';
const TEMP = '55555555-5555-4555-8555-555555555555';
const WAIT = '66666666-6666-4666-8666-666666666666';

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

const files = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .filter(function (name) { return name.endsWith('.sql'); })
  .sort();

psql('postgres', 'drop database if exists wb_client_view_test;\ncreate database wb_client_view_test;\n');
psql('wb_client_view_test', `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;
create publication supabase_realtime;
`);
files.forEach(function (name) {
  psql('wb_client_view_test', null, path.join(root, 'supabase/migrations', name));
});
psql('wb_client_view_test', null, path.join(root, migration));

psql('wb_client_view_test', `
insert into auth.users (id, email) values
  ('${T}', 'coach@example.com'),
  ('${M}', 'master@example.com'),
  ('${C}', 'sam@example.com'),
  ('${E}', 'ada@example.com'),
  ('${S}', 'stranger@example.com'),
  ('${TEMP}', 'temp@example.com'),
  ('${WAIT}', 'wait@example.com');
update public.profiles set access_approved = true, complimentary = true, membership = 'trainer', display_name = 'Kim Alvarez'
  where id = '${T}';
update public.profiles set access_approved = true, complimentary = true, membership = 'master_trainer', display_name = 'Marco Reyes'
  where id = '${M}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Sam Pike',
  bio = 'New to strength training.', city = 'Dallas', state = 'Texas', online_only = true
  where id = '${C}';
update public.profiles set access_approved = true, complimentary = true, membership = 'enthusiast', display_name = 'Ada Rivera',
  bio = 'Training for my first half marathon.', city = 'Houston', state = 'TX', online_only = false
  where id = '${E}';
update public.profiles set access_approved = true, complimentary = true, membership = 'enthusiast', display_name = 'Stranger'
  where id = '${S}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Temp Client',
  city = 'Austin', state = 'TX'
  where id = '${TEMP}';
update public.profiles set access_approved = false, membership = 'trainer', display_name = 'Waiting Coach'
  where id = '${WAIT}';
insert into public.trainer_clients (trainer_id, client_id) values ('${T}', '${E}'), ('${M}', '${C}');
insert into public.trainer_temp_links (trainer_id, client_id, expires_at)
  values ('${T}', '${TEMP}', now() + interval '5 days');
insert into private.client_locations (client_id, latitude, longitude, city, region, country)
  values ('${E}', 30.27, -97.74, 'Austin', 'TX', 'US');
`);

function asUser(uid, sql) {
  return psql('wb_client_view_test', "set role authenticated;\nselect set_config('request.jwt.claim.sub', '" + uid + "', false);\n" + sql);
}

psql('wb_client_view_test', `
set role authenticated;
select set_config('request.jwt.claim.sub', '${E}', false);
insert into public.client_info (user_id, birthday, sex, height_cm, weight_kg, goals, goals_other)
values ('${E}', '1991-03-14', 'female', 167.6, 64.41, array['General health and fitness'], null);
`);

const statusAda = asUser(T, "select public.share_status('" + E + "'::uuid);");
assert.ok(statusAda.indexOf('Ada Rivera') !== -1);
assert.ok(statusAda.indexOf('Austin') !== -1);
assert.ok(statusAda.indexOf('TX') !== -1);
assert.ok(statusAda.indexOf('half marathon') !== -1);
assert.ok(statusAda.indexOf('30.27') === -1);
assert.ok(statusAda.indexOf('-97.74') === -1);
assert.ok(statusAda.indexOf('@') === -1);
assert.ok(statusAda.indexOf('ada@example.com') === -1);
assert.ok(statusAda.indexOf('"onlineOnly": false') !== -1 || statusAda.indexOf('"onlineOnly":false') !== -1);

const statusSam = asUser(M, "select public.share_status('" + C + "'::uuid);");
asUser(M, `
do $$
declare saved jsonb;
begin
  saved := public.trainer_save_client_info('${C}', '{"height_cm":180,"weight_kg":80,"goals":["General health and fitness"],"goals_other":null}'::jsonb);
  if saved->>'birthday' is not null or saved->>'sex' is not null then
    raise exception 'master insert wrote birthday or sex %', saved;
  end if;
  if (saved->>'height_cm')::numeric is distinct from 180 then
    raise exception 'master height %', saved;
  end if;
end $$;
`);
assert.ok(statusSam.indexOf('"onlineOnly": true') !== -1 || statusSam.indexOf('"onlineOnly":true') !== -1);
assert.ok(statusSam.indexOf('Dallas') === -1);
assert.ok(statusSam.indexOf('New to strength training.') !== -1);

asUser(T, `
do $$
declare
  saved jsonb;
  n int;
begin
  if not public.client_info_trainer_can_write('${E}') then
    raise exception 'linked trainer cannot write';
  end if;
  saved := public.trainer_save_client_info('${E}', '{"height_cm":170.2,"weight_kg":65.5}'::jsonb);
  if saved->>'birthday' is distinct from '1991-03-14' then
    raise exception 'metrics save changed birthday %', saved;
  end if;
  if saved->>'sex' is distinct from 'female' then
    raise exception 'metrics save changed sex %', saved;
  end if;
  if (saved->>'height_cm')::numeric is distinct from 170.2 then
    raise exception 'height not saved %', saved;
  end if;
  if saved->'goals' is distinct from '["General health and fitness"]'::jsonb then
    raise exception 'metrics save wiped goals %', saved;
  end if;
  saved := public.trainer_save_client_info('${E}', '{"goals":["Athletic performance","Other"],"goals_other":"Track a 10k"}'::jsonb);
  if (saved->>'height_cm')::numeric is distinct from 170.2 then
    raise exception 'goals save wiped height %', saved;
  end if;
  if saved->>'goals_other' is distinct from 'Track a 10k' then
    raise exception 'goals other not saved %', saved;
  end if;
  saved := public.trainer_save_client_info('${E}', '{"weight_kg":null}'::jsonb);
  if saved->>'weight_kg' is not null then
    raise exception 'weight clear failed %', saved;
  end if;
  if (saved->>'height_cm')::numeric is distinct from 170.2 then
    raise exception 'weight clear wiped height %', saved;
  end if;
  begin
    update public.client_info set weight_kg = 90 where user_id = '${E}';
    get diagnostics n = row_count;
    if n <> 0 then
      raise exception 'direct trainer update succeeded';
    end if;
  end;
  begin
    perform public.trainer_save_client_info('${E}', '{"birthday":"1990-01-01"}'::jsonb);
    raise exception 'birthday-only payload was accepted';
  exception when others then
    if SQLERRM like '%birthday-only payload was accepted%' then raise; end if;
    if SQLERRM not like '%Could not save client info.%' then raise; end if;
  end;
  if (select birthday from public.client_info where user_id = '${E}') is distinct from '1991-03-14' then
    raise exception 'birthday written by trainer rpc';
  end if;
  begin
    update public.client_info set birthday = '1990-01-01' where user_id = '${E}';
    get diagnostics n = row_count;
    if n <> 0 then
      raise exception 'direct trainer birthday update succeeded';
    end if;
  end;
end $$;
`);

asUser(T, `
do $$
begin
  begin
    perform public.trainer_save_client_info('${S}', '{"height_cm":170}'::jsonb);
    raise exception 'stranger client save succeeded';
  exception when others then
    if SQLERRM like '%stranger client save succeeded%' then raise; end if;
  end;
  begin
    perform public.trainer_save_client_info('${TEMP}', '{"height_cm":170}'::jsonb);
    raise exception 'temp link save succeeded';
  exception when others then
    if SQLERRM like '%temp link save succeeded%' then raise; end if;
  end;
  if public.client_info_trainer_can_write('${TEMP}') then
    raise exception 'temp link counted as write';
  end if;
end $$;
`);

asUser(S, `
do $$
begin
  begin
    perform public.share_status('${E}');
    raise exception 'stranger read status';
  exception when others then
    if SQLERRM like '%stranger read status%' then raise; end if;
  end;
end $$;
`);

asUser(WAIT, `
do $$
begin
  if public.client_info_trainer_can_write('${E}') then
    raise exception 'unapproved trainer can write';
  end if;
end $$;
`);


asUser(WAIT, `
do $$
declare
  msg text;
begin
  begin
    perform public.share_status('${E}');
    raise exception 'unapproved trainer read status';
  exception when others then
    get stacked diagnostics msg = MESSAGE_TEXT;
    if msg like '%unapproved trainer read status%' then raise; end if;
    if msg is distinct from 'Choose a plan to continue.' then
      raise exception 'unapproved share_status message %', msg;
    end if;
  end;
end $$;
`);

asUser(T, `
do $$
declare
  saved jsonb;
  before_at timestamptz;
  after_at timestamptz;
begin
  saved := public.trainer_save_client_info('${E}', '{"height_cm":171.5,"weight_kg":66.2}'::jsonb);
  saved := public.trainer_save_client_info('${E}', '{"height_cm":"","weight_kg":"  "}'::jsonb);
  if saved->>'height_cm' is not null then
    raise exception 'blank height was not cleared %', saved;
  end if;
  if saved->>'weight_kg' is not null then
    raise exception 'blank weight was not cleared %', saved;
  end if;

  select updated_at into before_at from public.client_info where user_id = '${E}';
  begin
    perform public.trainer_save_client_info('${E}', '{"birthday":"1990-01-01","sex":"male"}'::jsonb);
    raise exception 'disallowed-only payload was accepted';
  exception when others then
    if SQLERRM like '%disallowed-only payload was accepted%' then raise; end if;
    if SQLERRM not like '%Could not save client info.%' then raise; end if;
  end;
  begin
    perform public.trainer_save_client_info('${E}', '{}'::jsonb);
    raise exception 'empty payload was accepted';
  exception when others then
    if SQLERRM like '%empty payload was accepted%' then raise; end if;
    if SQLERRM not like '%Could not save client info.%' then raise; end if;
  end;
  select updated_at into after_at from public.client_info where user_id = '${E}';
  if after_at is distinct from before_at then
    raise exception 'rejected payload bumped updated_at';
  end if;
  if (select birthday from public.client_info where user_id = '${E}') is distinct from '1991-03-14' then
    raise exception 'rejected payload changed birthday';
  end if;
  if (select sex from public.client_info where user_id = '${E}') is distinct from 'female' then
    raise exception 'rejected payload changed sex';
  end if;
end $$;
`);

asUser(E, `
do $$
begin
  update public.client_info set birthday = '1991-03-15', sex = 'female' where user_id = '${E}';
  if (select birthday from public.client_info where user_id = '${E}') is distinct from '1991-03-15' then
    raise exception 'client could not change own birthday';
  end if;
end $$;
`);

psql('wb_client_view_test', `
do $$
begin
  if (select prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'trainer_save_client_info') is not true then
    raise exception 'trainer_save_client_info is not security definer';
  end if;
  if (select proconfig::text from pg_proc where proname = 'client_info_guard') like '%pg_temp%' then
    raise exception 'client info guard searches pg_temp';
  end if;
  if has_function_privilege('anon', 'public.trainer_save_client_info(uuid,jsonb)', 'execute') then
    raise exception 'anon can execute trainer_save_client_info';
  end if;
  if not has_function_privilege('authenticated', 'public.trainer_save_client_info(uuid,jsonb)', 'execute') then
    raise exception 'authenticated cannot execute trainer_save_client_info';
  end if;
end $$;
`);

console.log('CLIENT VIEW SQL OK');

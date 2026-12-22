// Biometrics history table, v4 decimal goals, and the extra invite_mine fields.
// Text checks always run. Live decimal persistence uses local Postgres only.
// Does not apply anything to the live project.
const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const name = '20261129220000_biometrics_entries.sql';
const v4Name = '20261222160000_biometrics_v4_goals_decimals.sql';
const sql = fs.readFileSync(path.join(root, 'supabase', 'migrations', name), 'utf8');
const v4 = fs.readFileSync(path.join(root, 'supabase', 'migrations', v4Name), 'utf8');

[
  'create table if not exists public.biometrics_entries',
  'user_id uuid not null references public.profiles (id) on delete cascade',
  'saved_at timestamptz not null default now()',
  'saved_by uuid',
  'resting_hr integer',
  'resting_position text',
  'recovery_hr integer',
  'recovery_method text',
  'recovery_other text',
  'hrv integer',
  'hrv_unit text',
  'hrv_lfhf numeric',
  'vo2 integer',
  'vo2_unit text',
  'vo2_note text',
  'body_fat integer',
  'body_fat_method text',
  'lean_mass integer',
  'lean_unit text',
  'goal_mass integer',
  'goal_unit text',
  'goal_direction text',
  'goal_kind text',
  'waist numeric',
  'hip numeric',
  'girth_unit text',
  'systolic integer',
  'diastolic integer',
  'snapshot_weight numeric',
  'snapshot_weight_unit text',
  "resting_position in ('standing', 'seated', 'laying')",
  "recovery_method in ('ymca', 'other')",
  "hrv_unit in ('ms', 'pct')",
  "vo2_unit in ('ml', 'l')",
  "body_fat_method in ('skinfold', 'bia', 'hydrostatic')",
  "goal_direction in ('reduction', 'increase')",
  "goal_kind in ('fat', 'lean')",
  "girth_unit in ('in', 'cm')",
  "snapshot_weight_unit in ('lb', 'kg')",
  'enable row level security',
  'revoke all on public.biometrics_entries from public, anon, authenticated',
  'grant select, insert on public.biometrics_entries to authenticated',
  'create or replace function public.biometrics_can_write(p_client uuid)',
  'security definer',
  "set search_path = ''",
  'private.is_admin()',
  "p.membership in ('enthusiast', 'trainer', 'master_trainer')",
  'link.ended_at is null',
  'revoke all on function public.biometrics_can_write(uuid) from public, anon',
  'grant execute on function public.biometrics_can_write(uuid) to authenticated',
  'create policy biometrics_select',
  'for select',
  'user_id = (select auth.uid())',
  'public.client_info_trainer_can_read(user_id)',
  'create policy biometrics_insert',
  'for insert',
  'with check',
  'saved_by = (select auth.uid())',
  'public.biometrics_can_write(user_id)',
  'create or replace function public.invite_mine()',
  "'trainerId', link.trainer_id",
  "'trainerName', private.shown_name(trainer.display_name, 'Trainer')",
  "'avatarPath', trainer.avatar_path",
  "'verified'",
  "'membership', trainer.membership",
  "'service_type', trainer.service_type"
].forEach(function (bit) {
  assert.ok(sql.indexOf(bit) !== -1, bit);
});

assert.strictEqual(sql.indexOf('for update'), -1);
assert.strictEqual(sql.indexOf('for delete'), -1);
assert.strictEqual(sql.indexOf('grant update'), -1);
assert.strictEqual(sql.indexOf('grant delete'), -1);
assert.strictEqual(sql.indexOf('to anon'), -1);
assert.strictEqual(sql.indexOf('hub'), -1);

[
  "column_name = 'body_fat'",
  "column_name = 'lean_mass'",
  "data_type = 'integer'",
  'alter column body_fat type numeric using body_fat::numeric',
  'alter column lean_mass type numeric using lean_mass::numeric',
  'add column if not exists goal_body_fat numeric',
  'add column if not exists goal_lean_mass numeric'
].forEach(function (bit) {
  assert.ok(v4.indexOf(bit) !== -1, bit);
});
assert.strictEqual(v4.indexOf('drop column'), -1);
assert.strictEqual(v4.indexOf('drop policy'), -1);
assert.ok(v4.indexOf('goal_mass, goal_unit, goal_direction, and goal_kind stay') !== -1);
assert.ok(v4.indexOf('biometrics_can_write are left unchanged') !== -1);
assert.ok(!/\bbegin\s*;/i.test(v4));
assert.ok(!/\bcommit\s*;/i.test(v4));

function canPsql() {
  const probe = spawnSync('sudo', ['-u', 'postgres', 'psql', '-d', 'postgres', '-c', 'select 1'], { encoding: 'utf8' });
  return probe.status === 0;
}

if (!canPsql()) {
  console.log('biometrics sql text ok');
  process.exit(0);
}

function psql(db, sqlText, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-d', db, '-t', '-A'];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else {
    args.push('-f', '-');
    opts.input = sqlText;
  }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }
  return (res.stdout || '').trim();
}

const C = '22222222-2222-4222-8222-222222222222';
psql('postgres', 'drop database if exists wb_biometrics_test;\ncreate database wb_biometrics_test;\n');
psql('wb_biometrics_test', `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
`);
[
  'supabase/migrations/20261106150000_profiles.sql',
  'supabase/migrations/20261107160000_invites.sql',
  'supabase/migrations/20261115002700_profile_details.sql',
  'supabase/migrations/20261115140000_master_trainer_verification.sql',
  'supabase/migrations/20261125030000_client_info.sql',
  'supabase/migrations/20261129220000_biometrics_entries.sql'
].forEach(function (rel) { psql('wb_biometrics_test', null, path.join(root, rel)); });

psql('wb_biometrics_test', `
insert into auth.users (id, email) values ('${C}', 'ada@example.com');
update public.profiles set membership = 'enthusiast' where id = '${C}';
insert into public.biometrics_entries (user_id, saved_by, body_fat, lean_mass, goal_mass, goal_unit, goal_direction, goal_kind)
values ('${C}', '${C}', 18, 140, 8, 'lb', 'reduction', 'fat');
`);

psql('wb_biometrics_test', null, path.join(root, 'supabase/migrations', v4Name));
psql('wb_biometrics_test', null, path.join(root, 'supabase/migrations', v4Name));

const types = psql('wb_biometrics_test', `
select column_name || ':' || data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'biometrics_entries'
  and column_name in ('body_fat', 'lean_mass', 'goal_body_fat', 'goal_lean_mass', 'goal_mass', 'goal_unit', 'goal_direction', 'goal_kind')
order by column_name;
`);
assert.ok(types.indexOf('body_fat:numeric') !== -1, types);
assert.ok(types.indexOf('lean_mass:numeric') !== -1, types);
assert.ok(types.indexOf('goal_body_fat:numeric') !== -1, types);
assert.ok(types.indexOf('goal_lean_mass:numeric') !== -1, types);
assert.ok(types.indexOf('goal_mass:integer') !== -1, types);
assert.ok(types.indexOf('goal_unit:text') !== -1, types);
assert.ok(types.indexOf('goal_direction:text') !== -1, types);
assert.ok(types.indexOf('goal_kind:text') !== -1, types);

const legacy = psql('wb_biometrics_test', `
select body_fat || ',' || lean_mass || ',' || goal_mass || ',' || goal_kind
from public.biometrics_entries
where user_id = '${C}'
order by saved_at
limit 1;
`);
assert.strictEqual(legacy, '18,140,8,fat');

psql('wb_biometrics_test', `
insert into public.biometrics_entries (
  user_id, saved_by, body_fat, lean_mass, lean_unit, goal_body_fat, goal_lean_mass, snapshot_weight, snapshot_weight_unit
) values (
  '${C}', '${C}', 15.5, 153.0, 'lb', 10.0, 160.0, 180, 'lb'
);
`);

const saved = psql('wb_biometrics_test', `
select body_fat || ',' || lean_mass || ',' || goal_body_fat || ',' || goal_lean_mass
from public.biometrics_entries
where user_id = '${C}' and body_fat = 15.5;
`);
assert.strictEqual(saved, '15.5,153.0,10.0,160.0');

const policies = psql('wb_biometrics_test', `
select polname from pg_policy
where polrelid = 'public.biometrics_entries'::regclass
order by polname;
`);
assert.ok(policies.indexOf('biometrics_select') !== -1, policies);
assert.ok(policies.indexOf('biometrics_insert') !== -1, policies);

const canWrite = psql('wb_biometrics_test', `
select proname from pg_proc where proname = 'biometrics_can_write';
`);
assert.strictEqual(canWrite, 'biometrics_can_write');

console.log('biometrics sql text ok');

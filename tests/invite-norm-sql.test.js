// invite_norm drops spaces and hyphens (not the letter "s") and upper-cases. Local Postgres only.
// node tests/invite-norm-sql.test.js
const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const fixName = '20261213120000_fix_invite_norm_whitespace.sql';
const dropName = '20261208230321_drop_admin_email_views.sql';
const fix = fs.readFileSync(path.join(root, 'supabase/migrations', fixName), 'utf8');
assert.ok(fix.indexOf("'[\\s-]'") !== -1, 'pattern is whitespace and hyphen');
assert.ok(fix.indexOf("'[s-]', ''") === -1, 'old pattern is gone');
assert.ok(fix.indexOf('create or replace function public.invite_norm(raw text)') !== -1);
assert.ok(fix.indexOf("set search_path = ''") !== -1);
assert.ok(fix.indexOf('immutable') !== -1);
assert.ok(fix.indexOf('security definer') === -1);
assert.ok(!/^\s*(drop|grant|revoke|alter)\b/m.test(fix), 'no drops, grants or alters');

const drop = fs.readFileSync(path.join(root, 'supabase/migrations', dropName), 'utf8');
assert.ok(drop.indexOf('drop view if exists public.verification_queue;') !== -1);
assert.ok(drop.indexOf('drop view if exists public.access_accounts;') !== -1);
assert.ok(drop.indexOf('revoke select on public.verification_queue from anon, authenticated;') !== -1);
assert.ok(drop.indexOf('revoke select on public.access_accounts from anon, authenticated;') !== -1);
assert.ok(dropName < fixName, 'views are dropped before the invite fix');

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db];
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
assert.ok(files.indexOf(fixName) === files.length - 1, 'invite fix is the newest migration');

const db = 'wb_invite_norm_test';
psql('postgres', 'drop database if exists ' + db + ';\ncreate database ' + db + ';\n');
psql(db, `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon, service_role;
grant execute on function auth.uid() to authenticated, anon, service_role;
`);

function norm(value) {
  const lit = value === null ? 'null' : "'" + value.replace(/'/g, "''") + "'";
  return psql(db, 'select public.invite_norm(' + lit + ');').trim();
}

// Everything before the fix.
files.filter(function (name) { return name < fixName; }).forEach(function (name) {
  psql(db, null, path.join(root, 'supabase/migrations', name));
});
// The live database drifted from the repo: its copy uses '[s-]'. Recreate that copy here.
psql(db, [
  'create or replace function public.invite_norm(raw text)',
  'returns text',
  'language sql',
  'immutable',
  "set search_path = ''",
  'as $$',
  "  select upper(regexp_replace(coalesce(raw, ''), '[s-]', '', 'g'));",
  '$$;'
].join('\n'));
assert.strictEqual(norm('abs c-d'), 'AB CD', 'live behaviour before the fix: drops the s, keeps the space');

const before = psql(db, "select pg_get_function_identity_arguments(oid), prorettype::regtype, (select lanname from pg_language l where l.oid = prolang), provolatile, prosecdef, proconfig::text, proacl is null from pg_proc where oid = 'public.invite_norm(text)'::regprocedure;").trim();

psql(db, null, path.join(root, 'supabase/migrations', fixName));
// Running it twice is fine.
psql(db, null, path.join(root, 'supabase/migrations', fixName));
psql(db, null, path.join(root, 'supabase/migrations', dropName));

const after = psql(db, "select pg_get_function_identity_arguments(oid), prorettype::regtype, (select lanname from pg_language l where l.oid = prolang), provolatile, prosecdef, proconfig::text, proacl is null from pg_proc where oid = 'public.invite_norm(text)'::regprocedure;").trim();
assert.strictEqual(after, before, 'only the pattern changed: signature, language, volatility, security, search_path, grants');
assert.strictEqual(psql(db, "select proconfig = array['search_path=\"\"'] from pg_proc where oid = 'public.invite_norm(text)'::regprocedure;").trim(), 't', 'search_path stays empty');

assert.strictEqual(norm('ab c-d'), 'ABCD');
assert.strictEqual(norm('abs c-d'), 'ABSCD', 'letter s is kept');
assert.strictEqual(norm('SSSS-ssss'), 'SSSSSSSS');
assert.strictEqual(norm('  k7m2 q9xz  '), 'K7M2Q9XZ');
assert.strictEqual(norm('ABCD-EFGH'), 'ABCDEFGH');
assert.strictEqual(norm('abcd\tefgh\n'), 'ABCDEFGH', 'tabs and newlines count as whitespace');
assert.strictEqual(norm('abcdefgh'), 'ABCDEFGH');
assert.strictEqual(norm(''), '');
assert.strictEqual(psql(db, "select public.invite_norm(null) = '';").trim(), 't', 'null becomes empty text');

// A typed code with spaces now matches a stored code that contains the letter S.
const out = psql(db, `
select public.invite_norm('xs3 4-56 78') = 'XS345678' and 'XS345678' ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$';
select count(*) from pg_class where relname in ('verification_queue', 'access_accounts') and relnamespace = 'public'::regnamespace;
`).trim().split('\n');
assert.strictEqual(out[0], 't');
assert.strictEqual(out[1], '0', 'both email views are gone');

psql('postgres', 'drop database if exists ' + db + ';');
console.log('invite norm ok');

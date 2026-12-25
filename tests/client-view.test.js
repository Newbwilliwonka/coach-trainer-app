// Client view location, bio, and locked Birthday/Sex formatting. No network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const S = require('../sharing.js');

const root = path.join(__dirname, '..');
const sqlText = fs.readFileSync(path.join(root, 'supabase/migrations/20261225200000_client_view_trainer_edit.sql'), 'utf8');
const authSrc = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

assert.ok(sqlText.indexOf("set search_path to ''") !== -1);
assert.ok(sqlText.indexOf('public.client_info_trainer_can_write') !== -1);
assert.ok(sqlText.indexOf('public.trainer_save_client_info') !== -1);
assert.ok(sqlText.indexOf('from public.trainer_temp_links') === -1);
assert.ok(sqlText.indexOf('join public.trainer_temp_links') === -1);
assert.ok(sqlText.indexOf('loc.latitude') === -1);
assert.ok(sqlText.indexOf('loc.longitude') === -1);
assert.ok(sqlText.indexOf('client.email') === -1);
assert.ok(sqlText.indexOf("p_fields ? 'height_cm'") !== -1);
assert.ok(sqlText.indexOf("p_fields ? 'goals'") !== -1);
assert.ok(sqlText.indexOf('notify pgrst, \'reload schema\'') !== -1);
assert.ok(authSrc.indexOf('trainerSaveClientInfo') !== -1);
assert.ok(authSrc.indexOf("c.rpc('trainer_save_client_info'") !== -1);
assert.ok(authSrc.indexOf('isUuid(clientId)') !== -1);
assert.ok(appSrc.indexOf('trainerMetricsFormHtml') !== -1);
assert.ok(appSrc.indexOf('client-ro-sex') !== -1);

assert.strictEqual(S.clientPlaceText({ city: 'Austin', state: 'Texas' }), 'Austin, TX');
assert.strictEqual(S.clientPlaceText({ city: 'Austin', state: 'TX' }), 'Austin, TX');
assert.strictEqual(S.clientPlaceText({ onlineOnly: true, city: 'Austin', state: 'TX' }), 'Online only');
assert.strictEqual(S.clientPlaceText({}), '');
assert.strictEqual(S.clientPlaceText({ city: '  ', state: '' }), '');
assert.ok(S.clientPlaceText({ onlineOnly: true }).indexOf('Online only') !== -1);
assert.notStrictEqual(S.clientPlaceText({ onlineOnly: true }), 'Online');

assert.strictEqual(S.clientBioText({ bio: '  Hello  ' }), 'Hello');
assert.strictEqual(S.clientBioText({ bio: '   ' }), '');
assert.strictEqual(S.clientBioText({}), '');

const placed = S.clientPlaceHtml({
  city: 'Austin',
  state: 'TX',
  bio: 'Training for my first half marathon.'
});
assert.ok(placed.indexOf('Austin, TX') !== -1);
assert.ok(placed.indexOf('client-account-place') !== -1);
assert.ok(placed.indexOf('client-pin') !== -1);
assert.ok(placed.indexOf('Training for my first half marathon.') !== -1);
assert.ok(placed.indexOf('Online') === -1);

const online = S.clientPlaceHtml({
  onlineOnly: true,
  city: 'Austin',
  state: 'TX',
  bio: 'New to strength training.'
});
assert.ok(online.indexOf('Online only') !== -1);
assert.ok(online.indexOf('Austin') === -1);
assert.ok(online.indexOf('>Online<') === -1);

const bare = S.clientPlaceHtml({ bio: '', city: '', state: '' });
assert.strictEqual(bare, '');

const bioOnly = S.clientPlaceHtml({ bio: 'Just a bio.' });
assert.ok(bioOnly.indexOf('client-account-place') === -1);
assert.ok(bioOnly.indexOf('Just a bio.') !== -1);

assert.strictEqual(S.birthdayDisplay('1991-03-14'), '03/14/1991');
assert.strictEqual(S.birthdayDisplay(''), '');
assert.strictEqual(S.birthdayDisplay(null), '');
assert.strictEqual(S.sexDisplay('female'), 'Female');
assert.strictEqual(S.sexDisplay('male'), 'Male');
assert.strictEqual(S.sexDisplay(''), '');
assert.strictEqual(S.sexDisplay(null), '');

const parsed = S.parseStatus({
  shared: false,
  enthusiast: true,
  linked: true,
  name: 'Ada Rivera',
  plan: 'Enthusiast',
  bio: '  Half marathon  ',
  city: 'Austin',
  state: 'Texas',
  onlineOnly: false
});
assert.strictEqual(parsed.ok, true);
assert.strictEqual(parsed.bio, 'Half marathon');
assert.strictEqual(parsed.city, 'Austin');
assert.strictEqual(parsed.state, 'Texas');
assert.strictEqual(parsed.onlineOnly, false);
assert.strictEqual(S.clientPlaceText(parsed), 'Austin, TX');

const parsedOnline = S.parseStatus({
  shared: false,
  enthusiast: false,
  linked: true,
  onlineOnly: true,
  city: 'Austin',
  state: 'TX'
});
assert.strictEqual(parsedOnline.onlineOnly, true);
assert.strictEqual(S.clientPlaceText(parsedOnline), 'Online only');

console.log('CLIENT VIEW OK');

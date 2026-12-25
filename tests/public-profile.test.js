// Public profile card markup, omission cases, and Conversation bundle.
const assert = require('assert');
global.WBProfile = require('../profile.js');
global.WBPublicProfile = require('../public-profile.js');
const P = global.WBPublicProfile;
const H = require('../hub.js');
const fs = require('fs');
const path = require('path');

const verified = P.cardHtml({
  name: 'Marco Reyes',
  role: 'Master Trainer',
  verified: true,
  city: 'Austin',
  state: 'Texas',
  bio: 'Strength and conditioning coach with 12 years of experience.',
  avatarPath: ''
});
assert.ok(verified.indexOf('Marco Reyes') !== -1);
assert.ok(verified.indexOf('MASTER TRAINER') !== -1);
assert.ok(verified.indexOf('Austin, TX') !== -1);
assert.ok(verified.indexOf('pp-bio') !== -1);
assert.ok(verified.indexOf('class="seal"') !== -1);
assert.ok(verified.indexOf('Close') !== -1);
assert.ok(verified.indexOf('Request to message') === -1);
assert.ok(verified.indexOf('photo') === -1);
assert.ok(verified.indexOf('Online only') === -1);

const online = P.cardHtml({
  name: 'Sam Patel',
  role: 'Free Client',
  verified: false,
  onlineOnly: true,
  city: 'Austin',
  state: 'TX',
  bio: 'New to strength training and working toward my first 10K.'
});
assert.ok(online.indexOf('FREE CLIENT') !== -1);
assert.ok(online.indexOf('Online only') !== -1);
assert.ok(online.indexOf('Austin') === -1);
assert.ok(online.indexOf('class="seal"') === -1);
assert.ok(online.indexOf('>Online<') === -1);

const bare = P.cardHtml({
  name: 'Jo Park',
  role: 'Enthusiast',
  verified: false,
  bio: '',
  city: '',
  state: ''
});
assert.ok(bare.indexOf('pp-place') === -1);
assert.ok(bare.indexOf('pp-bio') === -1);
assert.ok(bare.indexOf('pp-head') !== -1);
assert.ok(bare.indexOf('Close') !== -1);

const missing = P.cardHtml(null);
assert.ok(missing.indexOf('This profile isn\'t available.') !== -1);
assert.ok(missing.indexOf('Close') !== -1);

assert.strictEqual(P.placeText({ onlineOnly: true, city: 'Austin', state: 'TX' }), 'Online only');
assert.strictEqual(P.placeText({ city: 'Austin', state: 'Texas' }), 'Austin, TX');
assert.strictEqual(P.placeText({}), '');

const bundle = P.bundleHtml({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Kim Alvarez',
  plan: 'Trainer',
  verified: false
});
assert.ok(bundle.indexOf('pp-bundle') !== -1);
assert.ok(bundle.indexOf('Kim Alvarez') !== -1);
assert.ok(bundle.indexOf('TRAINER') !== -1);
assert.ok(bundle.indexOf('LINKED') === -1);
assert.ok(bundle.indexOf('View Kim Alvarez') !== -1);
assert.ok(bundle.indexOf('profile') !== -1);

const linked = P.bundleHtml({
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Ada Lee',
  plan: 'Enthusiast',
  temporary: false
});
assert.ok(linked.indexOf('ENTHUSIAST') !== -1);
assert.ok(linked.indexOf('LINKED') !== -1);

assert.strictEqual(P.bundleHtml({ system: true, name: 'Coach Trainer App' }), '');

const masterBundle = P.bundleHtml({
  id: '66666666-6666-4666-8666-666666666666',
  name: 'Marco Reyes',
  plan: 'Master Trainer',
  temporary: false
});
assert.ok(masterBundle.indexOf('MASTER TRAINER') !== -1);
assert.ok(masterBundle.indexOf('LINKED') === -1);

const hit = P.hitHtml('33333333-3333-4333-8333-333333333333', 'Sam Patel', '<span class="av">SP</span>');
assert.ok(hit.indexOf('role="button"') !== -1);
assert.ok(hit.indexOf('tabindex="0"') !== -1);
assert.ok(hit.indexOf('View Sam Patel') !== -1);

const list = H.listHtml([{
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  title: 'Hello',
  body: 'Body',
  createdAt: '2026-12-25T12:00:00.000Z',
  activityAt: '2026-12-25T12:00:00.000Z',
  replyCount: 0,
  author: { id: '44444444-4444-4444-8444-444444444444', name: 'Marco Reyes', role: 'Master Trainer', verified: true }
}]);
assert.ok(list.indexOf('data-public-profile="44444444-4444-4444-8444-444444444444"') !== -1);
assert.ok(list.indexOf('View Marco Reyes') !== -1);

const request = H.requestFormHtml({
  id: 't4',
  name: 'Bea',
  role: 'Trainer',
  serviceType: 'online'
});
assert.ok(request.indexOf('Online only') !== -1);
assert.ok(request.indexOf('>Online<') === -1);

const inbox = H.requestCardsHtml([{
  id: 'r1',
  clientId: '55555555-5555-4555-8555-555555555555',
  name: 'Jordan Hale',
  role: 'Free Client',
  note: 'Hi'
}]);
assert.ok(inbox.indexOf('data-public-profile="55555555-5555-4555-8555-555555555555"') !== -1);
assert.ok(inbox.indexOf('data-request-approve="r1"') !== -1);

const inboxMissingClient = H.requestCardsHtml([{
  id: '99999999-9999-4999-8999-999999999999',
  name: 'Jordan Hale',
  role: 'Free Client',
  note: 'Hi'
}]);
assert.ok(inboxMissingClient.indexOf('data-public-profile="99999999-9999-4999-8999-999999999999"') === -1);
assert.ok(inboxMissingClient.indexOf('data-public-profile=') === -1);
assert.ok(inboxMissingClient.indexOf('data-request-approve="99999999-9999-4999-8999-999999999999"') !== -1);

const mig = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261225180000_public_profile.sql'), 'utf8');
[
  'public.public_profile',
  'security definer',
  'private.is_approved',
  'isLinkedClient',
  'onlineOnly',
  'p.author_id',
  'r.author_id',
  "'clientId', r.client_id",
  'grant execute on function public.public_profile(uuid) to authenticated',
  'private.trainer_locations',
  'private.client_locations'
].forEach(function (bit) {
  assert.ok(mig.indexOf(bit) !== -1, bit);
});
assert.ok(mig.indexOf('if city_val is null and state_val is null then') !== -1);
assert.ok(mig.indexOf('if city_val is null then') === -1);
assert.ok(mig.indexOf('if state_val is null then') === -1);
assert.ok(mig.indexOf('latitude') === -1);
assert.ok(mig.indexOf('longitude') === -1);
assert.ok(!/email|phone|birthday/i.test(mig.split('jsonb_build_object')[1] || ''));

const auth = fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8');
assert.ok(auth.indexOf('publicProfile: function') !== -1);
assert.ok(auth.indexOf("rpc('public_profile'") !== -1);
assert.ok(auth.indexOf('author_id') !== -1);
const hubPostFn = auth.slice(auth.indexOf('hubPost: function'), auth.indexOf('hubSavePost: function'));
assert.ok(hubPostFn.indexOf('(postRes && postRes.error) || (replyRes && replyRes.error)') !== -1);
assert.ok(hubPostFn.indexOf('if (postRes && postRes.error && /welcome_pinned_at') === -1);

console.log('PUBLIC PROFILE UNIT OK');

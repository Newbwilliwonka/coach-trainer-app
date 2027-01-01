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
assert.ok(hubPostFn.indexOf("welcome_pinned_at,author_id") !== -1);
assert.ok(hubPostFn.indexOf('if (postRes.error) throw hubError(postRes.error)') !== -1);
assert.ok(hubPostFn.indexOf('if (replyRes.error) throw hubError(replyRes.error)') !== -1);
assert.strictEqual((hubPostFn.match(/c\.from\('hub_feed'\)\.select/g) || []).length, 1);
assert.strictEqual((hubPostFn.match(/c\.from\('hub_reply_feed'\)\.select/g) || []).length, 1);
assert.ok(hubPostFn.indexOf('(postRes && postRes.error) || (replyRes && replyRes.error)') === -1);
assert.ok(hubPostFn.indexOf('missingHubCol') === -1);
assert.ok(hubPostFn.indexOf('if (postRes && postRes.error && /welcome_pinned_at') === -1);

// Leaving the page (hashchange) closes the card, cancels a still-loading
// lookup, and never focuses a trigger that navigation already removed.
const vm = require('vm');

function makeProfileEnv(publicProfile) {
  const winListeners = {};
  const body = {
    children: [],
    appendChild: function (child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
  };
  function makeEl() {
    return {
      id: '',
      className: '',
      hidden: false,
      innerHTML: '',
      parentNode: null,
      onclick: null,
      addEventListener: function () {},
      focus: function () {}
    };
  }
  const closeBtn = { focus: function () {} };
  const document = {
    body: body,
    activeElement: null,
    createElement: function () { return makeEl(); },
    getElementById: function (id) {
      const scrim = body.children.filter(function (c) { return c.id === 'pp-scrim'; })[0];
      if (!scrim) return null;
      if (id === 'pp-scrim') return scrim;
      if (id === 'pp-close' && String(scrim.innerHTML).indexOf('id="pp-close"') !== -1) return closeBtn;
      return null;
    },
    addEventListener: function () {}
  };
  const win = {
    document: document,
    location: { hash: '#/messages' },
    WBProfile: global.WBProfile,
    WBAuth: { publicProfile: publicProfile },
    addEventListener: function (type, fn) {
      (winListeners[type] = winListeners[type] || []).push(fn);
    }
  };
  win.window = win;
  const moduleObj = { exports: {} };
  const context = {
    window: win,
    document: document,
    module: moduleObj,
    exports: moduleObj.exports,
    Promise: Promise,
    console: console
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public-profile.js'), 'utf8'), context);
  return {
    api: moduleObj.exports,
    win: win,
    scrim: function () {
      return body.children.filter(function (c) { return c.id === 'pp-scrim'; })[0] || null;
    },
    fireHash: function () {
      (winListeners.hashchange || []).forEach(function (fn) { fn({ type: 'hashchange' }); });
    },
    hashListeners: function () { return (winListeners.hashchange || []).length; }
  };
}

function tick() {
  return new Promise(function (resolve) { setImmediate(resolve); });
}

(async function () {
  const ID = '11111111-1111-4111-8111-111111111111';
  const POST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  // hubPost reads the current columns once. A real failure is not retried
  // with a shorter list, and hubError still turns it into the Hub sentence.
  global.WBMembership = require('../membership.js');
  require('../auth.js');
  const hubCalls = [];
  let hubMode = 'missing-table';
  function hubResult(table) {
    if (hubMode === 'missing-table') {
      return {
        data: null,
        error: { code: 'PGRST205', message: "Could not find the table 'public." + table + "' in the schema cache" }
      };
    }
    if (hubMode === 'missing-column' && table === 'hub_feed') {
      return {
        data: null,
        error: { code: 'PGRST204', message: "Could not find the 'welcome_pinned_at' column of 'hub_feed' in the schema cache" }
      };
    }
    if (table === 'hub_feed') {
      return {
        data: {
          id: POST,
          title: 'Welcome',
          body: 'Hello',
          created_at: '2026-12-22T12:00:00.000Z',
          updated_at: '2026-12-22T12:00:00.000Z',
          activity_at: '2026-12-22T12:00:00.000Z',
          author_name: 'Coach Kim',
          author_role: 'Trainer',
          author_verified: true,
          author_avatar_path: null,
          reply_count: 0,
          reported: false,
          mine: false,
          welcome_pinned_at: '2026-12-22T12:00:00.000Z',
          author_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
        },
        error: null
      };
    }
    return { data: [], error: null };
  }
  global.__wbTestDb = {
    from: function (table) {
      const q = { table: table, select: '' };
      const chain = {
        select: function (cols) {
          q.select = cols;
          hubCalls.push({ table: table, select: cols });
          return chain;
        },
        eq: function () { return chain; },
        order: function () { return chain; },
        maybeSingle: function () { return Promise.resolve(hubResult(table)); },
        then: function (ok, bad) { return Promise.resolve(hubResult(table)).then(ok, bad); }
      };
      return chain;
    }
  };
  hubMode = 'ok';
  hubCalls.length = 0;
  const loaded = await global.WBAuth.hubPost(POST);
  assert.strictEqual(loaded.post.id, POST);
  assert.strictEqual(loaded.post.title, 'Welcome');
  assert.strictEqual(hubCalls.length, 2);
  assert.ok(hubCalls.every(function (call) { return call.select.indexOf('author_id') !== -1; }));
  assert.ok(hubCalls.some(function (call) {
    return call.table === 'hub_feed' && call.select.indexOf('welcome_pinned_at') !== -1;
  }));

  hubMode = 'missing-table';
  hubCalls.length = 0;
  await assert.rejects(global.WBAuth.hubPost(POST), function (err) {
    assert.strictEqual(err.message, 'Trainer Hub is not available yet. Apply the hub SQL in the Supabase SQL editor.');
    assert.ok(err.hub);
    return true;
  });
  assert.strictEqual(hubCalls.length, 2, 'a failed hubPost read is not retried');
  assert.ok(hubCalls.every(function (call) { return call.select.indexOf('author_id') !== -1; }));

  hubMode = 'missing-column';
  hubCalls.length = 0;
  await assert.rejects(global.WBAuth.hubPost(POST), function (err) {
    assert.strictEqual(err.message, 'Trainer Hub is not available yet. Apply the hub SQL in the Supabase SQL editor.');
    assert.ok(err.hub);
    return true;
  });
  assert.strictEqual(hubCalls.filter(function (call) { return call.table === 'hub_feed'; }).length, 1);
  assert.ok(hubCalls.every(function (call) {
    return call.table !== 'hub_feed' || call.select.indexOf('welcome_pinned_at') !== -1;
  }));
  delete global.__wbTestDb;

  // hashchange while the card is open closes #pp-scrim.
  const openEnv = makeProfileEnv(function () {
    return Promise.resolve({
      id: ID, name: 'Kim Alvarez', role: 'Trainer', isLinkedClient: false
    });
  });
  assert.strictEqual(openEnv.hashListeners(), 1);
  await openEnv.api.open(ID, { isConnected: true, focus: function () {} });
  await tick();
  const openScrim = openEnv.scrim();
  assert.ok(openScrim);
  assert.strictEqual(openScrim.hidden, false);
  assert.ok(openScrim.innerHTML.indexOf('Kim Alvarez') !== -1);
  openEnv.fireHash();
  assert.strictEqual(openScrim.hidden, true);
  assert.strictEqual(openScrim.innerHTML, '');

  // hashchange while the lookup is still loading cancels the late response,
  // so it neither repaints the card nor opens the linked client view.
  let releaseLinked = null;
  const loadEnv = makeProfileEnv(function () {
    return new Promise(function (resolve) { releaseLinked = resolve; });
  });
  const pending = loadEnv.api.open(ID, { isConnected: true, focus: function () {} });
  await tick();
  const loadScrim = loadEnv.scrim();
  assert.ok(loadScrim);
  assert.strictEqual(loadScrim.hidden, false);
  assert.ok(loadScrim.innerHTML.indexOf('Loading') !== -1);
  loadEnv.fireHash();
  assert.strictEqual(loadScrim.hidden, true);
  assert.strictEqual(loadScrim.innerHTML, '');
  releaseLinked({ id: ID, name: 'Ada Lee', role: 'Enthusiast', isLinkedClient: true });
  await pending;
  await tick();
  assert.strictEqual(loadScrim.hidden, true);
  assert.strictEqual(loadScrim.innerHTML, '');
  assert.strictEqual(loadEnv.win.location.hash, '#/messages');

  let releasePlain = null;
  const plainEnv = makeProfileEnv(function () {
    return new Promise(function (resolve) { releasePlain = resolve; });
  });
  const plainPending = plainEnv.api.open(ID, { isConnected: true, focus: function () {} });
  await tick();
  plainEnv.fireHash();
  releasePlain({ id: ID, name: 'Kim Alvarez', role: 'Trainer', isLinkedClient: false });
  await plainPending;
  await tick();
  const plainScrim = plainEnv.scrim();
  assert.strictEqual(plainScrim.hidden, true);
  assert.strictEqual(plainScrim.innerHTML, '');

  // A detached trigger (isConnected === false) is not focused and does not throw.
  let focusCalls = 0;
  const detached = {
    isConnected: false,
    focus: function () { focusCalls += 1; }
  };
  const detachEnv = makeProfileEnv(function () {
    return Promise.resolve({
      id: ID, name: 'Kim Alvarez', role: 'Trainer', isLinkedClient: false
    });
  });
  await detachEnv.api.open(ID, detached);
  await tick();
  assert.strictEqual(detachEnv.scrim().hidden, false);
  detachEnv.api.close();
  assert.strictEqual(focusCalls, 0);
  assert.strictEqual(detachEnv.scrim().hidden, true);

  // A still-connected trigger keeps the existing focus restore.
  let keptFocus = 0;
  const attached = {
    isConnected: true,
    focus: function () { keptFocus += 1; }
  };
  const keepEnv = makeProfileEnv(function () {
    return Promise.resolve({
      id: ID, name: 'Kim Alvarez', role: 'Trainer', isLinkedClient: false
    });
  });
  await keepEnv.api.open(ID, attached);
  await tick();
  keepEnv.api.close();
  assert.strictEqual(keptFocus, 1);

  console.log('PUBLIC PROFILE UNIT OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});


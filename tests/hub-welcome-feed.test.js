// Hub feed keeps the pinned Welcome post even when it is older than the 200
// most recently active posts. Stubbed database client, no live database.
// node tests/hub-welcome-feed.test.js
const assert = require('assert');

global.WBMembership = require('../membership.js');
require('../auth.js');
global.WBProfile = require('../profile.js');
const H = require('../hub.js');

const WELCOME = '010266e3-597b-4eef-b476-d86c3e547e15';
const PIN_AT = '2026-12-22T12:34:38.926Z';

function post(id, activity, pinnedAt) {
  return {
    id: id,
    title: id === WELCOME ? 'Welcome' : 'Post ' + id,
    body: 'Body',
    created_at: activity,
    updated_at: activity,
    activity_at: activity,
    author_name: 'Coach Kim',
    author_role: 'Trainer',
    author_verified: true,
    author_avatar_path: null,
    reply_count: 0,
    reported: false,
    mine: false,
    welcome_pinned_at: pinnedAt || null
  };
}

// 200 newer posts, then the Welcome post as the 201st most recently active.
const recent = [];
for (let i = 0; i < 200; i++) {
  const stamp = new Date(Date.UTC(2026, 11, 23, 0, 0, 0) - i * 60000).toISOString();
  recent.push(post('p' + String(i).padStart(3, '0'), stamp));
}
const welcome = post(WELCOME, '2026-12-22T12:00:00.000Z', PIN_AT);

const calls = [];
let mode = 'outside';

function respond(q) {
  calls.push(q);
  if (mode === 'missing-column' && q.select.indexOf('welcome_pinned_at') !== -1) {
    return { data: null, error: { code: 'PGRST204', message: "Could not find the 'welcome_pinned_at' column of 'hub_feed' in the schema cache" } };
  }
  if (q.notPinned) {
    if (mode === 'pin-error') return { data: null, error: { message: 'boom' } };
    if (mode === 'pin-throw') return Promise.reject(new Error('network'));
    if (mode === 'no-pin') return { data: [], error: null };
    return { data: [welcome], error: null };
  }
  if (mode === 'inside') return { data: recent.slice(0, 199).concat([welcome]), error: null };
  if (mode === 'missing-column') return { data: recent.map(function (r) { const c = Object.assign({}, r); delete c.welcome_pinned_at; return c; }), error: null };
  return { data: recent.slice(), error: null };
}

global.__wbTestDb = {
  from: function (table) {
    assert.strictEqual(table, 'hub_feed');
    const q = { select: '', limit: null, notPinned: false };
    const chain = {
      select: function (cols) { q.select = cols; return chain; },
      order: function () { return chain; },
      limit: function (n) { q.limit = n; return chain; },
      not: function (col, op, val) {
        assert.strictEqual(col, 'welcome_pinned_at');
        assert.strictEqual(op, 'is');
        assert.strictEqual(val, null);
        q.notPinned = true;
        return chain;
      },
      then: function (ok, bad) { return Promise.resolve().then(function () { return respond(q); }).then(ok, bad); }
    };
    return chain;
  }
};

function ids(rows) { return rows.map(function (r) { return r.id; }); }

(async function () {
  // 1. Welcome post outside the 200 most recent is still returned, once.
  mode = 'outside';
  calls.length = 0;
  let rows = await global.WBAuth.hubPosts();
  assert.strictEqual(rows.length, 201);
  assert.strictEqual(ids(rows).filter(function (id) { return id === WELCOME; }).length, 1);
  const pinRow = rows.find(function (r) { return r.id === WELCOME; });
  assert.strictEqual(pinRow.welcomePinnedAt, PIN_AT);
  const pinCall = calls.find(function (q) { return q.notPinned; });
  const mainCall = calls.find(function (q) { return !q.notPinned; });
  assert.ok(pinCall && mainCall, 'both reads run');
  assert.strictEqual(pinCall.select, mainCall.select, 'same columns');
  assert.strictEqual(mainCall.limit, 200);

  // Unread: pinned at the top with its red unread badge.
  const unread = H.withUnread(rows, [{ postId: WELCOME, unread: 1 }], { unread: true, postId: WELCOME });
  let html = H.listHtml(unread);
  assert.ok(html.indexOf('data-post="' + WELCOME + '"') < html.indexOf('data-post="p000"'));
  assert.ok(html.indexOf('class="request-count"') !== -1);

  // Once read: no badge, back in date order (after the newer posts).
  const read = H.withUnread(rows, [], { unread: false, postId: '' });
  html = H.listHtml(read);
  assert.ok(html.indexOf('data-post="p000"') < html.indexOf('data-post="' + WELCOME + '"'));
  assert.ok(html.indexOf('data-post="p199"') < html.indexOf('data-post="' + WELCOME + '"'));
  assert.strictEqual(html.indexOf('request-count'), -1);

  // 2. Welcome post already inside the 200: not duplicated.
  mode = 'inside';
  rows = await global.WBAuth.hubPosts();
  assert.strictEqual(rows.length, 200);
  assert.strictEqual(ids(rows).filter(function (id) { return id === WELCOME; }).length, 1);

  // 3. Extra read fails (error result or rejection): main feed still loads.
  for (const m of ['pin-error', 'pin-throw', 'no-pin']) {
    mode = m;
    rows = await global.WBAuth.hubPosts();
    assert.strictEqual(rows.length, 200, m);
  }

  // 4. A missing welcome_pinned_at column is reported, not retried as a plain feed.
  mode = 'missing-column';
  calls.length = 0;
  await assert.rejects(global.WBAuth.hubPosts(), function (err) {
    assert.ok(String(err && err.message || err).length > 0);
    return true;
  });
  assert.ok(calls.length >= 1);
  assert.ok(calls.every(function (q) { return q.select.indexOf('welcome_pinned_at') !== -1; }));
  assert.ok(!calls.some(function (q) { return !q.notPinned && q.select.indexOf('welcome_pinned_at') === -1; }));

  console.log('HUB WELCOME FEED OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});

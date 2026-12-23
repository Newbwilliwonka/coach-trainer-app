// Welcome pin helpers, badge markup, and source wiring.
// No network and no database. node tests/hub-welcome.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.WBProfile = require('../profile.js');
const H = require('../hub.js');

const root = path.join(__dirname, '..');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261222140000_hub_welcome_pin.sql'), 'utf8');
const auth = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
const hub = fs.readFileSync(path.join(root, 'hub.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

assert.ok(!/\bbegin\s*;/i.test(sql));
assert.ok(!/\bcommit\s*;/i.test(sql));
assert.ok(!/email/i.test(sql));
assert.ok(sql.includes('welcome_pinned_at timestamptz'));
assert.ok(sql.includes("id = '010266e3-597b-4eef-b476-d86c3e547e15'"));
assert.ok(sql.includes('welcome_pinned_at is null'));
assert.ok(sql.includes('public.hub_post_reads'));
assert.ok(sql.includes('user_id = (select auth.uid())'));
assert.ok(sql.includes('public.mark_hub_post_read(p_post_id uuid)'));
assert.ok(sql.includes('on conflict (post_id, user_id) do nothing'));
assert.ok(sql.includes('public.hub_welcome_unread()'));
assert.ok(sql.includes("membership not in ('free_client', 'enthusiast', 'trainer', 'master_trainer')"));
assert.ok(sql.includes('me.created_at >= p.welcome_pinned_at'));
assert.ok(sql.includes('p.author_id <> who'));
assert.ok(sql.includes('private.my_unread_moderation_notices_count'));
assert.ok(sql.includes("set search_path = ''"));

assert.ok(auth.includes('hub_welcome_unread'));
assert.ok(auth.includes('mark_hub_post_read'));
assert.ok(auth.includes('welcome_pinned_at'));
assert.ok(auth.includes('hubWelcomeUnread'));
assert.ok(auth.includes('hubMarkPostRead'));
assert.ok(hub.includes('welcomeUnread'));
assert.ok(hub.includes('hubMarkPostRead'));
assert.ok(hub.includes('hubWelcomeUnread'));
assert.ok(app.includes('hubWelcomeUnread'));
assert.ok(app.includes('welcomeKeepsHubDot'));
assert.ok(app.includes('onBadges'));

const WELCOME = '010266e3-597b-4eef-b476-d86c3e547e15';
const pinned = H.withUnread(
  [{ id: WELCOME, title: 'Welcome', welcomePinnedAt: '2026-12-22T12:34:38.926Z', activityAt: '2026-12-22T12:00:00.000Z' }],
  [{ postId: WELCOME, unread: 1 }],
  { unread: true, postId: WELCOME }
);
assert.strictEqual(pinned[0].unreadReplies, 1);
assert.strictEqual(pinned[0].welcomeUnread, true);

const existing = H.withUnread(
  [{ id: WELCOME, title: 'Welcome', welcomePinnedAt: '2026-12-22T12:34:38.926Z', activityAt: '2026-12-22T12:00:00.000Z' }],
  [],
  { unread: false, postId: '' }
);
assert.ok(!existing[0].welcomeUnread);
assert.ok(!existing[0].unreadReplies);

const repliesPlusWelcome = H.withUnread(
  [{ id: WELCOME, title: 'Welcome', welcomePinnedAt: '2026-12-22T12:34:38.926Z' }],
  [{ postId: WELCOME, unread: 3 }],
  { unread: true, postId: WELCOME }
);
assert.strictEqual(repliesPlusWelcome[0].unreadReplies, 3);

['Free Client', 'Enthusiast', 'Trainer', 'Master Trainer'].forEach(function (role) {
  const html = H.listHtml(H.withUnread(
    [
      { id: 'later', title: 'Later post', body: 'Hello', activityAt: '2026-12-22T18:00:00.000Z', author: { name: 'Jo Park', role: 'Enthusiast' } },
      { id: WELCOME, title: 'Welcome', body: 'Glad you are here.', activityAt: '2026-12-22T12:00:00.000Z', welcomePinnedAt: '2026-12-22T12:34:38.926Z', author: { name: 'Coach Kim', role: role } }
    ],
    [{ postId: WELCOME, unread: 1 }],
    { unread: true, postId: WELCOME }
  ));
  assert.ok(html.indexOf('data-post="' + WELCOME + '"') < html.indexOf('data-post="later"'), role);
  assert.ok(html.indexOf('class="request-count"') !== -1, role);
  assert.ok(html.indexOf('>1</span>') !== -1, role);
  assert.ok(html.indexOf('class="hub-pin"') !== -1, role);
  assert.ok(html.indexOf('Pinned') !== -1, role);
});

const afterRead = H.listHtml(H.withUnread(
  [
    { id: 'later', title: 'Later post', body: 'Hello', activityAt: '2026-12-22T18:00:00.000Z', author: { name: 'Jo Park', role: 'Enthusiast' } },
    { id: WELCOME, title: 'Welcome', body: 'Glad you are here.', activityAt: '2026-12-22T12:00:00.000Z', welcomePinnedAt: '2026-12-22T12:34:38.926Z', author: { name: 'Coach Kim', role: 'Trainer' } }
  ],
  [],
  { unread: false, postId: '' }
));
assert.ok(afterRead.indexOf('data-post="later"') < afterRead.indexOf('data-post="' + WELCOME + '"'));
assert.strictEqual(afterRead.indexOf('request-count'), -1);
assert.strictEqual(afterRead.indexOf('Pinned'), -1);

console.log('HUB WELCOME SOURCE OK');

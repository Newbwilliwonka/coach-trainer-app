// Live nav dots, red unread badges, and the empty starting title.
// No network and no live database. node tests/nav-live-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const USER = '11111111-1111-4111-8111-111111111111';
const POST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const CLIENT = '22222222-2222-4222-8222-222222222222';

function badge(page, id) {
  return page.evaluate(function (linkId) {
    var link = document.getElementById(linkId);
    var el = link ? link.querySelector('.request-count') : null;
    if (!el) return null;
    var style = getComputedStyle(el);
    return {
      text: el.textContent,
      label: el.getAttribute('aria-label'),
      background: style.backgroundColor,
      width: style.width,
      height: style.height
    };
  }, id);
}

(async () => {
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(function (userId, postId, clientId) {
    try {
      localStorage.setItem('wb.receivedSeen.' + userId, JSON.stringify({ 'old-copy': 1 }));
    } catch (e) {}
    var current;
    function patch(api) {
      if (!api || api.__navLive) return api;
      api.__navLive = true;
      window.__counts = { messages: 0, hub: 0, tracking: 0, workouts: 1 };
      window.__requests = 1;
      window.__unread = {};
      window.__unread[postId] = 2;
      window.__marks = [];
      window.__seenPosts = [];
      window.__signedIn = true;
      api.session = function () {
        if (!window.__signedIn) return Promise.resolve(null);
        return Promise.resolve({ user: { id: userId, email: 'coach@example.com' } });
      };
      api.freshSession = function () { return api.session(); };
      api.profile = function () {
        return Promise.resolve({
          id: userId,
          email: 'coach@example.com',
          membership: 'trainer',
          display_name: 'Coach Kim',
          access_approved: true
        });
      };
      api.roster = function () {
        return Promise.resolve({ role: 'trainer', cap: 15, clientCount: 0, canCreate: true, clients: [], invites: [] });
      };
      api.myConnection = function () { return Promise.resolve(null); };
      api.signOut = function () {
        window.__signedIn = false;
        return Promise.resolve();
      };
      api.navBadges = function () {
        return Promise.resolve({
          messages: window.__counts.messages,
          hub: window.__counts.hub,
          tracking: window.__counts.tracking,
          workouts: window.__counts.workouts
        });
      };
      api.navMarkSeen = function (section) {
        window.__marks.push(section);
        if (section !== 'tracking') window.__counts[section] = 0;
        return Promise.resolve('2026-12-02T17:00:00.000Z');
      };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.watchHub = function (handler) {
        window.__hubWatch = handler;
        return Promise.resolve(function () { if (window.__hubWatch === handler) window.__hubWatch = null; });
      };
      api.watchMessages = function () { return Promise.resolve(function () {}); };
      api.threads = function () {
        return Promise.resolve({
          role: 'trainer',
          threads: [{
            id: clientId,
            display_name: 'Ada Client',
            plan: 'Free Client',
            unread: 2,
            preview: 'See you Thursday',
            at: '2026-12-01T15:00:00.000Z'
          }],
          requests: []
        });
      };
      api.messages = function () { return Promise.resolve({ person: null, messages: [] }); };
      api.myHistory = function () { return Promise.resolve({ sets: [], sessions: [], exercises: [] }); };
      api.myShares = function () { return Promise.resolve({ shares: [] }); };
      api.trainerRequestCount = function () {
        var n = window.__requests;
        if (window.__slowRequest) {
          window.__slowRequest = false;
          return new Promise(function (resolve) {
            window.__releaseSlowRequest = function () { resolve(n); };
          });
        }
        return Promise.resolve(n);
      };
      api.hubPosts = function () {
        var posts = [{
          id: postId,
          title: 'Saturday block',
          body: 'How was the session?',
          activityAt: '2026-12-01T12:00:00.000Z',
          createdAt: '2026-12-01T12:00:00.000Z',
          replyCount: 5,
          authorName: 'Coach Kim',
          authorRole: 'Trainer',
          mine: true
        }];
        if (window.__slowPosts) {
          window.__slowPosts = false;
          return new Promise(function (resolve) {
            window.__releaseSlowPosts = function () { resolve(posts); };
          });
        }
        if (window.__failPostsOnce) {
          window.__failPostsOnce = false;
          return Promise.reject(new Error('Could not load Trainer Hub.'));
        }
        return Promise.resolve(posts);
      };
      api.hubUnreadReplies = function () {
        var rows = [];
        Object.keys(window.__unread || {}).forEach(function (id) {
          var n = Number(window.__unread[id]) || 0;
          if (n) rows.push({ postId: id, unread: n });
        });
        return Promise.resolve(rows);
      };
      api.hubMarkPostSeen = function (id) {
        window.__seenPosts.push(id);
        window.__unread[id] = 0;
        return Promise.resolve('2026-12-02T17:05:00.000Z');
      };
      api.hubPost = function (id) {
        return Promise.resolve({
          post: {
            id: id,
            title: 'Saturday block',
            body: 'How was the session?',
            createdAt: '2026-12-01T12:00:00.000Z',
            mine: true,
            authorName: 'Coach Kim',
            authorRole: 'Trainer'
          },
          replies: []
        });
      };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, USER, POST, CLIENT);

  const response = await page.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
  const raw = await response.text();
  assert.ok(raw.indexOf('<h1 id="title"></h1>') !== -1, raw.slice(raw.indexOf('id="title"'), raw.indexOf('id="title"') + 40));
  assert.strictEqual(raw.indexOf('id="title">Workouts'), -1);

  await page.waitForFunction(function () {
    var badge = document.querySelector('#workouts-nav .request-count');
    return document.getElementById('title').textContent === 'Account'
      && badge && badge.textContent === '1'
      && badge.getAttribute('aria-label') === '1 new workout';
  });
  const workouts = await badge(page, 'workouts-nav');
  assert.strictEqual(workouts.background, 'rgb(59, 130, 246)');
  assert.strictEqual(workouts.width, '8px');
  assert.strictEqual(workouts.height, '8px');
  assert.strictEqual(await page.evaluate(function () {
    return localStorage.getItem('wb.receivedSeen.' + '11111111-1111-4111-8111-111111111111');
  }), JSON.stringify({ 'old-copy': 1 }));

  await page.click('#workouts-nav');
  await page.waitForFunction(function () {
    var home = location.hash === '#/workouts' || location.hash === '#/workouts/';
    return home && !document.querySelector('#workouts-nav .request-count')
      && window.__marks.indexOf('workouts') !== -1;
  });

  await page.evaluate(function () {
    window.__counts.workouts = 5;
    window.__hubWatch();
  });
  await page.waitForFunction(function () {
    return window.__marks.filter(function (item) { return item === 'workouts'; }).length >= 2;
  });
  await new Promise(function (r) { setTimeout(r, 80); });
  assert.strictEqual(await page.$('#workouts-nav .request-count'), null);
  assert.strictEqual(await page.evaluate(function () { return window.__counts.workouts; }), 0);

  await page.evaluate(function () {
    window.__counts.workouts = 2;
    location.hash = '#/account';
  });
  await page.waitForFunction(function () {
    var dot = document.querySelector('#workouts-nav .request-count');
    return location.hash.indexOf('#/account') === 0 && dot && dot.textContent === '2';
  });
  await page.evaluate(function () { window.__hubWatch(); });
  await page.waitForFunction(function () {
    var dot = document.querySelector('#workouts-nav .request-count');
    return dot && dot.textContent === '2' && dot.getAttribute('aria-label') === '2 new workouts';
  });

  await page.evaluate(function () {
    window.__counts.workouts = 6;
    location.hash = '#/w/not-a-workout';
  });
  await page.waitForFunction(function () {
    return location.hash.indexOf('#/w/') === 0
      && !document.querySelector('#workouts-nav .request-count')
      && window.__marks.filter(function (item) { return item === 'workouts'; }).length >= 3;
  });
  await page.evaluate(function () {
    window.__counts.workouts = 8;
    window.__hubWatch({ table: 'workout_copies' });
  });
  await page.waitForFunction(function () {
    return window.__marks.filter(function (item) { return item === 'workouts'; }).length >= 4
      && !document.querySelector('#workouts-nav .request-count');
  });

  await page.evaluate(function () {
    window.__counts.messages = 3;
    window.__hubWatch();
  });
  await page.waitForFunction(function () {
    var dot = document.querySelector('#messages-nav .request-count');
    return dot && dot.textContent === '3' && dot.getAttribute('aria-label') === '3 unread messages';
  });
  await page.click('#messages-nav');
  await page.waitForFunction(function () {
    return location.hash.indexOf('#/messages') === 0
      && !document.querySelector('#messages-nav .request-count')
      && document.querySelector('#thread-list .count');
  });
  const messageCount = await page.evaluate(function () {
    var el = document.querySelector('#thread-list .count');
    var style = getComputedStyle(el);
    return { text: el.textContent, background: style.backgroundColor, color: style.color, radius: style.borderRadius };
  });
  assert.strictEqual(messageCount.text, '2');
  assert.strictEqual(messageCount.background, 'rgb(220, 38, 38)');
  assert.strictEqual(messageCount.color, 'rgb(255, 255, 255)');
  assert.ok(parseFloat(messageCount.radius) >= 11);
  await page.evaluate(function () {
    window.__counts.messages = 9;
    window.__hubWatch();
  });
  await page.waitForFunction(function () {
    return window.__marks.filter(function (item) { return item === 'messages'; }).length >= 2;
  });
  await new Promise(function (r) { setTimeout(r, 80); });
  assert.strictEqual(await page.$('#messages-nav .request-count'), null);

  await page.evaluate(function () {
    window.__counts.tracking = 4;
    location.hash = '#/account';
  });
  await page.waitForFunction(function () {
    return location.hash.indexOf('#/account') === 0 && typeof window.__hubWatch === 'function';
  });
  await page.evaluate(function () { window.__hubWatch(); });
  await page.waitForFunction(function () {
    var dot = document.querySelector('#tracking-open .request-count');
    return dot && dot.textContent === '4';
  });
  await page.evaluate(function () { location.hash = '#/tracking'; });
  await page.waitForFunction(function () {
    return location.hash.indexOf('#/tracking') === 0 && !document.querySelector('#tracking-open .request-count');
  });
  await page.evaluate(function () {
    window.__counts.tracking = 7;
    window.__hubWatch();
  });
  await new Promise(function (r) { setTimeout(r, 120); });
  assert.strictEqual(await page.$('#tracking-open .request-count'), null);
  assert.ok((await page.evaluate(function () { return window.__counts.tracking; })) === 7);
  await page.evaluate(function () { location.hash = '#/account'; });
  await page.waitForFunction(function () {
    var dot = document.querySelector('#tracking-open .request-count');
    return location.hash.indexOf('#/account') === 0 && dot && dot.textContent === '7'
      && dot.getAttribute('aria-label') === '7 new tracking items';
  });

  await page.evaluate(function () { location.hash = '#/hub'; });
  await page.waitForFunction(function () {
    var requests = document.querySelector('#hub-requests .request-count');
    var pill = document.querySelector('#hub-list .hub-reply-meta .request-count');
    return location.hash.indexOf('#/hub') === 0 && !document.querySelector('#hub-nav .request-count')
      && requests && requests.textContent === '1'
      && pill && pill.textContent === '2'
      && document.body.innerText.indexOf('5 replies') !== -1;
  });
  const hubBadges = await page.evaluate(function () {
    var requests = document.querySelector('#hub-requests .request-count');
    var pill = document.querySelector('#hub-list .hub-reply-meta .request-count');
    var meta = document.querySelector('#hub-list .hub-reply-meta');
    return {
      requestsBg: getComputedStyle(requests).backgroundColor,
      requestsLabel: requests.getAttribute('aria-label'),
      pillBg: getComputedStyle(pill).backgroundColor,
      pillColor: getComputedStyle(pill).color,
      pillLabel: pill.getAttribute('aria-label'),
      pillRadius: getComputedStyle(pill).borderRadius,
      order: meta.innerText
    };
  });
  assert.strictEqual(hubBadges.requestsBg, 'rgb(220, 38, 38)');
  assert.strictEqual(hubBadges.requestsLabel, '1 request');
  assert.strictEqual(hubBadges.pillBg, 'rgb(220, 38, 38)');
  assert.strictEqual(hubBadges.pillColor, 'rgb(255, 255, 255)');
  assert.strictEqual(hubBadges.pillLabel, '2 unread replies');
  assert.ok(parseFloat(hubBadges.pillRadius) >= 11);
  assert.ok(hubBadges.order.indexOf('5 replies') !== -1 && hubBadges.order.indexOf('5 replies') < hubBadges.order.indexOf('2'));

  const readsBefore = await page.evaluate(function () { return window.__marks.filter(function (item) { return item === 'hub'; }).length; });
  await page.evaluate(function () {
    window.__requests = 4;
    window.__unread['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'] = 3;
    window.__counts.hub = 9;
    window.__hubWatch();
  });
  await page.waitForFunction(function (before) {
    var requests = document.querySelector('#hub-requests .request-count');
    var pill = document.querySelector('#hub-list .hub-reply-meta .request-count');
    var hubMarks = window.__marks.filter(function (item) { return item === 'hub'; }).length;
    return requests && requests.textContent === '4'
      && pill && pill.textContent === '3'
      && pill.getAttribute('aria-label') === '3 unread replies'
      && !document.querySelector('#hub-nav .request-count')
      && hubMarks > before;
  }, {}, readsBefore);

  await page.click('#hub-list .hub-card');
  await page.waitForSelector('#hub-post');
  assert.ok((await page.evaluate(function () { return window.__seenPosts; })).indexOf(POST) !== -1);
  assert.strictEqual(await page.$('#hub-list .request-count'), null);
  await page.evaluate(function () { location.hash = '#/hub'; });
  await page.waitForFunction(function () {
    var requests = document.querySelector('#hub-requests .request-count');
    return location.hash === '#/hub'
      && document.querySelector('#hub-list')
      && requests && requests.textContent === '4'
      && !document.querySelector('#hub-list .hub-reply-meta .request-count')
      && document.body.innerText.indexOf('5 replies') !== -1;
  });

  await page.evaluate(function () {
    window.__requests = 9;
    window.__hubWatch({ table: 'messages' });
  });
  await new Promise(function (r) { setTimeout(r, 150); });
  assert.strictEqual(await page.$eval('#hub-requests .request-count', function (el) { return el.textContent; }), '4');
  await page.evaluate(function () {
    window.__hubWatch({ table: 'trainer_requests' });
  });
  await page.waitForFunction(function () {
    var requests = document.querySelector('#hub-requests .request-count');
    return requests && requests.textContent === '9';
  });

  await page.evaluate(function () {
    window.__counts.workouts = 3;
    location.hash = '#/send';
  });
  await page.waitForFunction(function () {
    return location.hash.indexOf('#/send') === 0
      && !document.querySelector('#workouts-nav .request-count')
      && window.__marks.indexOf('workouts') !== -1;
  });
  await page.evaluate(function () {
    window.__counts.workouts = 5;
    window.__hubWatch({ table: 'workout_copies' });
  });
  await page.waitForFunction(function () {
    return window.__counts.workouts === 0 && !document.querySelector('#workouts-nav .request-count');
  });
  await page.evaluate(function () {
    window.__counts.workouts = 4;
    location.hash = '#/circuits';
  });
  await page.waitForFunction(function () {
    return location.hash.indexOf('#/circuits') === 0 && !document.querySelector('#workouts-nav .request-count');
  });
  await page.evaluate(function () {
    window.__counts.workouts = 6;
    window.__hubWatch({ table: 'workout_copies' });
  });
  await page.waitForFunction(function () {
    return window.__counts.workouts === 0 && !document.querySelector('#workouts-nav .request-count');
  });

  await page.evaluate(function () { location.hash = '#/hub'; });
  await page.waitForSelector('#hub-list');
  await page.evaluate(function () {
    window.__slowRequest = true;
    window.__requests = 2;
    window.__hubWatch({ table: 'trainer_requests' });
  });
  await page.waitForFunction(function () { return typeof window.__releaseSlowRequest === 'function'; });
  await page.evaluate(function () {
    window.__requests = 7;
    window.__hubWatch({ table: 'hub_replies' });
  });
  await page.waitForFunction(function () {
    var requests = document.querySelector('#hub-requests .request-count');
    return requests && requests.textContent === '7';
  });
  await page.evaluate(function () { window.__releaseSlowRequest(); });
  await new Promise(function (r) { setTimeout(r, 150); });
  assert.strictEqual(await page.$eval('#hub-requests .request-count', function (el) { return el.textContent; }), '7');

  await page.evaluate(function () {
    window.__slowPosts = true;
    location.hash = '#/account';
  });
  await page.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  await page.evaluate(function () { location.hash = '#/hub'; });
  await page.waitForFunction(function () {
    return typeof window.__releaseSlowPosts === 'function' && document.body.innerText.indexOf('Loading') !== -1;
  });
  await page.evaluate(function () {
    window.__failPostsOnce = true;
    window.__hubWatch({ table: 'hub_replies' });
  });
  await page.waitForFunction(function () {
    return document.getElementById('hub-list') && document.body.innerText.indexOf('Saturday block') !== -1;
  });
  await page.evaluate(function () { window.__releaseSlowPosts(); });
  await new Promise(function (r) { setTimeout(r, 150); });
  assert.ok(await page.$('#hub-list'));
  assert.strictEqual(await page.$('#hub-error'), null);

  assert.strictEqual(errors.length, 0, errors.join('\n'));
  await browser.close();
  console.log('NAV LIVE UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});

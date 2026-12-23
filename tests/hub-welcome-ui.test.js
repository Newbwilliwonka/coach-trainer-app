// Welcome pin, Hub blue dot, and per-user read. Stubbed auth, no live database.
// node tests/hub-welcome-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const WELCOME = '010266e3-597b-4eef-b476-d86c3e547e15';
const LATER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const TIERS = [
  { membership: 'free_client', name: 'Ada Client', id: '11111111-1111-4111-8111-111111111111' },
  { membership: 'enthusiast', name: 'Jo Park', id: '22222222-2222-4222-8222-222222222222' },
  { membership: 'trainer', name: 'Coach Kim', id: '33333333-3333-4333-8333-333333333333' },
  { membership: 'master_trainer', name: 'Master Lee', id: '44444444-4444-4444-8444-444444444444' }
];

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function openTier(browser, tier, existing) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(function (tier, welcomeId, laterId, existing) {
    var current;
    function patch(api) {
      if (!api || api.__welcomeStub) return api;
      api.__welcomeStub = true;
      window.__welcomeUnread = !existing;
      window.__marks = [];
      window.__reads = [];
      window.__signedIn = true;
      api.session = function () {
        if (!window.__signedIn) return Promise.resolve(null);
        return Promise.resolve({ user: { id: tier.id, email: 'member@example.com' } });
      };
      api.freshSession = function () { return api.session(); };
      api.profile = function () {
        return Promise.resolve({
          id: tier.id,
          email: 'member@example.com',
          membership: tier.membership,
          display_name: tier.name,
          access_approved: true,
          created_at: existing ? '2026-12-01T00:00:00.000Z' : '2026-12-22T13:00:00.000Z'
        });
      };
      api.roster = function () {
        var staff = tier.membership === 'trainer' || tier.membership === 'master_trainer';
        return Promise.resolve({ role: staff ? 'trainer' : null, cap: 15, clientCount: 0, canCreate: true, clients: [], invites: [] });
      };
      api.myConnection = function () { return Promise.resolve(null); };
      api.signOut = function () {
        window.__signedIn = false;
        return Promise.resolve();
      };
      api.navBadges = function () {
        return Promise.resolve({
          messages: 0,
          hub: window.__welcomeUnread ? 1 : 0,
          tracking: 0,
          workouts: 0
        });
      };
      api.navMarkSeen = function (section) {
        window.__marks.push(section);
        return Promise.resolve('2026-12-22T14:00:00.000Z');
      };
      api.hubWelcomeUnread = function () {
        return Promise.resolve({
          unread: !!window.__welcomeUnread,
          postId: window.__welcomeUnread ? welcomeId : ''
        });
      };
      api.hubUnreadReplies = function () {
        if (!window.__welcomeUnread) return Promise.resolve([]);
        return Promise.resolve([{ postId: welcomeId, unread: 1 }]);
      };
      api.hubMarkPostSeen = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function (id) {
        window.__reads.push(id);
        if (id === welcomeId) window.__welcomeUnread = false;
        return Promise.resolve('2026-12-22T14:05:00.000Z');
      };
      api.watchHub = function (handler) {
        window.__hubWatch = handler;
        return Promise.resolve(function () { if (window.__hubWatch === handler) window.__hubWatch = null; });
      };
      api.watchMessages = function () { return Promise.resolve(function () {}); };
      api.threads = function () { return Promise.resolve({ role: 'client', threads: [], requests: [] }); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.hubPosts = function () {
        return Promise.resolve([
          {
            id: laterId,
            title: 'Saturday block',
            body: 'How was the session?',
            activityAt: '2026-12-22T18:00:00.000Z',
            createdAt: '2026-12-22T18:00:00.000Z',
            replyCount: 0,
            authorName: 'Jo Park',
            authorRole: 'Enthusiast',
            welcomePinnedAt: null
          },
          {
            id: welcomeId,
            title: 'Welcome',
            body: 'Glad you are here.',
            activityAt: '2026-12-22T12:34:38.926Z',
            createdAt: '2026-12-22T12:34:38.926Z',
            replyCount: 0,
            authorName: 'Coach Kim',
            authorRole: 'Trainer',
            welcomePinnedAt: '2026-12-22T12:34:38.926Z'
          }
        ]);
      };
      api.hubPost = function (id) {
        var welcome = id === welcomeId;
        return Promise.resolve({
          post: {
            id: id,
            title: welcome ? 'Welcome' : 'Saturday block',
            body: welcome ? 'Glad you are here.' : 'How was the session?',
            createdAt: welcome ? '2026-12-22T12:34:38.926Z' : '2026-12-22T18:00:00.000Z',
            mine: false,
            authorName: welcome ? 'Coach Kim' : 'Jo Park',
            authorRole: welcome ? 'Trainer' : 'Enthusiast',
            welcomePinnedAt: welcome ? '2026-12-22T12:34:38.926Z' : null
          },
          replies: []
        });
      };
      api.myHistory = function () { return Promise.resolve({ sets: [], sessions: [], exercises: [] }); };
      api.myShares = function () { return Promise.resolve({ shares: [] }); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, tier, WELCOME, LATER, existing);

  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  return { page: page, errors: errors };
}

(async () => {
  const browser = await pp.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });

  for (var i = 0; i < TIERS.length; i++) {
    const tier = TIERS[i];
    const opened = await openTier(browser, tier, false);
    const page = opened.page;
    await page.waitForFunction(function () {
      var hub = document.querySelector('#hub-nav .request-count');
      return hub && hub.textContent === '1';
    });
    const hubDot = await page.evaluate(function () {
      var el = document.querySelector('#hub-nav .request-count');
      var style = getComputedStyle(el);
      return { background: style.backgroundColor, width: style.width, height: style.height };
    });
    assert.strictEqual(hubDot.background, 'rgb(59, 130, 246)', tier.membership);
    assert.strictEqual(hubDot.width, '8px', tier.membership);
    assert.strictEqual(hubDot.height, '8px', tier.membership);

    await page.click('#hub-nav');
    await page.waitForFunction(function (welcomeId) {
      var cards = Array.prototype.map.call(document.querySelectorAll('#hub-list .hub-card'), function (card) {
        return card.getAttribute('data-post');
      });
      var welcome = document.querySelector('#hub-list .hub-card[data-post="' + welcomeId + '"] .request-count');
      var hub = document.querySelector('#hub-nav .request-count');
      return location.hash.indexOf('#/hub') === 0
        && cards[0] === welcomeId
        && welcome && welcome.textContent === '1'
        && hub && hub.textContent === '1';
    }, {}, WELCOME);
    assert.ok((await page.evaluate(function () { return window.__marks; })).indexOf('hub') !== -1, tier.membership);
    assert.strictEqual(await page.evaluate(function () { return window.__welcomeUnread; }), true, tier.membership);
    const pill = await page.evaluate(function (welcomeId) {
      var el = document.querySelector('#hub-list .hub-card[data-post="' + welcomeId + '"] .request-count');
      return { background: getComputedStyle(el).backgroundColor, text: el.textContent };
    }, WELCOME);
    assert.strictEqual(pill.background, 'rgb(220, 38, 38)', tier.membership);
    assert.strictEqual(pill.text, '1', tier.membership);
    assert.strictEqual(await page.evaluate(function () {
      return document.body.innerText.indexOf('Pinned') !== -1;
    }), true, tier.membership);

    await page.click('#hub-list .hub-card[data-post="' + WELCOME + '"]');
    await page.waitForSelector('#hub-post');
    await page.waitForFunction(function () {
      return window.__welcomeUnread === false
        && window.__reads.indexOf('010266e3-597b-4eef-b476-d86c3e547e15') !== -1
        && !document.querySelector('#hub-nav .request-count');
    });
    await page.evaluate(function () { location.hash = '#/hub'; });
    await page.waitForFunction(function (welcomeId, laterId) {
      var cards = Array.prototype.map.call(document.querySelectorAll('#hub-list .hub-card'), function (card) {
        return card.getAttribute('data-post');
      });
      return location.hash === '#/hub'
        && cards[0] === laterId
        && cards[1] === welcomeId
        && !document.querySelector('#hub-list .hub-card[data-post="' + welcomeId + '"] .request-count')
        && !document.querySelector('#hub-list .hub-pin')
        && !document.querySelector('#hub-nav .request-count');
    }, {}, WELCOME, LATER);
    assert.strictEqual(opened.errors.length, 0, opened.errors.join('\n'));
    await page.close();
  }

  const existing = await openTier(browser, TIERS[0], true);
  await existing.page.waitForFunction(function () {
    return document.getElementById('title') && !document.querySelector('#hub-nav .request-count');
  });
  await existing.page.click('#hub-nav');
  await existing.page.waitForFunction(function (welcomeId, laterId) {
    var cards = Array.prototype.map.call(document.querySelectorAll('#hub-list .hub-card'), function (card) {
      return card.getAttribute('data-post');
    });
    return location.hash.indexOf('#/hub') === 0
      && cards[0] === laterId
      && cards[1] === welcomeId
      && !document.querySelector('#hub-list .request-count')
      && !document.querySelector('#hub-nav .request-count');
  }, {}, WELCOME, LATER);
  assert.strictEqual(existing.errors.length, 0, existing.errors.join('\n'));
  await existing.page.close();

  await browser.close();
  console.log('HUB WELCOME UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});

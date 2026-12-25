// Public profile pop-up card and Conversation v2 bundle. Stubbed auth, no live project.
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const ART = '/opt/cursor/artifacts';
const TRAINER = '11111111-1111-4111-8111-111111111111';
const MASTER = '22222222-2222-4222-8222-222222222222';
const CLIENT = '33333333-3333-4333-8333-333333333333';
const FAN = '44444444-4444-4444-8444-444444444444';
const POST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

(async () => {
  fs.mkdirSync(ART, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', function (e) { errs.push(String(e)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(function () {
    var TRAINER = '11111111-1111-4111-8111-111111111111';
    var MASTER = '22222222-2222-4222-8222-222222222222';
    var CLIENT = '33333333-3333-4333-8333-333333333333';
    var FAN = '44444444-4444-4444-8444-444444444444';
    var POST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    var PIXEL = 'http://127.0.0.1:8787/icons/icon-192.png';
    try { window.__mode = sessionStorage.getItem('pp-mode') || 'fan'; } catch (e) { window.__mode = 'fan'; }
    var profiles = {};
    profiles[MASTER] = {
      id: MASTER, name: 'Marco Reyes', role: 'Master Trainer', membership: 'master_trainer',
      avatarPath: 'marco/avatar.jpg', verified: true, bio: 'Strength and conditioning coach with 12 years of experience. I help busy adults build strength, move well, and stay consistent.',
      city: 'Austin', state: 'TX', onlineOnly: false, isLinkedClient: false
    };
    profiles[CLIENT] = {
      id: CLIENT, name: 'Sam Patel', role: 'Free Client', membership: 'free_client',
      avatarPath: '', verified: false, bio: 'New to strength training and working toward my first 10K.',
      city: null, state: null, onlineOnly: true, isLinkedClient: false
    };
    profiles[TRAINER] = {
      id: TRAINER, name: 'Kim Alvarez', role: 'Trainer', membership: 'trainer',
      avatarPath: '', verified: false, bio: '', city: null, state: null, onlineOnly: false, isLinkedClient: false
    };
    profiles[FAN] = {
      id: FAN, name: 'Jo Park', role: 'Enthusiast', membership: 'enthusiast',
      avatarPath: '', verified: false, bio: '', city: '', state: '', onlineOnly: false, isLinkedClient: false
    };
    function me() {
      if (window.__mode === 'trainer') return { id: TRAINER, email: 'coach@example.com', membership: 'trainer', name: 'Kim Alvarez' };
      return { id: FAN, email: 'fan@example.com', membership: 'enthusiast', name: 'Jo Park' };
    }
    var current;
    function patch(api) {
      if (!api || api.__ppStub) return api;
      api.__ppStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        var who = me();
        return Promise.resolve({ user: { id: who.id, email: who.email } });
      };
      api.freshSession = function () { return api.session(); };
      api.profile = function () {
        var who = me();
        return Promise.resolve({
          id: who.id, email: who.email, membership: who.membership, intended_plan: who.membership,
          display_name: who.name, access_approved: true, profileReady: true, online_only: true
        });
      };
      api.signOut = function () { return Promise.resolve(); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.roster = function () { return Promise.resolve({ role: null, clients: [], invites: [] }); };
      api.workoutCopies = function () { return Promise.resolve([]); };
      api.accountPull = function () { return Promise.resolve([]); };
      api.accountImport = function () { return Promise.resolve({}); };
      api.accountPush = function () { return Promise.resolve({}); };
      api.avatarUrl = function (path) { return Promise.resolve(path ? PIXEL : ''); };
      api.avatarUrlSync = function (path) { return path ? PIXEL : ''; };
      api.avatarUrls = function (paths) {
        var out = {};
        (paths || []).forEach(function (path) { out[path] = path ? PIXEL : ''; });
        return Promise.resolve(out);
      };
      api.avatarKnown = function () { return true; };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0, workouts: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.hubUnreadReplies = function () { return Promise.resolve([]); };
      api.hubMarkPostSeen = function () { return Promise.resolve(null); };
      api.hubPosts = function () {
        return Promise.resolve([{
          id: POST, title: 'Tracking tip: log how the set felt',
          body: 'I add a quick note on how each set felt.',
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          activityAt: new Date().toISOString(), replyCount: 0, reported: false, mine: false,
          author: { id: MASTER, name: 'Marco Reyes', role: 'Master Trainer', verified: true, avatarPath: 'marco/avatar.jpg' }
        }, {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', title: 'Saturday strength block',
          body: 'Looking for a simple Saturday plan.',
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          activityAt: new Date().toISOString(), replyCount: 0, reported: false, mine: false,
          author: { id: TRAINER, name: 'Kim Alvarez', role: 'Trainer', verified: false, avatarPath: '' }
        }]);
      };
      api.hubPost = function (id) {
        return api.hubPosts().then(function (rows) {
          var post = rows.filter(function (row) { return row.id === id; })[0];
          if (!post) return Promise.reject(new Error('That post is not available.'));
          return { post: post, replies: [] };
        });
      };
      api.publicProfile = function (id) {
        if (window.__ppMissing) return Promise.resolve(null);
        return Promise.resolve(profiles[id] || null);
      };
      api.threads = function () {
        var other = window.__mode === 'trainer' ? CLIENT : TRAINER;
        var person = profiles[other];
        return Promise.resolve({
          role: window.__mode === 'trainer' ? 'trainer' : 'client',
          requests: window.__mode === 'trainer' ? [{
            id: 'r1', clientId: CLIENT, name: 'Jordan Hale', role: 'Free Client', note: 'Hi! I found you in the Hub and would like help with a 10K plan.', avatarPath: ''
          }] : [],
          threads: [{
            id: other, name: person.name, plan: person.role, preview: 'Hi! How did the new leg workout feel?',
            at: new Date().toISOString(), unread: 0, avatarPath: person.avatarPath, verified: person.verified
          }, {
            id: '00000000-0000-0000-0000-000000000001', name: 'Coach Trainer App', plan: 'System',
            system: true, preview: 'Welcome', at: new Date().toISOString(), unread: 0
          }]
        });
      };
      api.messages = function (personId) {
        if (personId === '00000000-0000-0000-0000-000000000001') {
          return Promise.resolve({
            person: { id: personId, name: 'Coach Trainer App', plan: 'System', system: true, canSend: false },
            messages: []
          });
        }
        var person = profiles[personId] || { id: personId, name: 'Member', role: 'Member' };
        return Promise.resolve({
          person: {
            id: personId, name: person.name, plan: person.role, verified: person.verified,
            avatarPath: person.avatarPath, temporary: false, canSend: true
          },
          messages: [
            { id: 'm1', mine: false, body: 'Hi! How did the new leg workout feel?', at: new Date(Date.now() - 86400000).toISOString() },
            { id: 'm2', mine: true, body: 'Tough but good. My knees felt fine on the lunges.', at: new Date(Date.now() - 86400000).toISOString() }
          ]
        });
      };
      api.markRead = function () { return Promise.resolve(null); };
      api.moderationNotices = function () { return Promise.resolve({ mutedUntil: null }); };
      api.trainerRequests = function () { return Promise.resolve([]); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  });

  await page.goto(URL + '#/hub', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-public-profile="' + MASTER + '"]');
  await page.click('[data-post="' + POST + '"] .pp-hit');
  await page.waitForSelector('#pp-close');
  const card = await page.evaluate(function () {
    var el = document.querySelector('.pp-card');
    var scrim = document.getElementById('pp-scrim');
    var img = el.querySelector('img');
    return {
      name: document.getElementById('pp-name').textContent,
      text: el.innerText,
      html: el.innerHTML,
      width: Math.round(el.getBoundingClientRect().width),
      radius: getComputedStyle(el).borderRadius,
      bg: getComputedStyle(el).backgroundColor,
      scrim: getComputedStyle(scrim).backgroundColor,
      img: !!(img && img.getAttribute('src')),
      seal: !!el.querySelector('.seal'),
      close: document.getElementById('pp-close').textContent,
      title: document.getElementById('title').textContent,
      nav: document.getElementById('nav-links').innerText
    };
  });
  assert.strictEqual(card.name, 'Marco Reyes');
  assert.ok(card.text.indexOf('MASTER TRAINER') !== -1);
  assert.ok(card.text.indexOf('Austin, TX') !== -1);
  assert.ok(card.text.indexOf('12 years of experience') !== -1);
  assert.strictEqual(card.close, 'Close');
  assert.strictEqual(card.radius, '4px');
  assert.strictEqual(card.bg, 'rgb(255, 255, 255)');
  assert.ok(card.scrim.indexOf('0.48') !== -1);
  assert.ok(card.img);
  assert.ok(card.seal);
  assert.strictEqual(card.title, 'Trainer Hub');
  assert.ok(card.nav.indexOf('Hub') !== -1);
  assert.ok(card.text.toLowerCase().indexOf('photo') === -1);
  await page.screenshot({ path: ART + '/public-profile-verified-mt.png' });
  await page.click('#pp-close');
  await page.waitForFunction(function () { return document.getElementById('pp-scrim').hidden; });
  assert.strictEqual(await page.evaluate(function () { return location.hash; }), '#/hub');

  await page.click('[data-post="' + POST + '"]');
  await page.waitForSelector('#hub-post');
  assert.strictEqual(await page.evaluate(function () { return location.hash.indexOf('#/hub/'); }), 0);

  await page.goto(URL + '#/messages', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-thread="' + TRAINER + '"]');
  await page.click('[data-thread="' + TRAINER + '"] .pp-hit');
  await page.waitForSelector('#pp-close');
  const trainerCard = await page.evaluate(function () {
    return {
      name: document.getElementById('pp-name').textContent,
      text: document.querySelector('.pp-card').innerText,
      hash: location.hash
    };
  });
  assert.strictEqual(trainerCard.name, 'Kim Alvarez');
  assert.ok(trainerCard.text.indexOf('TRAINER') !== -1);
  assert.ok(trainerCard.text.indexOf('pp-place') === -1);
  assert.strictEqual(trainerCard.hash, '#/messages');
  await page.screenshot({ path: ART + '/public-profile-empty-location.png' });
  await page.keyboard.press('Escape');
  await page.waitForFunction(function () { return document.getElementById('pp-scrim').hidden; });

  await page.click('[data-thread="' + TRAINER + '"]');
  await page.waitForSelector('.pp-bundle');
  const talk = await page.evaluate(function () {
    var title = document.getElementById('title');
    var bundle = document.querySelector('.pp-bundle');
    var rule = document.querySelector('.pp-talk-rule');
    return {
      title: title.textContent,
      titleHtml: title.innerHTML,
      bundle: bundle.textContent,
      rule: !!rule,
      back: !document.getElementById('back').hidden,
      topAvatar: !!title.querySelector('.av, img')
    };
  });
  assert.strictEqual(talk.title, 'Kim Alvarez');
  assert.ok(talk.bundle.indexOf('Kim Alvarez') !== -1);
  assert.ok(talk.bundle.toUpperCase().indexOf('TRAINER') !== -1);
  assert.ok(talk.rule);
  assert.ok(talk.back);
  await page.screenshot({ path: ART + '/public-profile-conversation-v2.png' });
  await page.click('.pp-bundle');
  await page.waitForSelector('#pp-close');
  assert.strictEqual(await page.$eval('#pp-name', function (el) { return el.textContent; }), 'Kim Alvarez');
  await page.mouse.click(12, 200);
  await page.waitForFunction(function () { return document.getElementById('pp-scrim').hidden; });

  await page.goto(URL + '#/messages/00000000-0000-0000-0000-000000000001', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#talk');
  assert.strictEqual(await page.$('.pp-bundle'), null);

  await page.evaluate(function () {
    sessionStorage.setItem('pp-mode', 'trainer');
    window.__mode = 'trainer';
    window.__ppMissing = false;
  });
  await page.goto(URL + '#/messages', { waitUntil: 'domcontentloaded' });
  await page.reload();
  await page.waitForSelector('[data-thread="' + CLIENT + '"]');
  await page.click('[data-thread="' + CLIENT + '"] .pp-hit');
  await page.waitForSelector('#pp-close');
  const free = await page.evaluate(function () {
    return {
      name: document.getElementById('pp-name').textContent,
      text: document.querySelector('.pp-card').innerText,
      html: document.querySelector('.pp-card').innerHTML
    };
  });
  assert.strictEqual(free.name, 'Sam Patel');
  assert.ok(free.text.indexOf('FREE CLIENT') !== -1);
  assert.ok(free.text.indexOf('Online only') !== -1);
  assert.ok(free.text.indexOf('Online only') !== -1 && free.html.indexOf('>Online<') === -1);
  assert.ok(free.text.toLowerCase().indexOf('photo') === -1);
  await page.screenshot({ path: ART + '/public-profile-free-client.png' });
  await page.click('#pp-close');

  await page.evaluate(function () { window.__ppMissing = true; });
  await page.click('[data-thread="' + CLIENT + '"] .pp-hit');
  await page.waitForSelector('#pp-close');
  assert.ok((await page.$eval('.pp-card', function (el) { return el.innerText; })).indexOf('This profile isn\'t available.') !== -1);
  await page.screenshot({ path: ART + '/public-profile-unavailable.png' });
  await page.click('#pp-close');

  await page.click('[data-thread="' + CLIENT + '"]');
  await page.waitForSelector('#msg-send');
  assert.strictEqual(await page.evaluate(function (id) { return location.hash.indexOf(id) !== -1; }, CLIENT), true);

  assert.deepStrictEqual(errs, []);
  await browser.close();
  console.log('PUBLIC PROFILE UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});

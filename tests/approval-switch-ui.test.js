// Approval is removed for every account: no Waiting for access screen, unpaid
// accounts see Subscriptions and Sign out only, and the admin approval list is gone.
// No live database. node tests/approval-switch-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const SHOTS = process.env.SHOTS || '';

(async () => {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const b = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  async function open(mode, hash) {
    const p = await b.newPage();
    const errs = [];
    p.on('pageerror', function (e) { errs.push(String(e)); });
    await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await p.evaluateOnNewDocument(function (mode) {
      window.__mode = mode;
      var current;
      var admin = mode.indexOf('admin') === 0;
      function patch(api) {
        if (!api || api.__switchStub) return api;
        api.__switchStub = true;
        api.TURNSTILE_SITE_KEY = '';
        api.session = function () {
          return Promise.resolve({ user: { id: admin ? 'admin' : 'pat', email: admin ? 'kinisiathletics@gmail.com' : 'pat@example.com' } });
        };
        api.freshSession = function () { return api.session(); };
        api.profile = function () {
          var row;
          if (admin) row = { id: 'admin', email: 'kinisiathletics@gmail.com', membership: 'trainer', display_name: 'Kinisi Admin', profileReady: true, full_access: true };
          else if (mode === 'joined') row = { id: 'pat', email: 'pat@example.com', membership: 'free_client', display_name: 'Pat Lee', profileReady: true, full_access: true };
          else if (mode === 'picked-e-linked' || mode === 'picked-e-unlinked') row = { id: 'pat', email: 'pat@example.com', membership: 'none', intended_plan: 'enthusiast', display_name: 'Pat Lee', profileReady: true, full_access: false, can_join_free_client: mode === 'picked-e-linked' };
          else if (mode === 'picked-t') row = { id: 'pat', email: 'pat@example.com', membership: 'none', intended_plan: 'master_trainer', display_name: 'Pat Lee', profileReady: true, full_access: false, can_join_free_client: false };
          else if (mode === 'full') row = { id: 'pat', email: 'pat@example.com', membership: 'enthusiast', billing_status: 'active', display_name: 'Pat Lee', profileReady: true, full_access: true };
          else if (mode === 'trial') row = { id: 'pat', email: 'pat@example.com', membership: 'trainer', billing_status: 'trialing', trial_ends_at: new Date(Date.now() + 86400000).toISOString(), display_name: 'Pat Lee', profileReady: true, full_access: true };
          else row = { id: 'pat', email: 'pat@example.com', membership: 'none', intended_plan: 'trainer', display_name: 'Pat Lee', profileReady: true, full_access: false };
          return Promise.resolve(row);
        };
        api.joinAsFreeClient = function () { window.__joined = true; window.__mode = 'joined'; mode = 'joined'; return Promise.resolve({ membership: 'free_client' }); };
        api.accessMode = function () { return Promise.resolve({ full_access: true, can_join_free_client: false }); };
        api.roster = function () { return Promise.resolve({ role: null, cap: 0, clientCount: 0, canCreate: false, clients: [], invites: [] }); };
        api.myConnection = function () { return Promise.resolve(null); };
        api.workoutCopies = function () { return Promise.resolve([]); };
        api.accountPull = function () { return Promise.resolve([]); };
        api.accountImport = function () { return Promise.resolve({}); };
        api.accountPush = function () { return Promise.resolve({}); };
        api.avatarUrl = function () { return Promise.resolve(''); };
        api.verificationQueue = function () { return Promise.resolve([]); };
        return api;
      }
      Object.defineProperty(window, 'WBAuth', { configurable: true, enumerable: true, get: function () { return current; }, set: function (v) { current = patch(v); } });
    }, mode);
    await p.goto(URL + hash, { waitUntil: 'networkidle0' });
    return { p: p, errs: errs };
  }
  async function shot(p, name) {
    if (!SHOTS) return;
    await p.screenshot({ path: SHOTS + '/' + name + '.png' });
  }

  let r = await open('limited', '#/workouts');
  await r.p.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0 && document.getElementById('level-lock'); });
  const limited = await r.p.evaluate(function () {
    var links = document.getElementById('nav-links');
    return {
      wait: !!document.getElementById('access-wait'),
      signout: !!document.getElementById('level-signout'),
      navHidden: !links || links.hidden
    };
  });
  assert.strictEqual(limited.wait, false, 'no Waiting for access screen');
  assert.strictEqual(limited.signout, true, 'Sign out is there');
  assert.strictEqual(limited.navHidden, true, 'the app tabs are hidden');
  await shot(r.p, 'approval-removed-limited-390');
  assert.deepStrictEqual(r.errs, []);
  await r.p.close();

  r = await open('limited', '#/account');
  await r.p.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0; });
  await r.p.close();

  r = await open('limited', '#/admin');
  await r.p.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0 && document.getElementById('level-lock'); });
  assert.strictEqual(await r.p.$('#verify-admin-denied'), null, 'the admin page never opened');
  assert.strictEqual(await r.p.$('#access-section'), null);
  assert.strictEqual(await r.p.$('#verifications-section'), null);
  await r.p.close();

  r = await open('full', '#/admin');
  await r.p.waitForSelector('#verify-admin-denied');
  assert.strictEqual(await r.p.$('#verifications-section'), null);
  await r.p.close();

  for (const mode of ['picked-e-linked', 'picked-e-unlinked']) {
    r = await open(mode, '#/workouts');
    await r.p.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0 && document.getElementById('level-lock'); });
    const picked = await r.p.evaluate(function () {
      return {
        prompt: !!document.getElementById('enthusiast-prompt'),
        join: !!document.getElementById('join-free-client'),
        first: document.querySelector('.sales .card.plan h3').textContent,
        open: !!document.getElementById('fc1-open'),
        subscribe: document.querySelectorAll('button[data-plan]').length,
        signout: !!document.getElementById('level-signout')
      };
    });
    assert.strictEqual(picked.prompt, false, 'the note card is gone');
    assert.strictEqual(picked.join, false);
    assert.strictEqual(picked.first, 'Free Client');
    assert.strictEqual(picked.open, true);
    assert.ok(picked.subscribe >= 1, 'they can still pay');
    assert.strictEqual(picked.signout, true);
    assert.deepStrictEqual(r.errs, []);
    await r.p.close();
  }

  r = await open('picked-t', '#/workouts');
  await r.p.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0 && document.getElementById('level-lock'); });
  assert.strictEqual(await r.p.$('#enthusiast-prompt'), null);
  assert.strictEqual(await r.p.$('#access-wait'), null);
  assert.ok((await r.p.$$('button[data-plan]')).length >= 1);
  await shot(r.p, 'approval-removed-trainer-unpaid-390');
  await r.p.close();

  r = await open('full', '#/account');
  await new Promise(function (res) { setTimeout(res, 800); });
  const full = await r.p.evaluate(function () {
    return { hash: location.hash, wait: !!document.getElementById('access-wait') };
  });
  assert.strictEqual(full.wait, false);
  assert.ok(full.hash.indexOf('#/account') === 0, 'paid member stays on Account: ' + full.hash);
  await r.p.close();

  r = await open('trial', '#/account');
  await r.p.waitForFunction(function () { return location.hash.indexOf('#/account') === 0 && !document.getElementById('level-lock'); });
  assert.strictEqual(await r.p.$('#access-wait'), null);
  await r.p.close();

  r = await open('admin', '#/admin');
  await r.p.waitForSelector('#verifications-section');
  assert.strictEqual(await r.p.$('#access-section'), null, 'approval list hidden');
  assert.strictEqual(await r.p.$('[data-access]'), null, 'no approve or remove buttons');
  assert.ok(await r.p.$('#beta-pricing-section'));
  assert.ok(await r.p.$('#moderation-section'));
  await shot(r.p, 'approval-removed-admin-390');
  await r.p.close();

  await b.close();
  console.log('approval switch ui ok');
})().catch(function (e) { console.error(e); process.exit(1); });

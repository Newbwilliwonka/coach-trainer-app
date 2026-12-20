// Approval switch ON in the app: no Waiting for access screen, limited accounts
// see Subscriptions and Sign out only, and the admin approval list is hidden.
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
    await require('./allow.js').blockLiveSupabase(p);
    const errs = [];
    p.on('pageerror', function (e) { errs.push(String(e)); });
    await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await p.evaluateOnNewDocument(function (mode) {
      window.__mode = mode;
      var current;
      var admin = mode.indexOf('admin') === 0;
      var removed = mode !== 'admin-off' && mode !== 'limited-off';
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
          if (admin) row = { id: 'admin', email: 'kinisiathletics@gmail.com', membership: 'trainer', access_approved: true, display_name: 'Kinisi Admin', profileReady: true };
          else if (mode === 'joined') row = { id: 'pat', email: 'pat@example.com', membership: 'free_client', access_approved: false, display_name: 'Pat Lee', profileReady: true };
          else if (mode === 'picked-e-linked' || mode === 'picked-e-unlinked') row = { id: 'pat', email: 'pat@example.com', membership: 'none', intended_plan: 'enthusiast', access_approved: false, display_name: 'Pat Lee', profileReady: true, can_join_free_client: mode === 'picked-e-linked' };
          else if (mode === 'picked-t') row = { id: 'pat', email: 'pat@example.com', membership: 'none', intended_plan: 'master_trainer', access_approved: false, display_name: 'Pat Lee', profileReady: true, can_join_free_client: false };
          else if (mode === 'full') row = { id: 'pat', email: 'pat@example.com', membership: 'enthusiast', billing_status: 'active', access_approved: false, display_name: 'Pat Lee', profileReady: true };
          else row = { id: 'pat', email: 'pat@example.com', membership: 'none', intended_plan: 'trainer', access_approved: false, display_name: 'Pat Lee', profileReady: true };
          if (removed) {
            row.approval_removed = true;
            row.full_access = admin || mode === 'full' || mode === 'joined';
          }
          return Promise.resolve(row);
        };
        api.joinAsFreeClient = function () { window.__joined = true; window.__mode = 'joined'; mode = 'joined'; return Promise.resolve({ membership: 'free_client' }); };
        api.accessMode = function () { return Promise.resolve(removed ? { approval_removed: true, full_access: true } : null); };
        api.roster = function () { return Promise.resolve({ role: null, cap: 0, clientCount: 0, canCreate: false, clients: [], invites: [] }); };
        api.myConnection = function () { return Promise.resolve(null); };
        api.workoutCopies = function () { return Promise.resolve([]); };
        api.accountPull = function () { return Promise.resolve([]); };
        api.accountImport = function () { return Promise.resolve({}); };
        api.accountPush = function () { return Promise.resolve({}); };
        api.avatarUrl = function () { return Promise.resolve(''); };
        api.verificationQueue = function () { return Promise.resolve([]); };
        api.accessAccounts = function () {
          if (removed) return Promise.reject(new Error('Approval was removed. Accounts no longer need approval.'));
          return Promise.resolve([{ id: 'wait-1', display_name: 'Sam Ortiz', email: 'sam@example.com', approved: false, created_at: '2026-12-13T10:00:00.000Z' }]);
        };
        api.setAccess = function () { window.__accessSet = true; return Promise.resolve(); };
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

  // Switch OFF: unchanged, the unpaid account still waits for approval.
  let r = await open('limited-off', '#/workouts');
  await r.p.waitForSelector('#access-wait');
  await shot(r.p, 'approval-switch-before-limited-390');
  await r.p.close();

  // Switch ON, no paid plan: no waiting screen; Subscriptions with the lock and Sign out.
  r = await open('limited', '#/workouts');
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
  await shot(r.p, 'approval-switch-after-limited-390');
  assert.deepStrictEqual(r.errs, []);
  await r.p.close();
  // Account also sends them to Subscriptions.
  r = await open('limited', '#/account');
  await r.p.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0; });
  await r.p.close();

  // Switch ON, no plan: Admin is behind the same lock. They land on Subscriptions, never on the admin page.
  r = await open('limited', '#/admin');
  await r.p.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0 && document.getElementById('level-lock'); });
  assert.strictEqual(await r.p.$('#verify-admin-denied'), null, 'the admin page never opened');
  assert.strictEqual(await r.p.$('#access-section'), null);
  assert.strictEqual(await r.p.$('#verifications-section'), null);
  await r.p.close();
  // Switch ON, someone with a plan who is not the admin: the page still refuses them.
  r = await open('full', '#/admin');
  await r.p.waitForSelector('#verify-admin-denied');
  assert.strictEqual(await r.p.$('#verifications-section'), null);
  await r.p.close();

  // Picked Enthusiast, not paid: no pay-or-join note card. Choose a plan shows the Free Client card first.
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
  // Picked Master Trainer, not paid: limited screen, no note card.
  r = await open('picked-t', '#/workouts');
  await r.p.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0 && document.getElementById('level-lock'); });
  assert.strictEqual(await r.p.$('#enthusiast-prompt'), null);
  assert.strictEqual(await r.p.$('#access-wait'), null);
  assert.ok((await r.p.$$('button[data-plan]')).length >= 1);
  await shot(r.p, 'approval-switch-after-trainer-unpaid-390');
  await r.p.close();

  // Switch ON, paid member: straight in, even though access_approved is false.
  r = await open('full', '#/account');
  await new Promise(function (res) { setTimeout(res, 800); });
  const full = await r.p.evaluate(function () {
    return { hash: location.hash, wait: !!document.getElementById('access-wait') };
  });
  assert.strictEqual(full.wait, false);
  assert.ok(full.hash.indexOf('#/account') === 0, 'paid member stays on Account: ' + full.hash);
  await r.p.close();

  // Admin: approval list shown while OFF, hidden once ON.
  r = await open('admin-off', '#/admin');
  await r.p.waitForSelector('#access-section');
  await shot(r.p, 'approval-switch-before-admin-390');
  await r.p.close();
  r = await open('admin', '#/admin');
  await r.p.waitForSelector('#verifications-section');
  assert.strictEqual(await r.p.$('#access-section'), null, 'approval list hidden');
  assert.strictEqual(await r.p.$('[data-access]'), null, 'no approve or remove buttons');
  await shot(r.p, 'approval-switch-after-admin-390');
  await r.p.close();

  await b.close();
  console.log('approval switch ui ok');
})().catch(function (e) { console.error(e); process.exit(1); });

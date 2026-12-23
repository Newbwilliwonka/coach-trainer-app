// Sign-up approval is gone. Unpaid accounts choose a plan. Banned and
// unverified accounts stay held out. Admin keeps Ban, Beta, Complementary
// context, and Verification. No live database.
// node tests/access-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const ART = '/opt/cursor/artifacts';

(async () => {
  fs.mkdirSync(ART, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const b = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', function (e) { errs.push(String(e)); });
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.evaluateOnNewDocument(function () {
    window.__mode = 'unpaid';
    window.__queue = [{
      id: 'req-1',
      display_name: 'Coach Kim',
      email: 'coach@example.com',
      cert_body: 'NASM',
      cert_number: 'A-100',
      expires_on: '2027-06-01',
      created_at: '2026-11-15T15:04:00.000Z'
    }];
    var current;
    function patch(api) {
      if (!api || api.__accessStub) return api;
      api.__accessStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.checkInvite = function () { return Promise.resolve('ok'); };
      api.session = function () {
        try { if (sessionStorage.getItem('wb.testSignedOut') === '1') return Promise.resolve(null); } catch (e) {}
        if (window.__mode === 'out') return Promise.resolve(null);
        if (window.__mode === 'admin') {
          return Promise.resolve({ user: { id: '33333333-3333-4333-8333-333333333333', email: 'kinisiathletics@gmail.com' } });
        }
        if (window.__mode === 'member' || window.__mode === 'trial') {
          return Promise.resolve({ user: { id: '22222222-2222-4222-8222-222222222222', email: 'member@example.com' } });
        }
        return Promise.resolve({ user: { id: '11111111-1111-4111-8111-111111111111', email: 'pat@example.com' } });
      };
      api.freshSession = function () { return api.session(); };
      api.signIn = function (email, password) {
        window.__signIn = password;
        return Promise.resolve({ session: { user: { id: 'pat', email: email } } });
      };
      api.signUp = function (email, password) {
        window.__signUp = password;
        if (window.__holdInvite) {
          window.__mode = 'held';
          return Promise.resolve({ session: { user: { id: 'pat', email: 'pat@example.com' } }, needsConfirmation: false });
        }
        return Promise.resolve({ needsConfirmation: true });
      };
      api.redeemInvite = function (code) {
        window.__redeemed = (window.__redeemed || 0) + 1;
        window.__redeemCode = code;
        if (window.__mode === 'held') return Promise.reject(new Error('Choose a plan to continue.'));
        window.__mode = 'held-done';
        return Promise.resolve({ membership: 'free_client', message: 'You are connected as a Free Client.' });
      };
      api.profile = function () {
        if (window.__mode === 'out') return Promise.resolve(null);
        if (window.__mode === 'unpaid' || window.__mode === 'held') {
          return Promise.resolve({
            id: 'pat', email: 'pat@example.com', membership: 'none', intended_plan: 'enthusiast',
            display_name: 'Pat Lee', profileReady: true, full_access: false
          });
        }
        if (window.__mode === 'banned') {
          return Promise.resolve({
            id: 'pat', email: 'pat@example.com', membership: 'trainer', banned_at: '2026-12-20T00:00:00.000Z',
            display_name: 'Pat Lee', profileReady: true, full_access: true
          });
        }
        if (window.__mode === 'unverified') {
          return Promise.resolve({
            id: 'pat', email: 'pat@example.com', membership: 'enthusiast',
            display_name: 'Pat Lee', profileReady: true, ban_check_failed: true
          });
        }
        if (window.__mode === 'read-fail') {
          return Promise.resolve({
            id: 'pat', email: 'pat@example.com', membership: 'enthusiast',
            display_name: 'Pat Lee', profileReady: true, access_check_failed: true, full_access: false
          });
        }
        if (window.__mode === 'held-ok') {
          return Promise.resolve({
            id: 'pat', email: 'pat@example.com', membership: 'none',
            display_name: 'Pat Lee', profileReady: true, full_access: false
          });
        }
        if (window.__mode === 'held-done') {
          return Promise.resolve({
            id: 'pat', email: 'pat@example.com', membership: 'free_client',
            display_name: 'Pat Lee', profileReady: true, full_access: true
          });
        }
        if (window.__mode === 'member') {
          return Promise.resolve({
            id: 'member', email: 'member@example.com', membership: 'enthusiast',
            display_name: 'Member', profileReady: true, intended_plan: 'enthusiast',
            billing_status: 'active', full_access: true
          });
        }
        if (window.__mode === 'trial') {
          return Promise.resolve({
            id: 'member', email: 'member@example.com', membership: 'trainer',
            display_name: 'Trial Coach', profileReady: true, intended_plan: 'trainer',
            billing_status: 'trialing',
            trial_ends_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
            full_access: true
          });
        }
        return Promise.resolve({
          id: 'admin', email: 'kinisiathletics@gmail.com', membership: 'trainer',
          display_name: 'Kinisi Admin', profileReady: true, online_only: true, intended_plan: 'trainer',
          full_access: true
        });
      };
      api.signOut = function () {
        window.__signedOut = true;
        window.__mode = 'out';
        try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
        return Promise.resolve();
      };
      api.roster = function () { return Promise.resolve({ role: 'trainer', cap: 10, clientCount: 0, canCreate: true, clients: [], invites: [] }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.workoutCopies = function () { return Promise.resolve([]); };
      api.accountPull = function () { return Promise.resolve([]); };
      api.accountImport = function () { return Promise.resolve({}); };
      api.accountPush = function () { return Promise.resolve({}); };
      api.avatarUrl = function () { return Promise.resolve(''); };
      api.verificationQueue = function () { return Promise.resolve(window.__queue.slice()); };
      api.adminBanUser = function () { return Promise.resolve({}); };
      api.betaMode = function () { return Promise.resolve({ enabled: true }); };
      api.reviewVerification = function () { return Promise.resolve({}); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  });

  await p.goto(URL + '#/workouts', { waitUntil: 'networkidle0' });
  await p.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0 && document.getElementById('level-lock');
  });
  const unpaid = await p.evaluate(function () {
    return {
      title: document.getElementById('title').textContent,
      wait: !!document.getElementById('access-wait'),
      waitingCopy: document.body.innerText.indexOf('Waiting for access') !== -1
        || document.body.innerText.indexOf('waiting for approval') !== -1,
      signout: !!document.getElementById('level-signout'),
      choose: document.body.innerText.indexOf('Choose how you want to train') !== -1
        || document.body.innerText.indexOf('Choose a plan') !== -1
    };
  });
  assert.strictEqual(unpaid.wait, false, 'unpaid accounts never see Waiting for access');
  assert.strictEqual(unpaid.waitingCopy, false);
  assert.strictEqual(unpaid.signout, true);
  await p.screenshot({ path: ART + '/choose-a-plan-unpaid.png' });

  await p.evaluate(function () { window.__mode = 'banned'; location.hash = '#/workouts'; });
  await p.waitForSelector('#access-wait');
  const banned = await p.evaluate(function () {
    var gate = document.getElementById('access-wait');
    return {
      title: document.getElementById('title').textContent,
      heading: gate.querySelector('h2').textContent,
      lede: gate.querySelector('.lede').textContent
    };
  });
  assert.strictEqual(banned.title, 'Account banned');
  assert.strictEqual(banned.heading, 'Account banned');
  assert.ok(banned.lede.indexOf('permanently banned') !== -1);

  await p.evaluate(function () { window.__mode = 'unverified'; location.hash = '#/account'; });
  await p.waitForSelector('#access-wait');
  assert.strictEqual(await p.$eval('#access-wait h2', function (el) { return el.textContent; }), 'Could not verify account status');
  assert.strictEqual(await p.evaluate(function () { return document.body.innerText.indexOf('Waiting for access') !== -1; }), false);

  await p.evaluate(function () { window.__mode = 'read-fail'; location.hash = '#/workouts'; });
  await p.waitForSelector('#access-wait');
  assert.strictEqual(await p.$eval('#title', function (el) { return el.textContent; }), 'Could not verify account status');
  assert.strictEqual(await p.$('#access-wait h2').then(function () { return true; }), true);
  assert.strictEqual(await p.evaluate(function () {
    return document.body.innerText.indexOf('Waiting for access') === -1
      && document.body.innerText.indexOf('waiting for approval') === -1;
  }), true);

  await p.click('#access-signout');
  await p.waitForFunction(function () { return location.hash === '#/signin' && sessionStorage.getItem('wb.testSignedOut') === '1' && document.querySelector('h2') && document.querySelector('h2').textContent === 'Sign in'; });

  await p.evaluate(function () {
    sessionStorage.removeItem('wb.testSignedOut');
    window.__mode = 'admin';
    location.hash = '#/account';
  });
  await p.waitForFunction(function () {
    var btn = document.getElementById('admin-open');
    var badge = document.getElementById('admin-count');
    return btn && badge && !badge.hidden && badge.textContent === '1';
  });
  const account = await p.evaluate(function () {
    var admin = document.getElementById('admin-open');
    var badge = document.getElementById('admin-count');
    return {
      title: document.getElementById('title').textContent,
      admin: admin.textContent.replace(/\s+/g, ' ').trim(),
      label: badge.getAttribute('aria-label')
    };
  });
  assert.strictEqual(account.title, 'Account');
  assert.ok(account.admin.indexOf('Admin') === 0);
  assert.strictEqual(account.label, '1 pending');

  await p.click('#admin-open');
  await p.waitForSelector('#verifications-section');
  const adminPage = await p.evaluate(function () {
    return {
      title: document.getElementById('title').textContent,
      access: !!document.getElementById('access-section'),
      approve: !!document.querySelector('[data-access]'),
      verify: document.querySelector('#verifications-section .sec').textContent,
      beta: !!document.getElementById('beta-pricing-section'),
      moderation: !!document.getElementById('moderation-section'),
      queue: !!document.querySelector('[data-request="req-1"]')
    };
  });
  assert.strictEqual(adminPage.title, 'Admin');
  assert.strictEqual(adminPage.access, false, 'sign-up approval UI is gone');
  assert.strictEqual(adminPage.approve, false);
  assert.strictEqual(adminPage.verify, 'Verifications');
  assert.strictEqual(adminPage.beta, true);
  assert.strictEqual(adminPage.moderation, true);
  assert.strictEqual(adminPage.queue, true);
  await p.screenshot({ path: ART + '/admin-no-approval.png', fullPage: true });

  await p.evaluate(function () {
    window.__mode = 'member';
    location.hash = '#/account';
  });
  await p.waitForSelector('#account-label');
  assert.strictEqual(await p.$('#admin-open'), null);
  await p.evaluate(function () { location.hash = '#/workouts'; });
  await p.waitForFunction(function () { return !document.getElementById('access-wait') && document.getElementById('title').textContent !== 'Waiting for access'; });

  await p.evaluate(function () {
    window.__mode = 'trial';
    location.hash = '#/workouts';
  });
  await p.waitForFunction(function () {
    return location.hash.indexOf('#/workouts') === 0 && !document.getElementById('access-wait') && !document.getElementById('level-lock');
  });

  await p.evaluate(function () {
    window.__mode = 'out';
    window.__signIn = '';
    window.__signUp = '';
    location.hash = '#/signin';
  });
  await p.waitForSelector('#acct-pass');
  await p.evaluate(function () {
    document.getElementById('acct-email').value = '';
    document.getElementById('acct-pass').value = '';
  });
  await p.type('#acct-email', 'pat@example.com');
  await p.type('#acct-pass', 'secret12');
  await p.click('[data-auth=in]');
  await p.waitForFunction(function () { return window.__signIn === 'secret12'; });

  await p.evaluate(function () {
    window.__signUp = '';
    location.hash = '#/join';
  });
  await p.waitForSelector('[data-auth=up]');
  await p.type('#acct-email', 'pat@example.com');
  await p.type('#acct-pass', 'secret12');
  await p.click('[data-auth=up]');
  await p.waitForFunction(function () { return document.body.innerText.indexOf('at least 10 characters') !== -1; });
  assert.strictEqual(await p.evaluate(function () { return window.__signUp; }), '');

  await p.evaluate(function () {
    window.__holdInvite = true;
    window.__redeemed = 0;
    window.__mode = 'out';
    location.hash = '#/join';
  });
  await p.waitForSelector('[data-auth=up]');
  await p.evaluate(function () {
    document.getElementById('acct-email').value = '';
    document.getElementById('acct-pass').value = '';
  });
  await p.type('#acct-email', 'pat@example.com');
  await p.type('#acct-pass', 'secret1234');
  await p.type('#confirm-pass', 'secret1234');
  await p.type('#invite-code', 'ABCD2345');
  await p.click('[data-auth=up]');
  await p.waitForFunction(function () {
    return window.__redeemed === 1 && !document.getElementById('access-wait');
  });
  assert.strictEqual(await p.evaluate(function () { return sessionStorage.getItem('wb.invite'); }), 'ABCD2345');
  await p.evaluate(function () {
    window.__mode = 'held-ok';
    location.hash = '#/subscriptions';
  });
  await p.waitForFunction(function () {
    return location.hash === '#/subscriptions' && !document.getElementById('access-wait') && sessionStorage.getItem('wb.invite') === 'ABCD2345';
  });
  await p.evaluate(function () { location.hash = '#/workouts'; });
  await p.waitForFunction(function () {
    return window.__redeemed === 2 && location.hash === '#/workouts' && !document.getElementById('access-wait') && sessionStorage.getItem('wb.invite') == null;
  });
  assert.strictEqual(await p.evaluate(function () { return window.__redeemCode; }), 'ABCD2345');

  const appSrc = fs.readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
  const authSrc = fs.readFileSync(require('path').join(__dirname, '..', 'auth.js'), 'utf8');
  assert.ok(appSrc.indexOf('Waiting for access') === -1);
  assert.ok(appSrc.indexOf('access_approved') === -1);
  assert.ok(appSrc.indexOf('approval_removed') === -1);
  assert.ok(authSrc.indexOf('access_approved') === -1);
  assert.ok(authSrc.indexOf('approval_removed') === -1);
  assert.ok(authSrc.indexOf('waiting for approval') === -1);
  assert.ok(appSrc.indexOf('Account banned') !== -1);
  assert.ok(appSrc.indexOf('Could not verify account status') !== -1);

  assert.deepStrictEqual(errs, []);
  await b.close();
  console.log('access ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
